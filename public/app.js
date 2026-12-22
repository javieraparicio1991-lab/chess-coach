import { PIECE_SVG } from './pieces.js';

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];

const appState = {
  server: null,
  selectedSquare: null,
  flipped: false,
  soundEnabled: true,
  hoverArrow: null,
  pendingPromotion: null,
  lastFeedCount: 0,
  lastHistoryLen: 0,
};

// --- Subtle Web Audio Synth Sounds ---
let audioCtx = null;
function playTone(type = 'move') {
  if (!appState.soundEnabled) return;
  try {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    const now = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.connect(gain);
    gain.connect(audioCtx.destination);

    if (type === 'move') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(220, now);
      osc.frequency.exponentialRampToValueAtTime(110, now + 0.06);
      gain.gain.setValueAtTime(0.14, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
      osc.start(now);
      osc.stop(now + 0.075);
    } else if (type === 'capture') {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(180, now);
      osc.frequency.exponentialRampToValueAtTime(75, now + 0.09);
      gain.gain.setValueAtTime(0.16, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
      osc.start(now);
      osc.stop(now + 0.11);
    } else if (type === 'coach') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(520, now);
      osc.frequency.setValueAtTime(660, now + 0.07);
      gain.gain.setValueAtTime(0.08, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
      osc.start(now);
      osc.stop(now + 0.19);
    }
  } catch {}
}

// --- DOM Refs ---
const boardEl = document.getElementById('board');
const overlaySvg = document.getElementById('overlaySvg');
const agentPill = document.getElementById('agentPill');
const agentLabel = document.getElementById('agentLabel');
const modeSelect = document.getElementById('modeSelect');
const botLevelSelect = document.getElementById('botLevelSelect');
const botLevelWrap = document.getElementById('botLevelWrap');
const lessonSelect = document.getElementById('lessonSelect');
const flipBtn = document.getElementById('flipBtn');
const soundBtn = document.getElementById('soundBtn');
const evalBarWhite = document.getElementById('evalBarWhite');
const evalScore = document.getElementById('evalScore');
const lessonGoal = document.getElementById('lessonGoal');
const statCenter = document.getElementById('statCenter');
const statDev = document.getElementById('statDev');
const statKing = document.getElementById('statKing');
const decisionBanner = document.getElementById('decisionBanner');
const decisionReason = document.getElementById('decisionReason');
const decisionUndoBtn = document.getElementById('decisionUndoBtn');
const decisionContinueBtn = document.getElementById('decisionContinueBtn');
const suggestionsSection = document.getElementById('suggestionsSection');
const suggestionsList = document.getElementById('suggestionsList');
const coachFeed = document.getElementById('coachFeed');
const questionForm = document.getElementById('questionForm');
const questionInput = document.getElementById('questionInput');
const movesTable = document.getElementById('movesTable');
const pgnText = document.getElementById('pgnText');
const promoModal = document.getElementById('promoModal');
const promoChoices = document.getElementById('promoChoices');
const statusToast = document.getElementById('statusToast');

let toastTimer = null;
function showToast(msg, ms = 3200) {
  statusToast.textContent = msg;
  statusToast.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => statusToast.classList.add('hidden'), ms);
}

// --- API Helpers ---
async function postJson(url, body = {}) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return res.json();
}

// --- Coordinate Conversion ---
function sqToDisplayRC(sq) {
  const f = sq.charCodeAt(0) - 97;
  const r = 8 - parseInt(sq[1], 10);
  if (appState.flipped) {
    return [7 - r, 7 - f];
  }
  return [r, f];
}

function sqCenterSvg(sq) {
  const [dr, df] = sqToDisplayRC(sq);
  return { x: df * 100 + 50, y: dr * 100 + 50 };
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function formatRichText(text) {
  return escapeHtml(text)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/`(.+?)`/g, '<code>$1</code>')
    .replace(/\n/g, '<br>');
}

