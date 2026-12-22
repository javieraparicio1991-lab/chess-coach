// Comprehensive unit + perft tests for Chess Coach Studio engine & evaluator

import assert from 'node:assert/strict';
import { ChessGame, INITIAL_FEN } from '../src/chess.mjs';
import { analyzePosition, evaluatePlayedMove, pickBotMove } from '../src/evaluator.mjs';

function perft(game, depth) {
  if (depth === 0) return 1;
  const moves = game.legalMoves();
  if (depth === 1) return moves.length;
  let nodes = 0;
  for (const m of moves) {
    const undo = game._applyMoveFast(m);
    nodes += perft(game, depth - 1);
    game._undoMoveFast(undo);
  }
  return nodes;
}

console.log('1. Testing Perft on starting position (depths 1..3)...');
{
  const g = new ChessGame(INITIAL_FEN);
  assert.equal(perft(g, 1), 20);
  assert.equal(perft(g, 2), 400);
  assert.equal(perft(g, 3), 8902);
  assert.equal(g.toFen(), INITIAL_FEN, 'FEN preserved after perft');
}

console.log('2. Testing Perft on Kiwipete position (castling, en passant, promotions, pins)...');
{
  const kiwipete = 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1';
  const g = new ChessGame(kiwipete);
  assert.equal(perft(g, 1), 48);
  assert.equal(perft(g, 2), 2039);
}

console.log('3. Testing Scholar\'s Mate detection & SAN parsing/generation...');
{
  const g = new ChessGame();
  assert.ok(g.makeMove('e4'));
  assert.ok(g.makeMove('e5'));
  assert.ok(g.makeMove('Qh5'));
  assert.ok(g.makeMove('Nc6'));
  assert.ok(g.makeMove('Bc4'));
  assert.ok(g.makeMove('Nf6'));
  const mate = g.makeMove('Qxf7');
  assert.ok(mate);
  assert.equal(mate.san, 'Qxf7#');
  const status = g.getStatus();
  assert.equal(status.over, true);
  assert.equal(status.reason, 'checkmate');
  assert.equal(status.winner, 'w');

  // Undo mate and verify board restores cleanly
  g.undoMove();
  assert.equal(g.getStatus().over, false);
}

console.log('4. Testing En Passant and Castling...');
{
  const g = new ChessGame('rnbqkbnr/ppp1pppp/8/3pP3/8/8/PPPP1PPP/RNBQKBNR w KQkq d6 0 3');
  const ep = g.makeMove('exd6');
  assert.ok(ep);
  assert.equal(ep.enPassant, true);
  assert.equal(g.get('d5'), null, 'Captured pawn removed on en passant');
  g.undoMove();
  assert.equal(g.get('d5')?.type, 'p', 'Captured pawn restored on undo');

  const gCastle = new ChessGame('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1');
  const oo = gCastle.makeMove('O-O');
  assert.ok(oo);
  assert.equal(gCastle.get('g1')?.type, 'k');
  assert.equal(gCastle.get('f1')?.type, 'r');
  gCastle.undoMove();
  assert.equal(gCastle.get('e1')?.type, 'k');
  assert.equal(gCastle.get('h1')?.type, 'r');
}

console.log('5. Testing Evaluator finds Mate in 1 and flags Blunders...');
{
  // White has Qxf7#
  const fenBeforeMate = 'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4';
  const analysis = analyzePosition(fenBeforeMate, { depth: 2, topN: 3 });
  assert.equal(analysis.topMoves[0].san, 'Qxf7#');

  // Hanging the queen (Qg4 allows Bxg4) should be flagged as blunder
  const fenB = 'rnbqkbnr/ppp1pppp/8/3p4/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2';
  const ev = evaluatePlayedMove(fenB, 'd1g4', 3);
  assert.ok(ev && ev.bestMove);
  assert.equal(ev.classification, 'blunder');

  const bot = pickBotMove(new ChessGame(), 'casual');
  assert.ok(bot && bot.uci);
}

console.log('ALL TESTS PASSED!');
