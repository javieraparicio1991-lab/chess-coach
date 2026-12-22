#!/usr/bin/env node
// Live AI Agent CLI Bridge for Chess Coach Studio
// Usage:
//   node coach.mjs connect
//   node coach.mjs disconnect
//   node coach.mjs status
//   node coach.mjs wait [--timeout 300]
//   node coach.mjs reply <path-to-json>
//   node coach.mjs reply --json '<json>'

import fs from 'node:fs';
import path from 'node:path';
import { ChessGame } from './src/chess.mjs';
import { analyzePosition, evaluatePlayedMove } from './src/evaluator.mjs';
import {
  BRIDGE_DIR,
  COMMANDS_FILE,
  EVENTS_FILE,
  STATE_FILE,
  appendJsonl,
  ensureBridgeDir,
  getAgentStatus,
  readJsonSafe,
  readJsonl,
  setAgentStatus,
  writeJsonAtomic,
} from './src/bridge.mjs';

const CURSOR_FILE = path.join(BRIDGE_DIR, 'cursor.json');

function getCursor() {
  const c = readJsonSafe(CURSOR_FILE, { lastSeq: 0 });
  return c.lastSeq || 0;
}

function setCursor(seq) {
  writeJsonAtomic(CURSOR_FILE, { lastSeq: seq, updatedAt: Date.now() });
}

function formatPositionReport(state, event = null) {
  const game = new ChessGame(state.fen);
  const analysis = analyzePosition(game, { depth: 3, topN: 4 });
  const lines = [];

  lines.push('=== CHESS COACH LIVE EVENT ===');
  if (event) {
    lines.push(`Event Type : ${event.type} (seq #${event.seq})`);
    if (event.move) lines.push(`User Move  : ${event.move.san} (${event.move.uci})`);
    if (event.text) lines.push(`User Asked : "${event.text}"`);
    if (event.lessonTitle) lines.push(`Lesson     : ${event.lessonTitle} — ${event.goal || ''}`);
    if (event.undone) lines.push(`Undone     : ${event.undone.join(', ')}`);
  }
  lines.push(`Mode       : ${state.mode} | User Color: ${state.playerColor === 'w' ? 'White' : 'Black'} | Turn: ${state.turn === 'w' ? 'White' : 'Black'}`);
  lines.push(`FEN        : ${state.fen}`);
  lines.push(`PGN        : ${state.pgn || '(start)'}`);
  lines.push(`Status     : ${state.status.over ? `GAME OVER (${state.status.reason}, ${state.status.result})` : state.status.inCheck ? 'IN CHECK' : 'Active'}`);
  lines.push(`Eval (W)   : ${analysis.evalPawns >= 0 ? '+' : ''}${analysis.evalPawns} pawns`);
  lines.push('');
  lines.push(game.toAscii());
  lines.push('');

  if (event && event.type === 'move' && event.fenBefore && event.move) {
    const moveEval = evaluatePlayedMove(event.fenBefore, event.move.uci, 3);
    if (moveEval) {
      lines.push('--- MOVE QUALITY ANALYSIS ---');
      lines.push(`Played         : ${moveEval.played} (${moveEval.playedUci})`);
      lines.push(`Classification : ${moveEval.classification.toUpperCase()} (cpLoss: ${moveEval.cpLoss})`);
      if (moveEval.bestMove) {
        lines.push(`Best Was       : ${moveEval.bestMove.san} (${moveEval.bestMove.uci}) [eval ${moveEval.bestMove.evalPawns}]`);
      }
      if (moveEval.alternatives.length > 0) {
        lines.push('Alternatives   : ' + moveEval.alternatives.map((m) => `${m.san}(${m.uci}, ${m.evalPawns})`).join(' | '));
      }
      if (moveEval.opponentBestReply) {
        lines.push(`Enemy Best     : ${moveEval.opponentBestReply.san} (${moveEval.opponentBestReply.uci})`);
      }
      lines.push('');
    }
  }

  lines.push(`--- TOP LEGAL MOVES FOR ${game.turn === 'w' ? 'WHITE' : 'BLACK'} ---`);
  for (const m of analysis.topMoves) {
    lines.push(`  ${m.san.padEnd(7)} (${m.uci})  eval(W): ${m.evalPawns >= 0 ? '+' : ''}${m.evalPawns}`);
  }

  lines.push('');
  lines.push('--- MOTIFS ---');
  const mt = analysis.motifs;
  lines.push(`Hanging White : ${mt.hanging.w.map((h) => `${h.piece.toUpperCase()}@${h.square}`).join(', ') || 'none'}`);
  lines.push(`Hanging Black : ${mt.hanging.b.map((h) => `${h.piece.toUpperCase()}@${h.square}`).join(', ') || 'none'}`);
  lines.push(`Center Ctrl   : W ${mt.centerControl.w}/4 | B ${mt.centerControl.b}/4`);
  lines.push(`Developed     : W ${mt.developedMinors.w}/4 | B ${mt.developedMinors.b}/4`);
  lines.push(`Castled       : W ${mt.kingCastled.w ? 'yes' : 'no'} | B ${mt.kingCastled.b ? 'yes' : 'no'}`);
  lines.push('==============================');
  return lines.join('\n');
}