// --- Render Board ---
function renderBoard() {
  const st = appState.server;
  if (!st) return;

  const legalFromSelected = appState.selectedSquare
    ? st.legalMoves.filter((m) => m.from === appState.selectedSquare)
    : [];
  const legalTargets = new Map();
  for (const m of legalFromSelected) {
    legalTargets.set(m.to, m);
  }

  const hlMap = new Map();
  for (const h of st.highlights || []) {
    hlMap.set(h.square, h);
  }

  boardEl.innerHTML = '';
  for (let dr = 0; dr < 8; dr++) {
    for (let df = 0; df < 8; df++) {
      const r = appState.flipped ? 7 - dr : dr;
      const f = appState.flipped ? 7 - df : df;
      const sq = FILES[f] + (8 - r);
      const isLight = (r + f) % 2 === 0;
      const piece = st.board[r][f];

      const sqEl = document.createElement('div');
      sqEl.className = `square ${isLight ? 'light' : 'dark'}`;
      sqEl.dataset.square = sq;

      if (st.lastMove && (st.lastMove.from === sq || st.lastMove.to === sq)) {
        sqEl.classList.add('last-move');
      }
      if (appState.selectedSquare === sq) {
        sqEl.classList.add('selected');
      }
      if (st.status.inCheck && piece && piece.type === 'k' && piece.color === st.turn) {
        sqEl.classList.add('in-check');
      }
      if (hlMap.has(sq)) {
        const hl = hlMap.get(sq);
        sqEl.classList.add(`hl-${hl.color || 'amber'}`);
        if (hl.note) sqEl.title = hl.note;
      }

      if (df === 0) {
        const lbl = document.createElement('span');
        lbl.className = 'coord-rank';
        lbl.textContent = String(8 - r);
        sqEl.appendChild(lbl);
      }
      if (dr === 7) {
        const lbl = document.createElement('span');
        lbl.className = 'coord-file';
        lbl.textContent = FILES[f];
        sqEl.appendChild(lbl);
      }

      if (piece) {
        const pEl = document.createElement('div');
        pEl.className = 'piece';
        pEl.innerHTML = PIECE_SVG[piece.color + piece.type] || '';
        pEl.draggable = true;
        pEl.addEventListener('dragstart', (e) => {
          appState.selectedSquare = sq;
          e.dataTransfer.setData('text/plain', sq);
          // Re-highlight legal targets without destroying dragged node immediately
          setTimeout(() => renderLegalOverlaysOnly(), 0);
        });
        sqEl.appendChild(pEl);
      }

      if (legalTargets.has(sq)) {
        const marker = document.createElement('div');
        marker.className = piece ? 'legal-ring' : 'legal-dot';
        sqEl.appendChild(marker);
      }

      sqEl.addEventListener('click', () => handleSquareClick(sq));
      sqEl.addEventListener('dragover', (e) => e.preventDefault());
      sqEl.addEventListener('drop', (e) => {
        e.preventDefault();
        const from = e.dataTransfer.getData('text/plain') || appState.selectedSquare;
        if (from && from !== sq) {
          attemptMove(from, sq);
        }
      });

      boardEl.appendChild(sqEl);
    }
  }

  renderOverlayArrows();
}

function renderLegalOverlaysOnly() {
  const st = appState.server;
  if (!st || !appState.selectedSquare) return;
  const targets = new Set(st.legalMoves.filter((m) => m.from === appState.selectedSquare).map((m) => m.to));
  for (const sqEl of boardEl.querySelectorAll('.square')) {
    const sq = sqEl.dataset.square;
    sqEl.classList.toggle('selected', sq === appState.selectedSquare);
    sqEl.querySelectorAll('.legal-dot, .legal-ring').forEach((n) => n.remove());
    if (targets.has(sq)) {
      const hasPiece = !!sqEl.querySelector('.piece');
      const m = document.createElement('div');
      m.className = hasPiece ? 'legal-ring' : 'legal-dot';
      sqEl.appendChild(m);
    }
  }
}

// --- Render SVG Arrows ---
const ARROW_COLORS = {
  green:  { stroke: 'rgba(34, 197, 94, 0.88)',  badge: '#15803d' },
  blue:   { stroke: 'rgba(56, 189, 248, 0.88)', badge: '#0369a1' },
  red:    { stroke: 'rgba(239, 68, 68, 0.90)',  badge: '#b91c1c' },
  amber:  { stroke: 'rgba(245, 158, 11, 0.90)', badge: '#b45309' },
  purple: { stroke: 'rgba(168, 85, 247, 0.88)', badge: '#7e22ce' },
};

