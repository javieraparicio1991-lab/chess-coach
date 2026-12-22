// Chess Coach Studio — Local HTTP + SSE Server & Live Agent Bridge

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ChessGame, INITIAL_FEN, opposite } from './src/chess.mjs';
import { analyzePosition, evaluatePlayedMove, pickBotMove } from './src/evaluator.mjs';
import { LESSONS, getLessonById } from './src/lessons.mjs';
import {
  COMMANDS_FILE,
  EVENTS_FILE,
  STATE_FILE,
  appendJsonl,
  ensureBridgeDir,
  getAgentStatus,
  readJsonl,
  setAgentStatus,
  writeJsonAtomic,
} from './src/bridge.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, 'public');
const PORT = parseInt(process.env.PORT || '3456', 10);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

// In-memory game session state
const session = {
  game: new ChessGame(INITIAL_FEN),
  mode: 'coach-opponent', // 'coach-opponent' | 'copilot-bot' | 'practice'
  playerColor: 'w',
  botLevel: 'casual',     // 'beginner' | 'casual' | 'intermediate'
  lesson: LESSONS[0],
  showEval: true,
  evalPawns: 0,
  evalWhite: 0,
  motifs: null,
  arrows: [],             // [{ from, to, color, label }]
  highlights: [],         // [{ square, color, note }]
  suggestions: [],        // [{ uci, san, from, to, title, reason, tag }]
  pendingDecision: null,  // { type: 'undo-or-continue', queuedMove?: string, reason?: string }
  feed: [],               // [{ id, sender: 'coach'|'user'|'system', verdict, title, text, suggestions, ts }]
  lastMove: null,         // { from, to, san, color }
  eventSeq: 0,
  lastProcessedCommandId: null,
};

const sseClients = new Set();

