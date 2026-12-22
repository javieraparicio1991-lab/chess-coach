// Complete, zero-dependency Chess Rules Engine (FEN, SAN, Legal Moves, Status)

export const INITIAL_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

export const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
export const RANKS = ['8', '7', '6', '5', '4', '3', '2', '1'];

export function sqToCoords(sq) {
  const f = sq.charCodeAt(0) - 97;
  const r = 8 - parseInt(sq[1], 10);
  if (f < 0 || f > 7 || r < 0 || r > 7) return null;
  return [r, f];
}

export function coordsToSq(r, f) {
  if (r < 0 || r > 7 || f < 0 || f > 7) return null;
  return FILES[f] + (8 - r);
}

export function opposite(color) {
  return color === 'w' ? 'b' : 'w';
}

export class ChessGame {
  constructor(fen = INITIAL_FEN) {
    this.loadFen(fen);
  }

  loadFen(fen) {
    const parts = fen.trim().split(/\s+/);
    if (parts.length < 4) throw new Error(`Invalid FEN: ${fen}`);
    const [placement, turn, castling, ep, halfmove = '0', fullmove = '1'] = parts;

    this.board = Array.from({ length: 8 }, () => Array(8).fill(null));
    const rows = placement.split('/');
    if (rows.length !== 8) throw new Error(`Invalid FEN placement: ${placement}`);

    for (let r = 0; r < 8; r++) {
      let f = 0;
      for (const ch of rows[r]) {
        if (ch >= '1' && ch <= '8') {
          f += parseInt(ch, 10);
        } else {
          const color = ch === ch.toUpperCase() ? 'w' : 'b';
          const type = ch.toLowerCase();
          if (!'pnbrqk'.includes(type)) throw new Error(`Invalid piece in FEN: ${ch}`);
          this.board[r][f] = { color, type };
          f++;
        }
      }
      if (f !== 8) throw new Error(`Invalid FEN row ${r}: ${rows[r]}`);
    }

    this.turn = turn === 'b' ? 'b' : 'w';
    this.castling = {
      wK: castling.includes('K'),
      wQ: castling.includes('Q'),
      bK: castling.includes('k'),
      bQ: castling.includes('q'),
    };
    this.enPassant = ep === '-' ? null : ep;
    this.halfmoveClock = parseInt(halfmove, 10) || 0;
    this.fullmoveNumber = parseInt(fullmove, 10) || 1;
    this.initialFen = this.toFen();
    this.history = [];
    this.positionCounts = new Map();
    this._recordPosition();
  }

  clone() {
    const g = new ChessGame(this.toFen());
    g.initialFen = this.initialFen;
    g.history = this.history.map((h) => ({ ...h }));
    g.positionCounts = new Map(this.positionCounts);
    return g;
  }

  _positionKey() {
    let s = '';
    for (let r = 0; r < 8; r++) {
      let empty = 0;
      for (let f = 0; f < 8; f++) {
        const p = this.board[r][f];
        if (!p) {
          empty++;
        } else {
          if (empty) { s += empty; empty = 0; }
          s += p.color === 'w' ? p.type.toUpperCase() : p.type;
        }
      }
      if (empty) s += empty;
      if (r < 7) s += '/';
    }
    const c = (this.castling.wK ? 'K' : '') + (this.castling.wQ ? 'Q' : '') +
              (this.castling.bK ? 'k' : '') + (this.castling.bQ ? 'q' : '') || '-';
    return `${s} ${this.turn} ${c} ${this.enPassant || '-'}`;
  }

  _recordPosition() {
    const key = this._positionKey();
    this.positionCounts.set(key, (this.positionCounts.get(key) || 0) + 1);
    return key;
  }

  toFen() {
    return `${this._positionKey()} ${this.halfmoveClock} ${this.fullmoveNumber}`;
  }

  get(sq) {
    const c = sqToCoords(sq);
    if (!c) return null;
    return this.board[c[0]][c[1]];
  }