function renderOverlayArrows() {
  const st = appState.server;
  if (!st) return;

  const arrows = [...(st.arrows || [])];
  if (appState.hoverArrow) {
    arrows.push({ ...appState.hoverArrow, isHover: true });
  }

  if (arrows.length === 0) {
    overlaySvg.innerHTML = '';
    return;
  }

  const defs = [];
  const shapes = [];

  arrows.forEach((a, idx) => {
    if (!a.from || !a.to || a.from === a.to) return;
    const p1 = sqCenterSvg(a.from);
    const p2 = sqCenterSvg(a.to);
    const dx = p2.x - p1.x;
    const dy = p2.y - p1.y;
    const len = Math.hypot(dx, dy);
    if (len < 1) return;

    const ux = dx / len;
    const uy = dy / len;
    const startX = p1.x + ux * 18;
    const startY = p1.y + uy * 18;
    const endX = p2.x - ux * 26;
    const endY = p2.y - uy * 26;

    const palette = ARROW_COLORS[a.color || 'green'] || ARROW_COLORS.green;
    const markerId = `arrowHead_${idx}`;
    defs.push(
      `<marker id="${markerId}" markerWidth="4.2" markerHeight="4.2" refX="2.2" refY="2.1" orient="auto">
        <polygon points="0 0, 4.2 2.1, 0 4.2" fill="${palette.stroke}" />
      </marker>`
    );

    const width = a.isHover ? 18 : 14;
    shapes.push(
      `<line x1="${startX}" y1="${startY}" x2="${endX}" y2="${endY}"
        stroke="${palette.stroke}" stroke-width="${width}" stroke-linecap="round"
        marker-end="url(#${markerId})" ${a.isHover ? 'opacity="0.98"' : ''} />`
    );

    if (a.label) {
      const mx = (startX + endX) / 2;
      const my = (startY + endY) / 2;
      const label = escapeHtml(a.label);
      const boxW = Math.max(46, label.length * 10 + 16);
      shapes.push(
        `<g transform="translate(${mx}, ${my})">
          <rect x="${-boxW / 2}" y="-14" width="${boxW}" height="26" rx="13" fill="${palette.badge}" stroke="#fff" stroke-width="1.5" />
          <text x="0" y="4" text-anchor="middle" fill="#fff" font-size="14" font-weight="700" font-family="Segoe UI, sans-serif">${label}</text>
        </g>`
      );
    }
  });

  overlaySvg.innerHTML = `<defs>${defs.join('')}</defs>${shapes.join('')}`;
}

// --- Move Interaction ---
function isUserAllowedToMove(st) {
  if (!st || st.status.over) return false;
  if (st.mode === 'practice') return true;
  if (st.pendingDecision) return false;
  return st.turn === st.playerColor;
}

function handleSquareClick(sq) {
  const st = appState.server;
  if (!st || st.status.over) return;
  if (!isUserAllowedToMove(st)) {
    if (st.pendingDecision) {
      showToast('Elige primero si quieres deshacer tu jugada o seguir igualmente.');
    } else {
      showToast('Espera un instante: el entrenador está analizando...');
    }
    return;
  }

  if (appState.selectedSquare) {
    if (appState.selectedSquare === sq) {
      appState.selectedSquare = null;
      renderBoard();
      return;
    }
    const isLegal = st.legalMoves.some((m) => m.from === appState.selectedSquare && m.to === sq);
    if (isLegal) {
      attemptMove(appState.selectedSquare, sq);
      return;
    }
  }

  // Select piece if it has legal moves
  const hasMoves = st.legalMoves.some((m) => m.from === sq);
  appState.selectedSquare = hasMoves ? sq : null;
  renderBoard();
}