function makeId(prefix = 'id') {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

function addFeedItem(item) {
  const entry = {
    id: makeId('msg'),
    ts: Date.now(),
    ...item,
  };
  session.feed.push(entry);
  if (session.feed.length > 60) session.feed = session.feed.slice(-60);
  return entry;
}

function recomputeQuickMetrics() {
  try {
    const analysis = analyzePosition(session.game, { depth: 2, topN: 3 });
    session.evalWhite = analysis.evalWhite;
    session.evalPawns = analysis.evalPawns;
    session.motifs = analysis.motifs;
  } catch {
    // Keep previous metrics
  }
}

function getClientState() {
  const status = session.game.getStatus();
  const legalMoves = session.game.legalMoves().map((m) => ({
    from: m.from,
    to: m.to,
    piece: m.piece,
    promotion: m.promotion || null,
    captured: m.captured || null,
    castling: m.castling || null,
    enPassant: !!m.enPassant,
  }));

  return {
    fen: session.game.toFen(),
    board: session.game.getBoardArray(),
    turn: session.game.turn,
    status,
    material: session.game.getMaterial(),
    pgn: session.game.toPgnMoves(),
    history: session.game.history.map((h, idx) => ({
      ply: idx + 1,
      san: h.san,
      uci: h.uci,
      from: h.from,
      to: h.to,
      color: h.color,
      captured: h.captured || null,
    })),
    legalMoves,
    lastMove: session.lastMove,
    mode: session.mode,
    playerColor: session.playerColor,
    botLevel: session.botLevel,
    lesson: session.lesson,
    lessons: LESSONS,
    showEval: session.showEval,
    evalPawns: session.evalPawns,
    evalWhite: session.evalWhite,
    motifs: session.motifs,
    arrows: session.arrows,
    highlights: session.highlights,
    suggestions: session.suggestions,
    pendingDecision: session.pendingDecision,
    feed: session.feed,
    agent: getAgentStatus(),
  };
}

function persistState() {
  const state = getClientState();
  writeJsonAtomic(STATE_FILE, {
    updatedAt: Date.now(),
    eventSeq: session.eventSeq,
    fen: state.fen,
    turn: state.turn,
    status: state.status,
    pgn: state.pgn,
    mode: state.mode,
    playerColor: state.playerColor,
    botLevel: state.botLevel,
    lesson: state.lesson,
    lastMove: state.lastMove,
    evalPawns: state.evalPawns,
    motifs: state.motifs,
    pendingDecision: state.pendingDecision,
    recentFeed: state.feed.slice(-10),
    ascii: session.game.toAscii(),
  });
}

function broadcastState() {
  persistState();
  const payload = `data: ${JSON.stringify(getClientState())}\n\n`;
  for (const res of sseClients) {
    try { res.write(payload); } catch { sseClients.delete(res); }
  }
}

function emitBridgeEvent(type, details = {}) {
  session.eventSeq++;
  const evt = {
    seq: session.eventSeq,
    id: makeId('evt'),
    type,
    mode: session.mode,
    playerColor: session.playerColor,
    turn: session.game.turn,
    fen: session.game.toFen(),
    pgn: session.game.toPgnMoves(),
    lessonId: session.lesson.id,
    ...details,
  };
  appendJsonl(EVENTS_FILE, evt);
  const agent = getAgentStatus();
  if (agent.connected) {
    setAgentStatus({ connected: true, state: 'thinking', label: 'Agente analizando tu jugada...' });
  }
  return evt;
}

// Local offline fallback coaching so the app always works even when the live AI agent is not attached
function runOfflineFallback(trigger, extra = {}) {
  const status = session.game.getStatus();
  if (status.over) {
    const reasonText =
      status.reason === 'checkmate'
        ? `¡Jaque mate! Ganan las ${status.winner === 'w' ? 'Blancas' : 'Negras'}.`
        : `Partida terminada en tablas (${status.reason}).`;
    addFeedItem({ sender: 'coach', verdict: 'info', title: 'Fin de la partida', text: reasonText });
    broadcastState();
    return;
  }

  if (trigger === 'hint') {
    const a = analyzePosition(session.game, { depth: 3, topN: 3 });
    session.arrows = a.topMoves.slice(0, 2).map((m, i) => ({
      from: m.from,
      to: m.to,
      color: i === 0 ? 'green' : 'blue',
      label: i === 0 ? 'Mejor' : 'Alt.',
    }));
    session.suggestions = a.topMoves.slice(0, 3).map((m, i) => ({
      uci: m.uci,
      san: m.san,
      from: m.from,
      to: m.to,
      title: i === 0 ? `Recomendada: ${m.san}` : `Alternativa: ${m.san}`,
      reason: m.captured
        ? `Captura material y mantiene ventaja (${m.evalPawns >= 0 ? '+' : ''}${m.evalPawns}).`
        : m.castling
          ? 'Pone tu rey a salvo y conecta las torres.'
          : `Mejora la actividad de tus piezas (eval ${m.evalPawns >= 0 ? '+' : ''}${m.evalPawns}).`,
      tag: i === 0 ? 'Top' : 'Opción',
    }));
    addFeedItem({
      sender: 'coach',
      verdict: 'tip',
      title: 'Pista del asistente local',
      text: `Con el agente en vivo desconectado, el motor local sugiere **${a.topMoves[0]?.san}** como primera opción. Pasa el ratón por las tarjetas para ver las flechas.`,
    });
    broadcastState();
    return;
  }

  if (trigger === 'threats') {
    const motifs = session.motifs || analyzePosition(session.game, { depth: 2, topN: 2 }).motifs;
    const myColor = session.playerColor;
    const hanging = motifs.hanging[myColor] || [];
    session.highlights = hanging.map((h) => ({ square: h.square, color: 'red', note: 'Sin defensa' }));
    addFeedItem({
      sender: 'coach',
      verdict: hanging.length ? 'mistake' : 'good',
      title: 'Chequeo de amenazas (local)',
      text: hanging.length
        ? `¡Atención! Tienes piezas atacadas sin defensa en: ${hanging.map((h) => h.square).join(', ')}.`
        : 'No tienes piezas colgadas sin defensa ahora mismo. Vigila los jaques y capturas del rival.',
    });
    broadcastState();
    return;
  }

  if (trigger === 'explain' || trigger === 'question') {
    const a = analyzePosition(session.game, { depth: 2, topN: 2 });
    const m = a.motifs;
    addFeedItem({
      sender: 'coach',
      verdict: 'tip',
      title: 'Resumen de la posición (local)',
      text: `Evaluación aproximada: ${a.evalPawns >= 0 ? '+' : ''}${a.evalPawns}. Control del centro: Blancas ${m.centerControl.w}/4 vs Negras ${m.centerControl.b}/4. Piezas menores desarrolladas: Blancas ${m.developedMinors.w}/4, Negras ${m.developedMinors.b}/4. Conecta al agente para recibir explicaciones detalladas y personalizadas.`,
    });
    broadcastState();
    return;
  }

  if (trigger === 'after-user-move' && extra.fenBefore && extra.move) {
    const ev = evaluatePlayedMove(extra.fenBefore, extra.move.uci, 3);
    if (ev) {
      const labels = {
        best: ['¡Excelente jugada!', 'best'],
        good: ['Buena jugada', 'good'],
        inaccuracy: ['Imprecisión', 'inaccuracy'],
        mistake: ['Cuidado: error táctico', 'mistake'],
        blunder: ['¡Error grave!', 'blunder'],
      };
      const [title, verdict] = labels[ev.classification] || ['Comentario', 'info'];
      let text = `Jugaste **${ev.played}**.`;
      if (ev.classification === 'best' || ev.classification === 'good') {
        text += ' Mantienes una posición sólida.';
      } else if (ev.bestMove) {
        text += ` Una opción más fuerte era **${ev.bestMove.san}** (pérdida aprox. ${(ev.cpLoss / 100).toFixed(1)} peones).`;
        session.arrows = [
          { from: ev.bestMove.from, to: ev.bestMove.to, color: 'green', label: 'Mejor' },
        ];
        if (ev.opponentBestReply) {
          session.arrows.push({ from: ev.opponentBestReply.from, to: ev.opponentBestReply.to, color: 'red', label: 'Amenaza' });
        }
      }

      addFeedItem({ sender: 'coach', verdict, title, text });

      if ((ev.classification === 'mistake' || ev.classification === 'blunder') && session.mode !== 'practice') {
        session.pendingDecision = {
          type: 'undo-or-continue',
          queuedMove: ev.opponentBestReply?.uci || null,
          reason: `¿Quieres deshacer ${ev.played} y probar ${ev.bestMove?.san || 'otra jugada'}?`,
        };
        broadcastState();
        return;
      }
    }

    if (session.mode !== 'practice' && session.game.turn !== session.playerColor && !session.game.getStatus().over) {
      setTimeout(() => {
        playBotReply();
      }, 450);
    }
    broadcastState();
  }
}

function playBotReply(overrideUci = null) {
  if (session.game.getStatus().over) return null;
  let moved = null;
  if (overrideUci) {
    moved = session.game.makeMove(overrideUci);
  }
  if (!moved) {
    const pick = pickBotMove(session.game, session.botLevel);
    if (pick) moved = session.game.makeMove(pick.uci);
  }
  if (moved) {
    session.lastMove = { from: moved.from, to: moved.to, san: moved.san, color: moved.color };
    session.pendingDecision = null;
    recomputeQuickMetrics();
    broadcastState();
  }
  return moved;
}

function handleUserMove(moveInput) {
  const fenBefore = session.game.toFen();
  const moved = session.game.makeMove(moveInput);
  if (!moved) return { ok: false, error: 'Movimiento ilegal' };

  session.lastMove = { from: moved.from, to: moved.to, san: moved.san, color: moved.color };
  session.arrows = [];
  session.highlights = [];
  session.suggestions = [];
  session.pendingDecision = null;
  recomputeQuickMetrics();

  const status = session.game.getStatus();
  const agent = getAgentStatus();

  // In copilot-bot mode: if user moved and game isn't over, we can let the agent comment first
  // OR play bot move and ask agent to analyze both. Letting agent drive via bridge gives full control!
  if (agent.connected) {
    if (session.mode === 'copilot-bot' && !status.over && session.game.turn !== session.playerColor) {
      // In copilot-bot mode, bot plays a quick move if user didn't blunder, or let agent decide!
      // Actually emit user_move so agent can warn before bot punishes OR tell server playBotMove: true!
      emitBridgeEvent('move', {
        fenBefore,
        move: { from: moved.from, to: moved.to, san: moved.san, uci: moved.uci, color: moved.color },
      });
    } else {
      emitBridgeEvent('move', {
        fenBefore,
        move: { from: moved.from, to: moved.to, san: moved.san, uci: moved.uci, color: moved.color },
      });
    }
    broadcastState();
  } else {
    broadcastState();
    runOfflineFallback('after-user-move', { fenBefore, move: moved });
  }

  return { ok: true, move: moved };
}

function applyCoachCommand(cmd) {
  if (!cmd || !cmd.id) return;

  if (cmd.loadFen) {
    try {
      session.game = new ChessGame(cmd.loadFen);
      session.lastMove = null;
      recomputeQuickMetrics();
    } catch {}
  }

  if (cmd.clearBoard) {
    session.arrows = [];
    session.highlights = [];
    session.suggestions = [];
  }

  if (cmd.message || cmd.title) {
    addFeedItem({
      sender: 'coach',
      verdict: cmd.verdict || 'tip',
      title: cmd.title || 'Entrenador',
      text: cmd.message || '',
      promptForUser: cmd.promptForUser || null,
    });
  }

  if (cmd.offerUndo) {
    session.pendingDecision = {
      type: 'undo-or-continue',
      queuedMove: cmd.queuedMove || cmd.playMove || null,
      playBotOnContinue: !!cmd.playBotMove,
      reason: cmd.undoPrompt || '¿Quieres deshacer tu última jugada y probar otra opción?',
    };
  } else {
    session.pendingDecision = null;
    if (cmd.playMove) {
      const m = session.game.makeMove(cmd.playMove);
      if (m) {
        session.lastMove = { from: m.from, to: m.to, san: m.san, color: m.color };
        recomputeQuickMetrics();
        if (cmd.afterMoveMessage) {
          addFeedItem({
            sender: 'coach',
            verdict: 'info',
            title: `Respuesta: ${m.san}`,
            text: cmd.afterMoveMessage,
          });
        }
      }
    } else if (cmd.playBotMove) {
      const m = playBotReply();
      if (m && cmd.afterMoveMessage) {
        addFeedItem({
          sender: 'coach',
          verdict: 'info',
          title: `El bot jugó ${m.san}`,
          text: cmd.afterMoveMessage,
        });
      }
    }
  }

  if (Array.isArray(cmd.arrows)) session.arrows = cmd.arrows;
  if (Array.isArray(cmd.highlights)) session.highlights = cmd.highlights;
  if (Array.isArray(cmd.suggestions)) {
    const legal = session.game.legalMoves();
    session.suggestions = cmd.suggestions.map((s) => {
      let from = s.from, to = s.to, uci = s.uci, san = s.san;
      if ((!from || !to || !san) && (uci || san)) {
        const probe = session.game.clone();
        const m = probe.makeMove(uci || san);
        if (m) { from = m.from; to = m.to; uci = m.uci; san = m.san; }
      } else if (from && to && !san) {
        const match = legal.find((l) => l.from === from && l.to === to);
        if (match) { san = session.game.moveToSan(match, legal); uci = from + to + (match.promotion || ''); }
      }
      return { ...s, from, to, uci: uci || (from && to ? from + to : ''), san: san || s.move || uci };
    });
  }

  setAgentStatus({ connected: true, state: 'waiting', label: 'Agente conectado — Esperando tu jugada' });
  broadcastState();
}

// Poll commands.jsonl written by the live agent CLI
let lastAgentJsonMtime = 0;
function pollBridge() {
  const cmds = readJsonl(COMMANDS_FILE);
  if (cmds.length > 0) {
    let startIdx = 0;
    if (session.lastProcessedCommandId) {
      const idx = cmds.findIndex((c) => c.id === session.lastProcessedCommandId);
      startIdx = idx >= 0 ? idx + 1 : 0;
    }
    for (let i = startIdx; i < cmds.length; i++) {
      session.lastProcessedCommandId = cmds[i].id;
      applyCoachCommand(cmds[i]);
    }
  }

  // Detect agent status file changes so UI badge updates immediately
  try {
    const stat = fs.statSync(path.join(path.dirname(COMMANDS_FILE), 'agent.json'));
    if (stat.mtimeMs !== lastAgentJsonMtime) {
      lastAgentJsonMtime = stat.mtimeMs;
      broadcastState();
    }
  } catch {}
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (chunk) => {
      data += chunk;
      if (data.length > 1e6) reject(new Error('Body too large'));
    });
    req.on('end', () => {
      if (!data) return resolve({});
      try { resolve(JSON.parse(data)); } catch { resolve({}); }
    });
    req.on('error', reject);
  });
}