async function waitForEvent(timeoutSec = 300, afterSeq = null) {
  const start = Date.now();
  let lastSeq = afterSeq;
  if (lastSeq === null) {
    const existing = readJsonl(EVENTS_FILE);
    lastSeq = existing.length > 0 ? existing[existing.length - 1].seq : getCursor();
  }

  while (Date.now() - start < timeoutSec * 1000) {
    const events = readJsonl(EVENTS_FILE);
    const pending = events.filter((e) => e.seq > lastSeq);
    if (pending.length > 0) {
      const latest = pending[pending.length - 1];
      try { setCursor(latest.seq); } catch {}
      try { setAgentStatus({ connected: true, state: 'thinking', label: 'Agente analizando...' }); } catch {}
      const state = readJsonSafe(STATE_FILE);
      if (state) {
        console.log(formatPositionReport(state, latest));
      } else {
        console.log(JSON.stringify(latest, null, 2));
      }
      return;
    }
    await new Promise((r) => setTimeout(r, 250));
  }

  console.log('TIMEOUT: No user event received within timeout window.');
}

async function main() {
  const args = process.argv.slice(2);
  const cmd = args[0] || 'status';

  if (cmd === 'connect') {
    ensureBridgeDir();
    // Sync cursor to latest existing event so we don't replay stale history
    const events = readJsonl(EVENTS_FILE);
    if (events.length > 0) setCursor(events[events.length - 1].seq);
    setAgentStatus({ connected: true, state: 'waiting', label: 'Agente conectado — Listo para entrenar' });
    console.log('Agent connected to Chess Coach Studio.');
    return;
  }

  if (cmd === 'disconnect') {
    setAgentStatus({ connected: false, state: 'offline', label: 'Agente desconectado' });
    console.log('Agent disconnected.');
    return;
  }

  if (cmd === 'status') {
    const state = readJsonSafe(STATE_FILE);
    const agent = getAgentStatus();
    if (!state) {
      console.log('No active game state found. Start server.mjs first.');
      return;
    }
    console.log(`Agent Status: ${agent.connected ? `ONLINE (${agent.state})` : 'OFFLINE'}`);
    console.log(formatPositionReport(state));
    return;
  }

  if (cmd === 'wait') {
    let timeout = 300;
    let afterSeq = null;
    const tIdx = args.indexOf('--timeout');
    if (tIdx >= 0 && args[tIdx + 1]) timeout = parseInt(args[tIdx + 1], 10) || 300;
    const aIdx = args.indexOf('--after');
    if (aIdx >= 0 && args[aIdx + 1] !== undefined) afterSeq = parseInt(args[aIdx + 1], 10);
    await waitForEvent(timeout, Number.isNaN(afterSeq) ? null : afterSeq);
    return;
  }

  if (cmd === 'reply') {
    let payload = null;
    if (args[1] === '--json' && args[2]) {
      payload = JSON.parse(args[2]);
    } else if (args[1]) {
      payload = JSON.parse(fs.readFileSync(args[1], 'utf8'));
    } else {
      throw new Error('Provide a JSON file path or --json <string>');
    }
    const entry = {
      id: `cmd_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      ...payload,
    };
    appendJsonl(COMMANDS_FILE, entry);
    setAgentStatus({ connected: true, state: 'waiting', label: 'Agente conectado — Esperando tu jugada' });
    console.log(`Coach reply sent (${entry.id}).`);
    return;
  }

  console.error(`Unknown command: ${cmd}`);
  process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