async function attemptMove(from, to) {
  const st = appState.server;
  if (!isUserAllowedToMove(st)) return;

  const matching = st.legalMoves.filter((m) => m.from === from && m.to === to);
  if (matching.length === 0) {
    appState.selectedSquare = null;
    renderBoard();
    return;
  }

  // Check if promotion picker needed
  if (matching.some((m) => m.promotion)) {
    appState.pendingPromotion = { from, to, color: st.turn };
    openPromotionModal(st.turn);
    return;
  }

  appState.selectedSquare = null;
  const res = await postJson('/api/move', { from, to });
  if (!res.ok) showToast(res.error || 'Movimiento no válido');
}

function openPromotionModal(color) {
  promoChoices.innerHTML = '';
  for (const type of ['q', 'r', 'b', 'n']) {
    const btn = document.createElement('button');
    btn.className = 'promo-btn';
    btn.innerHTML = PIECE_SVG[color + type];
    btn.addEventListener('click', async () => {
      const p = appState.pendingPromotion;
      appState.pendingPromotion = null;
      appState.selectedSquare = null;
      promoModal.classList.add('hidden');
      if (p) await postJson('/api/move', { from: p.from, to: p.to, promotion: type });
    });
    promoChoices.appendChild(btn);
  }
  promoModal.classList.remove('hidden');
}

// --- Render Strips, Eval, Coach Panel ---
function renderCaptured(container, pieces, colorOfCaptured, diff) {
  container.innerHTML = '';
  for (const type of pieces) {
    const span = document.createElement('span');
    span.className = 'captured-piece';
    span.innerHTML = PIECE_SVG[colorOfCaptured + type] || '';
    container.appendChild(span);
  }
  if (diff > 0) {
    const d = document.createElement('span');
    d.className = 'material-diff';
    d.textContent = `+${diff}`;
    container.appendChild(d);
  }
}