  findKing(color) {
    for (let r = 0; r < 8; r++) {
      for (let f = 0; f < 8; f++) {
        const p = this.board[r][f];
        if (p && p.color === color && p.type === 'k') return [r, f];
      }
    }
    return null;
  }

  isSquareAttacked(r, f, byColor) {
    // Pawn attacks
    const pawnRow = byColor === 'w' ? r + 1 : r - 1;
    if (pawnRow >= 0 && pawnRow <= 7) {
      for (const df of [-1, 1]) {
        const pf = f + df;
        if (pf >= 0 && pf <= 7) {
          const p = this.board[pawnRow][pf];
          if (p && p.color === byColor && p.type === 'p') return true;
        }
      }
    }

    // Knight attacks
    const knightDeltas = [[-2,-1],[-2,1],[-1,-2],[-1,2],[1,-2],[1,2],[2,-1],[2,1]];
    for (const [dr, df] of knightDeltas) {
      const nr = r + dr, nf = f + df;
      if (nr >= 0 && nr <= 7 && nf >= 0 && nf <= 7) {
        const p = this.board[nr][nf];
        if (p && p.color === byColor && p.type === 'n') return true;
      }
    }

    // King attacks
    for (let dr = -1; dr <= 1; dr++) {
      for (let df = -1; df <= 1; df++) {
        if (dr === 0 && df === 0) continue;
        const nr = r + dr, nf = f + df;
        if (nr >= 0 && nr <= 7 && nf >= 0 && nf <= 7) {
          const p = this.board[nr][nf];
          if (p && p.color === byColor && p.type === 'k') return true;
        }
      }
    }

    // Sliding: orthogonal (rook, queen)
    const ortho = [[-1,0],[1,0],[0,-1],[0,1]];
    for (const [dr, df] of ortho) {
      let nr = r + dr, nf = f + df;
      while (nr >= 0 && nr <= 7 && nf >= 0 && nf <= 7) {
        const p = this.board[nr][nf];
        if (p) {
          if (p.color === byColor && (p.type === 'r' || p.type === 'q')) return true;
          break;
        }
        nr += dr; nf += df;
      }
    }

    // Sliding: diagonal (bishop, queen)
    const diag = [[-1,-1],[-1,1],[1,-1],[1,1]];
    for (const [dr, df] of diag) {
      let nr = r + dr, nf = f + df;
      while (nr >= 0 && nr <= 7 && nf >= 0 && nf <= 7) {
        const p = this.board[nr][nf];
        if (p) {
          if (p.color === byColor && (p.type === 'b' || p.type === 'q')) return true;
          break;
        }
        nr += dr; nf += df;
      }
    }

    return false;
  }

  inCheck(color = this.turn) {
    const k = this.findKing(color);
    if (!k) return false;
    return this.isSquareAttacked(k[0], k[1], opposite(color));
  }

