// Tactical & Positional Evaluator + Minimax Alpha-Beta Search + Pedagogical Motif Detector

import { ChessGame, coordsToSq, opposite, sqToCoords } from './chess.mjs';

const PIECE_VALUE = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 20000 };

// Piece-Square Tables (from White's perspective, row 0 = rank 8, row 7 = rank 1)
const PST = {
  p: [
    [0,  0,  0,  0,  0,  0,  0,  0],
    [50, 50, 50, 50, 50, 50, 50, 50],
    [10, 10, 20, 30, 30, 20, 10, 10],
    [5,  5, 10, 27, 27, 10,  5,  5],
    [0,  0,  0, 24, 24,  0,  0,  0],
    [5, -5,-10,  0,  0,-10, -5,  5],
    [5, 10, 10,-22,-22, 10, 10,  5],
    [0,  0,  0,  0,  0,  0,  0,  0],
  ],
  n: [
    [-50,-40,-30,-30,-30,-30,-40,-50],
    [-40,-20,  0,  0,  0,  0,-20,-40],
    [-30,  0, 10, 15, 15, 10,  0,-30],
    [-30,  5, 15, 20, 20, 15,  5,-30],
    [-30,  0, 15, 20, 20, 15,  0,-30],
    [-30,  5, 10, 15, 15, 10,  5,-30],
    [-40,-20,  0,  5,  5,  0,-20,-40],
    [-50,-40,-30,-30,-30,-30,-40,-50],
  ],
  b: [
    [-20,-10,-10,-10,-10,-10,-10,-20],
    [-10,  0,  0,  0,  0,  0,  0,-10],
    [-10,  0,  8, 12, 12,  8,  0,-10],
    [-10,  6,  6, 12, 12,  6,  6,-10],
    [-10,  0, 12, 12, 12, 12,  0,-10],
    [-10, 10, 10, 10, 10, 10, 10,-10],
    [-10,  5,  0,  0,  0,  0,  5,-10],
    [-20,-10,-10,-10,-10,-10,-10,-20],
  ],
  r: [
    [0,  0,  0,  0,  0,  0,  0,  0],
    [5, 10, 10, 10, 10, 10, 10,  5],
    [-5, 0,  0,  0,  0,  0,  0, -5],
    [-5, 0,  0,  0,  0,  0,  0, -5],
    [-5, 0,  0,  0,  0,  0,  0, -5],
    [-5, 0,  0,  0,  0,  0,  0, -5],
    [-5, 0,  0,  0,  0,  0,  0, -5],
    [0,  0,  0,  5,  5,  0,  0,  0],
  ],
  q: [
    [-20,-10,-10, -5, -5,-10,-10,-20],
    [-10,  0,  0,  0,  0,  0,  0,-10],
    [-10,  0,  5,  5,  5,  5,  0,-10],
    [-5,   0,  5,  5,  5,  5,  0, -5],
    [0,    0,  5,  5,  5,  5,  0, -5],
    [-10,  5,  5,  5,  5,  5,  0,-10],
    [-10,  0,  5,  0,  0,  0,  0,-10],
    [-20,-10,-10, -5, -5,-10,-10,-20],
  ],
  k: [
    [-30,-40,-40,-50,-50,-40,-40,-30],
    [-30,-40,-40,-50,-50,-40,-40,-30],
    [-30,-40,-40,-50,-50,-40,-40,-30],
    [-30,-40,-40,-50,-50,-40,-40,-30],
    [-20,-30,-30,-40,-40,-30,-30,-20],
    [-10,-20,-20,-20,-20,-20,-20,-10],
    [20,  20,  0,  0,  0,  0, 20, 20],
    [20,  30, 10,  0,  0, 10, 30, 20],
  ],
};

// Returns static eval in centipawns from White's perspective (+ = White better)
export function evaluateStatic(game) {
  let score = 0;
  let wBishops = 0;
  let bBishops = 0;

  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      const p = game.board[r][f];
      if (!p) continue;
      const base = PIECE_VALUE[p.type];
      const pstRow = p.color === 'w' ? r : 7 - r;
      const pos = PST[p.type][pstRow][f];
      if (p.color === 'w') {
        score += base + pos;
        if (p.type === 'b') wBishops++;
      } else {
        score -= base + pos;
        if (p.type === 'b') bBishops++;
      }
    }
  }
  if (wBishops >= 2) score += 30;
  if (bBishops >= 2) score -= 30;
  return score;
}