function renderAll() {
  const st = appState.server;
  if (!st) return;

  // Sounds on new moves or coach messages
  if (st.history.length > appState.lastHistoryLen) {
    const last = st.history[st.history.length - 1];
    playTone(last?.captured ? 'capture' : 'move');
  }
  appState.lastHistoryLen = st.history.length;

  if (st.feed.length > appState.lastFeedCount) {
    const newest = st.feed[st.feed.length - 1];
    if (newest?.sender === 'coach' && appState.lastFeedCount > 0) playTone('coach');
  }
  appState.lastFeedCount = st.feed.length;

  // Agent Status Pill
  agentPill.className = 'agent-pill ' + (
    !st.agent.connected ? 'offline' : st.agent.state === 'thinking' ? 'thinking' : 'online'
  );
  agentLabel.textContent = st.agent.label;

  // Controls sync
  modeSelect.value = st.mode;
  botLevelSelect.value = st.botLevel;
  botLevelWrap.classList.toggle('hidden', st.mode === 'practice');

  if (lessonSelect.options.length === 0 && st.lessons) {
    for (const l of st.lessons) {
      const opt = document.createElement('option');
      opt.value = l.id;
      opt.textContent = `${l.category}: ${l.title}`;
      lessonSelect.appendChild(opt);
    }
  }
  if (st.lesson) {
    lessonSelect.value = st.lesson.id;
    lessonGoal.textContent = st.lesson.goal || st.lesson.description;
  }

  // Player Strips
  const topColor = appState.flipped ? 'w' : 'b';
  const bottomColor = appState.flipped ? 'b' : 'w';
  const colorName = (c) => {
    const base = c === 'w' ? 'Blancas' : 'Negras';
    if (st.mode === 'practice') return base;
    if (c === st.playerColor) return `${base} (Tú)`;
    return st.mode === 'copilot-bot' ? `${base} (Bot)` : `${base} (Agente)`;
  };

  document.getElementById('topName').textContent = colorName(topColor);
  document.getElementById('bottomName').textContent = colorName(bottomColor);
  document.getElementById('topAvatar').textContent = topColor === 'w' ? '♖' : '♜';
  document.getElementById('bottomAvatar').textContent = bottomColor === 'w' ? '♖' : '♜';
  document.getElementById('topTurnBadge').classList.toggle('hidden', st.turn !== topColor || st.status.over);
  document.getElementById('bottomTurnBadge').classList.toggle('hidden', st.turn !== bottomColor || st.status.over);

  const m = st.material;
  renderCaptured(
    document.getElementById('topCaptured'),
    topColor === 'w' ? m.capturedByW : m.capturedByB,
    topColor === 'w' ? 'b' : 'w',
    topColor === 'w' ? Math.max(0, m.diff) : Math.max(0, -m.diff)
  );
  renderCaptured(
    document.getElementById('bottomCaptured'),
    bottomColor === 'w' ? m.capturedByW : m.capturedByB,
    bottomColor === 'w' ? 'b' : 'w',
    bottomColor === 'w' ? Math.max(0, m.diff) : Math.max(0, -m.diff)
  );

  // Eval bar
  const clamped = Math.max(-8, Math.min(8, st.evalPawns || 0));
  const whitePct = 50 + (clamped / 8) * 46;
  evalBarWhite.style.height = `${appState.flipped ? 100 - whitePct : whitePct}%`;
  const sign = st.evalPawns > 0 ? '+' : '';
  evalScore.textContent = Math.abs(st.evalPawns) > 90 ? 'M' : `${sign}${(st.evalPawns || 0).toFixed(1)}`;

  // Principles strip (for player's color)
  if (st.motifs) {
    const c = st.playerColor;
    statCenter.textContent = `${st.motifs.centerControl[c]}/4`;
    statDev.textContent = `${st.motifs.developedMinors[c]}/4`;
    statKing.textContent = st.motifs.kingCastled[c] ? 'Enrocado ✓' : 'Sin enrocar';
  }

  // Pending decision banner
  if (st.pendingDecision) {
    decisionBanner.classList.remove('hidden');
    decisionReason.textContent = st.pendingDecision.reason || '¿Quieres deshacer tu jugada y probar la recomendación?';
  } else {
    decisionBanner.classList.add('hidden');
  }

  // Suggestions
  const suggs = st.suggestions || [];
  suggestionsSection.classList.toggle('hidden', suggs.length === 0);
  suggestionsList.innerHTML = '';
  for (const s of suggs) {
    const card = document.createElement('div');
    card.className = 'suggestion-card';
    card.innerHTML = `
      <div class="suggestion-main">
        <div class="suggestion-head">
          <span class="move-chip">${escapeHtml(s.san || s.uci)}</span>
          <span>${escapeHtml(s.title || 'Idea recomendada')}</span>
        </div>
        <p class="suggestion-reason">${escapeHtml(s.reason || '')}</p>
      </div>
      <button class="try-move-btn">Probar</button>
    `;
    card.addEventListener('mouseenter', () => {
      if (s.from && s.to) {
        appState.hoverArrow = { from: s.from, to: s.to, color: 'blue', label: s.san || '' };
        renderOverlayArrows();
      }
    });
    card.addEventListener('mouseleave', () => {
      appState.hoverArrow = null;
      renderOverlayArrows();
    });
    card.querySelector('.try-move-btn').addEventListener('click', async () => {
      appState.hoverArrow = null;
      const res = await postJson('/api/apply-suggestion', { uci: s.uci, san: s.san });
      if (!res.ok) showToast('Esa jugada ya no es legal en la posición actual.');
    });
    suggestionsList.appendChild(card);
  }

  // Coach Feed
  const wasAtBottom = coachFeed.scrollHeight - coachFeed.scrollTop - coachFeed.clientHeight < 60;
  coachFeed.innerHTML = '';
  const verdictText = {
    brilliant: '✨ Brillante',
    best: '🌟 Excelente',
    good: '👍 Buena',
    tip: '💡 Entrenador',
    info: '📌 Nota',
    inaccuracy: '⚡ Imprecisión',
    mistake: '⚠️ Error',
    blunder: '🚨 Peligro',
  };

  for (const item of st.feed || []) {
    const card = document.createElement('div');
    card.className = `feed-card ${item.sender || 'coach'}`;
    const badge = item.verdict && verdictText[item.verdict]
      ? `<span class="verdict-badge v-${item.verdict}">${verdictText[item.verdict]}</span>`
      : '';
    card.innerHTML = `
      <div class="feed-header">
        ${badge}
        <span>${escapeHtml(item.title || (item.sender === 'user' ? 'Tú' : 'Entrenador'))}</span>
      </div>
      <div>${formatRichText(item.text || '')}</div>
      ${item.promptForUser ? `<div class="coach-prompt">🤔 ${formatRichText(item.promptForUser)}</div>` : ''}
    `;
    coachFeed.appendChild(card);
  }
  if (wasAtBottom || st.feed.length <= 2) {
    coachFeed.scrollTop = coachFeed.scrollHeight;
  }

  // Moves Table
  movesTable.innerHTML = '';
  for (let i = 0; i < st.history.length; i += 2) {
    const num = Math.floor(i / 2) + 1;
    const w = st.history[i];
    const b = st.history[i + 1];
    movesTable.innerHTML += `
      <div class="move-num">${num}.</div>
      <div class="move-cell">${escapeHtml(w?.san || '')}</div>
      <div class="move-cell">${escapeHtml(b?.san || '')}</div>
    `;
  }
  pgnText.textContent = st.pgn || '(Aún no hay jugadas)';

  renderBoard();
}