  _generatePseudoMoves(color = this.turn) {
    const moves = [];
    const enemy = opposite(color);

    for (let r = 0; r < 8; r++) {
      for (let f = 0; f < 8; f++) {
        const p = this.board[r][f];
        if (!p || p.color !== color) continue;
        const from = coordsToSq(r, f);

        if (p.type === 'p') {
          const dir = color === 'w' ? -1 : 1;
          const startRow = color === 'w' ? 6 : 1;
          const promoRow = color === 'w' ? 0 : 7;

          const pushR = r + dir;
          if (pushR >= 0 && pushR <= 7 && !this.board[pushR][f]) {
            if (pushR === promoRow) {
              for (const promo of ['q', 'r', 'b', 'n']) {
                moves.push({ from, to: coordsToSq(pushR, f), piece: 'p', color, promotion: promo });
              }
            } else {
              moves.push({ from, to: coordsToSq(pushR, f), piece: 'p', color });
              if (r === startRow) {
                const dblR = r + 2 * dir;
                if (!this.board[dblR][f]) {
                  moves.push({ from, to: coordsToSq(dblR, f), piece: 'p', color, doublePush: true });
                }
              }
            }
          }

          for (const df of [-1, 1]) {
            const cf = f + df;
            if (cf < 0 || cf > 7 || pushR < 0 || pushR > 7) continue;
            const target = this.board[pushR][cf];
            const toSq = coordsToSq(pushR, cf);
            if (target && target.color === enemy) {
              if (pushR === promoRow) {
                for (const promo of ['q', 'r', 'b', 'n']) {
                  moves.push({ from, to: toSq, piece: 'p', color, captured: target.type, promotion: promo });
                }
              } else {
                moves.push({ from, to: toSq, piece: 'p', color, captured: target.type });
              }
            } else if (this.enPassant && toSq === this.enPassant) {
              moves.push({ from, to: toSq, piece: 'p', color, captured: 'p', enPassant: true });
            }
          }
        } else if (p.type === 'n') {
          const deltas = [[-2,-1],[-2,1],[-1,-2],[-1,2],[1,-2],[1,2],[2,-1],[2,1]];
          for (const [dr, df] of deltas) {
            const nr = r + dr, nf = f + df;
            if (nr < 0 || nr > 7 || nf < 0 || nf > 7) continue;
            const target = this.board[nr][nf];
            if (!target || target.color === enemy) {
              moves.push({ from, to: coordsToSq(nr, nf), piece: 'n', color, captured: target ? target.type : undefined });
            }
          }
        } else if (p.type === 'b' || p.type === 'r' || p.type === 'q') {
          const dirs = [];
          if (p.type === 'b' || p.type === 'q') dirs.push([-1,-1],[-1,1],[1,-1],[1,1]);
          if (p.type === 'r' || p.type === 'q') dirs.push([-1,0],[1,0],[0,-1],[0,1]);
          for (const [dr, df] of dirs) {
            let nr = r + dr, nf = f + df;
            while (nr >= 0 && nr <= 7 && nf >= 0 && nf <= 7) {
              const target = this.board[nr][nf];
              if (!target) {
                moves.push({ from, to: coordsToSq(nr, nf), piece: p.type, color });
              } else {
                if (target.color === enemy) {
                  moves.push({ from, to: coordsToSq(nr, nf), piece: p.type, color, captured: target.type });
                }
                break;
              }
              nr += dr; nf += df;
            }
          }
        } else if (p.type === 'k') {
          for (let dr = -1; dr <= 1; dr++) {
            for (let df = -1; df <= 1; df++) {
              if (dr === 0 && df === 0) continue;
              const nr = r + dr, nf = f + df;
              if (nr < 0 || nr > 7 || nf < 0 || nf > 7) continue;
              const target = this.board[nr][nf];
              if (!target || target.color === enemy) {
                moves.push({ from, to: coordsToSq(nr, nf), piece: 'k', color, captured: target ? target.type : undefined });
              }
            }
          }

          // Castling
          const homeRow = color === 'w' ? 7 : 0;
          if (r === homeRow && f === 4 && !this.isSquareAttacked(homeRow, 4, enemy)) {
            const canK = color === 'w' ? this.castling.wK : this.castling.bK;
            const canQ = color === 'w' ? this.castling.wQ : this.castling.bQ;
            if (canK && !this.board[homeRow][5] && !this.board[homeRow][6]) {
              const rook = this.board[homeRow][7];
              if (rook && rook.color === color && rook.type === 'r' &&
                  !this.isSquareAttacked(homeRow, 5, enemy) &&
                  !this.isSquareAttacked(homeRow, 6, enemy)) {
                moves.push({ from, to: coordsToSq(homeRow, 6), piece: 'k', color, castling: 'K' });
              }
            }
            if (canQ && !this.board[homeRow][3] && !this.board[homeRow][2] && !this.board[homeRow][1]) {
              const rook = this.board[homeRow][0];
              if (rook && rook.color === color && rook.type === 'r' &&
                  !this.isSquareAttacked(homeRow, 3, enemy) &&
                  !this.isSquareAttacked(homeRow, 2, enemy)) {
                moves.push({ from, to: coordsToSq(homeRow, 2), piece: 'k', color, castling: 'Q' });
              }
            }
          }
        }
      }
    }
    return moves;
  }