function sendJson(res, statusCode, obj) {
  res.writeHead(statusCode, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(obj));
}

function serveStatic(req, res) {
  let reqPath = (req.url || '/').split('?')[0];
  if (reqPath === '/') reqPath = '/index.html';
  const safePath = path.normalize(reqPath).replace(/^(\.\.[/\\])+/, '');
  const fullPath = path.join(PUBLIC_DIR, safePath);
  if (!fullPath.startsWith(PUBLIC_DIR) || !fs.existsSync(fullPath)) {
    res.writeHead(404);
    res.end('Not found');
    return;
  }
  const ext = path.extname(fullPath);
  res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
  fs.createReadStream(fullPath).pipe(res);
}

const server = http.createServer(async (req, res) => {
  const urlPath = (req.url || '/').split('?')[0];

  if (req.method === 'GET' && urlPath === '/api/state') {
    return sendJson(res, 200, getClientState());
  }

  if (req.method === 'GET' && urlPath === '/api/stream') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    });
    res.write(`data: ${JSON.stringify(getClientState())}\n\n`);
    sseClients.add(res);
    req.on('close', () => sseClients.delete(res));
    return;
  }

  if (req.method === 'POST' && urlPath === '/api/move') {
    const body = await readBody(req);
    const result = handleUserMove(body);
    return sendJson(res, result.ok ? 200 : 400, result);
  }

  if (req.method === 'POST' && urlPath === '/api/apply-suggestion') {
    const body = await readBody(req);
    if (!body.uci && !body.san) return sendJson(res, 400, { ok: false, error: 'Missing move' });
    const result = handleUserMove(body.uci || body.san);
    return sendJson(res, result.ok ? 200 : 400, result);
  }

  if (req.method === 'POST' && urlPath === '/api/undo') {
    const body = await readBody(req);
    const steps = body.steps || 1;
    const undone = [];
    for (let i = 0; i < steps; i++) {
      const u = session.game.undoMove();
      if (u) undone.push(u.san);
    }
    // If we undid back to opponent's turn in coach-opponent/copilot-bot mode and wasn't a pending decision, undo one more
    if (!body.exact && !session.pendingDecision && session.mode !== 'practice' &&
        session.game.turn !== session.playerColor && session.game.history.length > 0) {
      const u2 = session.game.undoMove();
      if (u2) undone.push(u2.san);
    }

    const last = session.game.history[session.game.history.length - 1] || null;
    session.lastMove = last ? { from: last.from, to: last.to, san: last.san, color: last.color } : null;
    session.pendingDecision = null;
    session.arrows = [];
    session.highlights = [];
    recomputeQuickMetrics();
    addFeedItem({
      sender: 'system',
      verdict: 'info',
      title: 'Jugada deshecha',
      text: undone.length ? `Se deshizo: ${undone.join(', ')}. ¡Prueba una nueva idea!` : 'Ya estás en la posición inicial.',
    });
    if (getAgentStatus().connected && undone.length > 0) {
      emitBridgeEvent('undo', { undone });
    }
    broadcastState();
    return sendJson(res, 200, { ok: true, undone });
  }

  if (req.method === 'POST' && urlPath === '/api/continue') {
    const pending = session.pendingDecision;
    session.pendingDecision = null;
    session.arrows = [];
    session.highlights = [];
    if (pending?.queuedMove) {
      const m = session.game.makeMove(pending.queuedMove);
      if (m) {
        session.lastMove = { from: m.from, to: m.to, san: m.san, color: m.color };
        recomputeQuickMetrics();
        addFeedItem({
          sender: 'system',
          verdict: 'info',
          title: `Continuamos: ${m.san}`,
          text: `El rival respondió con **${m.san}**.`,
        });
      }
    } else if (pending?.playBotOnContinue || (session.mode !== 'practice' && session.game.turn !== session.playerColor)) {
      const m = playBotReply();
      if (m) {
        addFeedItem({
          sender: 'system',
          verdict: 'info',
          title: `Continuamos: ${m.san}`,
          text: `El rival respondió con **${m.san}**.`,
        });
      }
    }
    if (getAgentStatus().connected) {
      emitBridgeEvent('continue', { afterMove: session.lastMove });
    }
    broadcastState();
    return sendJson(res, 200, { ok: true });
  }

  if (req.method === 'POST' && urlPath === '/api/action') {
    const body = await readBody(req);
    const type = body.type || 'hint';
    const text = (body.text || '').trim();

    if (type === 'question' && text) {
      addFeedItem({ sender: 'user', title: 'Tú', text });
    } else if (type === 'hint') {
      addFeedItem({ sender: 'user', title: 'Tú', text: '💡 Dame una pista o recomendación para esta posición.' });
    } else if (type === 'explain') {
      addFeedItem({ sender: 'user', title: 'Tú', text: '🔍 Explícame qué está pasando y cuál es el plan aquí.' });
    } else if (type === 'threats') {
      addFeedItem({ sender: 'user', title: 'Tú', text: '⚠️ ¿Qué amenaza el rival ahora mismo?' });
    }

    if (getAgentStatus().connected) {
      emitBridgeEvent(type, { text });
      broadcastState();
    } else {
      broadcastState();
      runOfflineFallback(type, { text });
    }
    return sendJson(res, 200, { ok: true });
  }

  if (req.method === 'POST' && urlPath === '/api/new-game') {
    const body = await readBody(req);
    const lesson = getLessonById(body.lessonId || 'standard');
    session.lesson = lesson;
    session.mode = body.mode || session.mode;
    session.botLevel = body.botLevel || session.botLevel;
    session.playerColor = body.playerColor || lesson.playerColor || 'w';
    session.game = new ChessGame(body.fen || lesson.fen);
    session.lastMove = null;
    session.arrows = [];
    session.highlights = [];
    session.suggestions = [];
    session.pendingDecision = null;
    session.feed = [];
    recomputeQuickMetrics();

    addFeedItem({
      sender: 'coach',
      verdict: 'tip',
      title: `Nueva sesión: ${lesson.title}`,
      text: `${lesson.description} **Objetivo:** ${lesson.goal}`,
    });

    if (getAgentStatus().connected) {
      emitBridgeEvent('new_game', {
        lessonId: lesson.id,
        lessonTitle: lesson.title,
        goal: lesson.goal,
      });
    } else if (session.mode !== 'practice' && session.game.turn !== session.playerColor) {
      setTimeout(() => playBotReply(), 400);
    }

    broadcastState();
    return sendJson(res, 200, { ok: true });
  }

  if (req.method === 'POST' && urlPath === '/api/settings') {
    const body = await readBody(req);
    if (body.mode) session.mode = body.mode;
    if (body.botLevel) session.botLevel = body.botLevel;
    if (typeof body.showEval === 'boolean') session.showEval = body.showEval;
    if (body.playerColor) session.playerColor = body.playerColor;
    broadcastState();
    return sendJson(res, 200, { ok: true });
  }

  serveStatic(req, res);
});

// Initialize bridge state & ignore stale commands from previous server runs
ensureBridgeDir();
const existingCmds = readJsonl(COMMANDS_FILE);
if (existingCmds.length > 0) {
  session.lastProcessedCommandId = existingCmds[existingCmds.length - 1].id;
}
recomputeQuickMetrics();
addFeedItem({
  sender: 'coach',
  verdict: 'tip',
  title: '¡Bienvenido al Estudio de Ajedrez!',
  text: 'Haz tu primera jugada en el tablero o pulsa **💡 Pedir pista** si quieres que te recomiende por dónde empezar. Cuando el agente esté conectado en verde, analizaré tus jugadas en vivo con flechas y explicaciones.',
});
persistState();

setInterval(pollBridge, 150);

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Chess Coach Studio running at http://localhost:${PORT}`);
});