// --- Event Listeners ---
document.getElementById('hintBtn').addEventListener('click', () => postJson('/api/action', { type: 'hint' }));
document.getElementById('explainBtn').addEventListener('click', () => postJson('/api/action', { type: 'explain' }));
document.getElementById('threatsBtn').addEventListener('click', () => postJson('/api/action', { type: 'threats' }));
document.getElementById('undoBtn').addEventListener('click', () => postJson('/api/undo', {}));
document.getElementById('newGameBtn').addEventListener('click', () =>
  postJson('/api/new-game', { lessonId: lessonSelect.value || 'standard', mode: modeSelect.value, botLevel: botLevelSelect.value })
);

decisionUndoBtn.addEventListener('click', () => postJson('/api/undo', { exact: true, steps: 1 }));
decisionContinueBtn.addEventListener('click', () => postJson('/api/continue', {}));

modeSelect.addEventListener('change', () => postJson('/api/settings', { mode: modeSelect.value }));
botLevelSelect.addEventListener('change', () => postJson('/api/settings', { botLevel: botLevelSelect.value }));
lessonSelect.addEventListener('change', async () => {
  await postJson('/api/new-game', { lessonId: lessonSelect.value, mode: modeSelect.value, botLevel: botLevelSelect.value });
  const chosen = appState.server?.lessons?.find((l) => l.id === lessonSelect.value);
  if (chosen) appState.flipped = chosen.playerColor === 'b';
});

flipBtn.addEventListener('click', () => {
  appState.flipped = !appState.flipped;
  renderAll();
});

soundBtn.addEventListener('click', () => {
  appState.soundEnabled = !appState.soundEnabled;
  soundBtn.textContent = appState.soundEnabled ? '🔊' : '🔇';
  soundBtn.classList.toggle('muted', !appState.soundEnabled);
});

questionForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const text = questionInput.value.trim();
  if (!text) return;
  questionInput.value = '';
  await postJson('/api/action', { type: 'question', text });
});

for (const btn of document.querySelectorAll('.tab-btn')) {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
    document.querySelectorAll('.tab-content').forEach((c) => c.classList.remove('active'));
    btn.classList.add('active');
    document.getElementById(btn.dataset.tab + 'Tab').classList.add('active');
  });
}

// --- Connect SSE Stream ---
function connectStream() {
  const es = new EventSource('/api/stream');
  es.onmessage = (ev) => {
    try {
      const next = JSON.parse(ev.data);
      const prevLesson = appState.server?.lesson?.id;
      appState.server = next;
      if ((!prevLesson && next.playerColor === 'b') || (prevLesson && prevLesson !== next.lesson?.id)) {
        appState.flipped = next.playerColor === 'b';
      }
      renderAll();
    } catch {}
  };
  es.onerror = () => {
    es.close();
    setTimeout(connectStream, 1500);
  };
}

connectStream();