  _applyMoveFast(move) {
    const [fr, ff] = sqToCoords(move.from);
    const [tr, tf] = sqToCoords(move.to);
    const moving = this.board[fr][ff];
    const capturedPiece = this.board[tr][tf];

    const undo = {
      fr, ff, tr, tf, moving, capturedPiece,
      enPassant: this.enPassant,
      castling: { ...this.castling },
      halfmoveClock: this.halfmoveClock,
      fullmoveNumber: this.fullmoveNumber,
      turn: this.turn,
      epCapturedPos: null,
      epCapturedPiece: null,
      rookMove: null,
    };

    this.board[fr][ff] = null;
    this.board[tr][tf] = move.promotion ? { color: moving.color, type: move.promotion } : moving;

    if (move.enPassant) {
      const capR = moving.color === 'w' ? tr + 1 : tr - 1;
      undo.epCapturedPos = [capR, tf];
      undo.epCapturedPiece = this.board[capR][tf];
      this.board[capR][tf] = null;
    }

    if (move.castling) {
      const row = moving.color === 'w' ? 7 : 0;
      if (move.castling === 'K') {
        undo.rookMove = { from: [row, 7], to: [row, 5], piece: this.board[row][7] };
        this.board[row][5] = this.board[row][7];
        this.board[row][7] = null;
      } else {
        undo.rookMove = { from: [row, 0], to: [row, 3], piece: this.board[row][0] };
        this.board[row][3] = this.board[row][0];
        this.board[row][0] = null;
      }
    }

    // Update castling rights
    if (moving.type === 'k') {
      if (moving.color === 'w') { this.castling.wK = false; this.castling.wQ = false; }
      else { this.castling.bK = false; this.castling.bQ = false; }
    }
    if (move.from === 'a1' || move.to === 'a1') this.castling.wQ = false;
    if (move.from === 'h1' || move.to === 'h1') this.castling.wK = false;
    if (move.from === 'a8' || move.to === 'a8') this.castling.bQ = false;
    if (move.from === 'h8' || move.to === 'h8') this.castling.bK = false;

    // Update en passant square
    if (move.doublePush) {
      const epR = (fr + tr) / 2;
      this.enPassant = coordsToSq(epR, ff);
    } else {
      this.enPassant = null;
    }

    // Clocks
    if (moving.type === 'p' || move.captured) {
      this.halfmoveClock = 0;
    } else {
      this.halfmoveClock++;
    }
    if (this.turn === 'b') this.fullmoveNumber++;
    this.turn = opposite(this.turn);

    return undo;
  }

  _undoMoveFast(undo) {
    this.board[undo.fr][undo.ff] = undo.moving;
    this.board[undo.tr][undo.tf] = undo.capturedPiece;
    if (undo.epCapturedPos) {
      this.board[undo.epCapturedPos[0]][undo.epCapturedPos[1]] = undo.epCapturedPiece;
    }
    if (undo.rookMove) {
      const { from, to, piece } = undo.rookMove;
      this.board[from[0]][from[1]] = piece;
      this.board[to[0]][to[1]] = null;
    }
    this.enPassant = undo.enPassant;
    this.castling = undo.castling;
    this.halfmoveClock = undo.halfmoveClock;
    this.fullmoveNumber = undo.fullmoveNumber;
    this.turn = undo.turn;
  }

  legalMoves(fromSquare = null) {
    const pseudo = this._generatePseudoMoves(this.turn);
    const legal = [];
    const mover = this.turn;
    for (const m of pseudo) {
      if (fromSquare && m.from !== fromSquare) continue;
      const undo = this._applyMoveFast(m);
      const safe = !this.inCheck(mover);
      this._undoMoveFast(undo);
      if (safe) legal.push(m);
    }
    return legal;
  }