function orderMoves(moves) {
  return moves.sort((a, b) => {
    const scoreA = (a.captured ? PIECE_VALUE[a.captured] * 10 - PIECE_VALUE[a.piece] : 0) +
                   (a.promotion ? PIECE_VALUE[a.promotion] * 8 : 0) +
                   (a.castling ? 60 : 0);
    const scoreB = (b.captured ? PIECE_VALUE[b.captured] * 10 - PIECE_VALUE[b.piece] : 0) +
                   (b.promotion ? PIECE_VALUE[b.promotion] * 8 : 0) +
                   (b.castling ? 60 : 0);
    return scoreB - scoreA;
  });
}

function quiescence(game, alpha, beta, colorSign, qDepth = 3) {
  const standPat = evaluateStatic(game) * colorSign;
  if (standPat >= beta) return beta;
  if (standPat > alpha) alpha = standPat;
  if (qDepth <= 0) return alpha;

  const captures = orderMoves(game.legalMoves().filter((m) => m.captured || m.promotion));
  for (const m of captures) {
    const undo = game._applyMoveFast(m);
    const score = -quiescence(game, -beta, -alpha, -colorSign, qDepth - 1);
    game._undoMoveFast(undo);
    if (score >= beta) return beta;
    if (score > alpha) alpha = score;
  }
  return alpha;
}

function negamax(game, depth, alpha, beta, colorSign, ply) {
  const moves = game.legalMoves();
  if (moves.length === 0) {
    if (game.inCheck(game.turn)) {
      return -100000 + ply; // Checkmate
    }
    return 0; // Stalemate
  }
  if (depth <= 0) {
    return quiescence(game, alpha, beta, colorSign, 3);
  }

  orderMoves(moves);
  let best = -Infinity;
  for (const m of moves) {
    const undo = game._applyMoveFast(m);
    const score = -negamax(game, depth - 1, -beta, -alpha, -colorSign, ply + 1);
    game._undoMoveFast(undo);
    if (score > best) best = score;
    if (score > alpha) alpha = score;
    if (alpha >= beta) break;
  }
  return best;
}

/**
 * Analyze current position, returning top N legal moves ranked from the side-to-move's perspective,
 * plus white-perspective centipawn scores and tactical/positional motifs.
 */
export function analyzePosition(gameOrFen, { depth = 3, topN = 4 } = {}) {
  const game = typeof gameOrFen === 'string' ? new ChessGame(gameOrFen) : gameOrFen.clone();
  const status = game.getStatus();
  const colorSign = game.turn === 'w' ? 1 : -1;

  if (status.over) {
    let evalWhite = 0;
    if (status.reason === 'checkmate') evalWhite = status.winner === 'w' ? 100000 : -100000;
    return {
      fen: game.toFen(),
      turn: game.turn,
      status,
      evalWhite,
      evalPawns: +(evalWhite / 100).toFixed(2),
      topMoves: [],
      motifs: detectMotifs(game),
    };
  }

  const allLegal = orderMoves(game.legalMoves());
  const scored = [];

  for (const m of allLegal) {
    const san = game.moveToSan(m, allLegal);
    const undo = game._applyMoveFast(m);
    const scoreForMover = -negamax(game, Math.max(0, depth - 1), -200000, 200000, -colorSign, 1);
    game._undoMoveFast(undo);
    const evalWhite = scoreForMover * colorSign;
    scored.push({
      san,
      uci: m.from + m.to + (m.promotion || ''),
      from: m.from,
      to: m.to,
      piece: m.piece,
      captured: m.captured || null,
      promotion: m.promotion || null,
      castling: m.castling || null,
      scoreForMover,
      evalWhite,
      evalPawns: +(evalWhite / 100).toFixed(2),
    });
  }

  scored.sort((a, b) => b.scoreForMover - a.scoreForMover);
  const best = scored[0];

  return {
    fen: game.toFen(),
    turn: game.turn,
    status,
    evalWhite: best ? best.evalWhite : 0,
    evalPawns: best ? best.evalPawns : 0,
    topMoves: scored.slice(0, topN),
    motifs: detectMotifs(game),
  };
}

/**
 * Pick a bot move calibrated to difficulty: 'beginner' | 'casual' | 'intermediate'
 */
export function pickBotMove(game, level = 'casual') {
  const depth = level === 'intermediate' ? 3 : 2;
  const analysis = analyzePosition(game, { depth, topN: 8 });
  if (analysis.topMoves.length === 0) return null;

  const moves = analysis.topMoves;
  if (level === 'intermediate') {
    // Pick best 80% of the time, or 2nd best if close
    if (moves.length > 1 && Math.random() < 0.25 && moves[0].scoreForMover - moves[1].scoreForMover < 80) {
      return moves[1];
    }
    return moves[0];
  }

  if (level === 'casual') {
    // Pick among top 3 within 140cp, slight randomness so it feels human
    const pool = moves.filter((m) => moves[0].scoreForMover - m.scoreForMover <= 140).slice(0, 3);
    return pool[Math.floor(Math.random() * pool.length)] || moves[0];
  }

  // beginner: allow suboptimal moves occasionally, avoid instant mate-in-1 blunders only half the time
  const pool = moves.slice(0, Math.min(5, moves.length));
  const weights = [0.35, 0.25, 0.2, 0.12, 0.08];
  let r = Math.random();
  for (let i = 0; i < pool.length; i++) {
    r -= weights[i] || 0.05;
    if (r <= 0) return pool[i];
  }
  return pool[0];
}