  moveToSan(move, allLegal = null) {
    if (move.castling === 'K') {
      return this._appendCheckSuffix('O-O', move);
    }
    if (move.castling === 'Q') {
      return this._appendCheckSuffix('O-O-O', move);
    }

    let san = '';
    if (move.piece === 'p') {
      if (move.captured) {
        san += move.from[0] + 'x';
      }
      san += move.to;
      if (move.promotion) san += '=' + move.promotion.toUpperCase();
    } else {
      san += move.piece.toUpperCase();
      const peers = (allLegal || this.legalMoves()).filter(
        (m) => m.piece === move.piece && m.to === move.to && m.from !== move.from
      );
      if (peers.length > 0) {
        const sameFile = peers.some((m) => m.from[0] === move.from[0]);
        const sameRank = peers.some((m) => m.from[1] === move.from[1]);
        if (!sameFile) san += move.from[0];
        else if (!sameRank) san += move.from[1];
        else san += move.from;
      }
      if (move.captured) san += 'x';
      san += move.to;
    }

    return this._appendCheckSuffix(san, move);
  }

  _appendCheckSuffix(san, move) {
    const undo = this._applyMoveFast(move);
    let suffix = '';
    if (this.inCheck(this.turn)) {
      const replies = this.legalMoves();
      suffix = replies.length === 0 ? '#' : '+';
    }
    this._undoMoveFast(undo);
    return san + suffix;
  }

  makeMove(input) {
    const allLegal = this.legalMoves();
    let chosen = null;

    if (typeof input === 'string') {
      const cleaned = input.trim();
      // Try UCI like e2e4 or e7e8q
      if (/^[a-h][1-8][a-h][1-8][qrbn]?$/i.test(cleaned)) {
        const from = cleaned.slice(0, 2).toLowerCase();
        const to = cleaned.slice(2, 4).toLowerCase();
        const promo = cleaned[4]?.toLowerCase();
        chosen = allLegal.find(
          (m) => m.from === from && m.to === to && (!promo || m.promotion === promo)
        );
      }
      if (!chosen) {
        // Try SAN match (strip +/#/?/!)
        const targetSan = cleaned.replace(/[+#?!]+$/g, '').replace(/0-0-0/g, 'O-O-O').replace(/0-0/g, 'O-O');
        for (const m of allLegal) {
          const s = this.moveToSan(m, allLegal).replace(/[+#]+$/g, '');
          if (s === targetSan) {
            chosen = m;
            break;
          }
        }
      }
    } else if (input && typeof input === 'object') {
      const promo = input.promotion ? input.promotion.toLowerCase() : undefined;
      chosen = allLegal.find(
        (m) => m.from === input.from && m.to === input.to &&
               (m.promotion ? m.promotion === (promo || 'q') : !promo)
      );
    }

    if (!chosen) return null;

    const san = this.moveToSan(chosen, allLegal);
    const fenBefore = this.toFen();
    const undo = this._applyMoveFast(chosen);
    const posKey = this._recordPosition();
    const fenAfter = this.toFen();

    const record = {
      ...chosen,
      uci: chosen.from + chosen.to + (chosen.promotion || ''),
      san,
      fenBefore,
      fenAfter,
      posKey,
      undo,
    };
    this.history.push(record);
    return record;
  }

  undoMove() {
    if (this.history.length === 0) return null;
    const last = this.history.pop();
    const count = this.positionCounts.get(last.posKey) || 1;
    if (count <= 1) this.positionCounts.delete(last.posKey);
    else this.positionCounts.set(last.posKey, count - 1);
    this._undoMoveFast(last.undo);
    return last;
  }

  isInsufficientMaterial() {
    const pieces = [];
    for (let r = 0; r < 8; r++) {
      for (let f = 0; f < 8; f++) {
        const p = this.board[r][f];
        if (p && p.type !== 'k') pieces.push({ ...p, sqColor: (r + f) % 2 });
      }
    }
    if (pieces.length === 0) return true;
    if (pieces.length === 1 && (pieces[0].type === 'b' || pieces[0].type === 'n')) return true;
    if (pieces.length === 2 &&
        pieces[0].type === 'b' && pieces[1].type === 'b' &&
        pieces[0].color !== pieces[1].color &&
        pieces[0].sqColor === pieces[1].sqColor) {
      return true;
    }
    return false;
  }

  getStatus() {
    const legal = this.legalMoves();
    const check = this.inCheck(this.turn);
    if (legal.length === 0) {
      if (check) {
        return {
          over: true,
          result: this.turn === 'w' ? '0-1' : '1-0',
          winner: opposite(this.turn),
          reason: 'checkmate',
          inCheck: true,
        };
      }
      return { over: true, result: '1/2-1/2', winner: null, reason: 'stalemate', inCheck: false };
    }
    if (this.halfmoveClock >= 100) {
      return { over: true, result: '1/2-1/2', winner: null, reason: 'fifty-move', inCheck: check };
    }
    if ((this.positionCounts.get(this._positionKey()) || 0) >= 3) {
      return { over: true, result: '1/2-1/2', winner: null, reason: 'threefold', inCheck: check };
    }
    if (this.isInsufficientMaterial()) {
      return { over: true, result: '1/2-1/2', winner: null, reason: 'insufficient-material', inCheck: check };
    }
    return { over: false, result: '*', winner: null, reason: null, inCheck: check };
  }

  toPgnMoves() {
    const out = [];
    let moveNum = 1;
    for (let i = 0; i < this.history.length; i++) {
      const m = this.history[i];
      if (m.color === 'w') {
        out.push(`${moveNum}. ${m.san}`);
      } else {
        if (i === 0) out.push(`${moveNum}... ${m.san}`);
        else out.push(m.san);
        moveNum++;
      }
    }
    return out.join(' ');
  }

  toAscii() {
    const lines = ['  +------------------------+'];
    for (let r = 0; r < 8; r++) {
      let row = `${8 - r} |`;
      for (let f = 0; f < 8; f++) {
        const p = this.board[r][f];
        if (!p) row += ' . ';
        else row += ' ' + (p.color === 'w' ? p.type.toUpperCase() : p.type) + ' ';
      }
      row += '|';
      lines.push(row);
    }
    lines.push('  +------------------------+');
    lines.push('    a  b  c  d  e  f  g  h');
    return lines.join('\n');
  }

  getBoardArray() {
    return this.board.map((row) => row.map((cell) => (cell ? { ...cell } : null)));
  }

  getMaterial() {
    const values = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
    const count = { w: 0, b: 0 };
    const capturedByW = [];
    const capturedByB = [];
    const start = { p: 8, n: 2, b: 2, r: 2, q: 1 };
    const onBoard = { w: { p: 0, n: 0, b: 0, r: 0, q: 0 }, b: { p: 0, n: 0, b: 0, r: 0, q: 0 } };
    for (let r = 0; r < 8; r++) {
      for (let f = 0; f < 8; f++) {
        const p = this.board[r][f];
        if (!p) continue;
        count[p.color] += values[p.type];
        if (p.type !== 'k') onBoard[p.color][p.type]++;
      }
    }
    for (const type of ['q', 'r', 'b', 'n', 'p']) {
      for (let i = 0; i < Math.max(0, start[type] - onBoard.b[type]); i++) capturedByW.push(type);
      for (let i = 0; i < Math.max(0, start[type] - onBoard.w[type]); i++) capturedByB.push(type);
    }
    return {
      white: count.w,
      black: count.b,
      diff: count.w - count.b,
      capturedByW,
      capturedByB,
    };
  }
}