/**
 * Pedagogical motif detector: detects undefended / hanging pieces, center control,
 * development status, and king safety for both sides.
 */
export function detectMotifs(game) {
  const hanging = { w: [], b: [] };
  const attackedValuable = { w: [], b: [] };
  const centerSquares = ['d4', 'e4', 'd5', 'e5'];
  const centerControl = { w: 0, b: 0 };

  for (const sq of centerSquares) {
    const [r, f] = sqToCoords(sq);
    if (game.isSquareAttacked(r, f, 'w')) centerControl.w++;
    if (game.isSquareAttacked(r, f, 'b')) centerControl.b++;
  }

  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      const p = game.board[r][f];
      if (!p || p.type === 'k') continue;
      const sq = coordsToSq(r, f);
      const enemy = opposite(p.color);
      const isAttacked = game.isSquareAttacked(r, f, enemy);
      if (!isAttacked) continue;
      const isDefended = game.isSquareAttacked(r, f, p.color);
      if (!isDefended) {
        hanging[p.color].push({ square: sq, piece: p.type, value: PIECE_VALUE[p.type] });
      } else if (PIECE_VALUE[p.type] >= 320) {
        attackedValuable[p.color].push({ square: sq, piece: p.type, value: PIECE_VALUE[p.type] });
      }
    }
  }

  // Minor piece development (off starting squares)
  const wStarts = { b1: 'n', g1: 'n', c1: 'b', f1: 'b' };
  const bStarts = { b8: 'n', g8: 'n', c8: 'b', f8: 'b' };
  let wUndeveloped = 0, bUndeveloped = 0;
  for (const [sq, t] of Object.entries(wStarts)) {
    const p = game.get(sq);
    if (p && p.color === 'w' && p.type === t) wUndeveloped++;
  }
  for (const [sq, t] of Object.entries(bStarts)) {
    const p = game.get(sq);
    if (p && p.color === 'b' && p.type === t) bUndeveloped++;
  }

  const wKing = game.findKing('w');
  const bKing = game.findKing('b');
  const wKingSafe = wKing ? (wKing[0] === 7 && (wKing[1] === 6 || wKing[1] === 2)) : false;
  const bKingSafe = bKing ? (bKing[0] === 0 && (bKing[1] === 6 || bKing[1] === 2)) : false;

  return {
    hanging,
    attackedValuable,
    centerControl,
    developedMinors: { w: 4 - wUndeveloped, b: 4 - bUndeveloped },
    kingCastled: { w: wKingSafe, b: bKingSafe },
  };
}

/**
 * Evaluate the quality of a move that was just played (given FEN before and move UCI/SAN).
 */
export function evaluatePlayedMove(fenBefore, uciOrSan, depth = 3) {
  const before = analyzePosition(fenBefore, { depth, topN: 5 });
  const game = new ChessGame(fenBefore);
  const mover = game.turn;
  const moverSign = mover === 'w' ? 1 : -1;
  const bestScore = before.topMoves[0]?.scoreForMover ?? 0;

  const moved = game.makeMove(uciOrSan);
  if (!moved) return null;

  const after = analyzePosition(game, { depth: Math.max(2, depth - 1), topN: 3 });
  const playedScore = after.evalWhite * moverSign;
  const cpLoss = Math.max(0, bestScore - playedScore);

  let classification = 'good';
  if (before.topMoves[0]?.uci === moved.uci || cpLoss <= 25) classification = 'best';
  else if (cpLoss <= 60) classification = 'good';
  else if (cpLoss <= 130) classification = 'inaccuracy';
  else if (cpLoss <= 260) classification = 'mistake';
  else classification = 'blunder';

  return {
    played: moved.san,
    playedUci: moved.uci,
    classification,
    cpLoss,
    bestMove: before.topMoves[0] || null,
    alternatives: before.topMoves.slice(0, 3),
    evalAfterWhite: after.evalWhite,
    evalAfterPawns: after.evalPawns,
    opponentBestReply: after.topMoves[0] || null,
    motifsAfter: after.motifs,
  };
}
