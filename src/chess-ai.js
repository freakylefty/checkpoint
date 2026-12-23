import { Chess } from 'chess.js';
import {
  buildBlinkFens,
  getBlinkMoves,
  isMoveAllowed,
  getPositionKey,
} from './chess-rules.js';

const FILES = 'abcdefgh';
const PIECE_VALUES = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 0 };
const PROMOTIONS = ['q', 'r', 'b', 'n'];
const MOVE_FLAG_BITS = [
  [1, 'n'],
  [2, 'c'],
  [4, 'b'],
  [8, 'e'],
  [16, 'p'],
  [32, 'k'],
  [64, 'q'],
];
const MATE_SCORE = 100000;
const SEARCH_BLINK_LIMIT = 2;

function toSquare(index) {
  return `${FILES[index & 0x7]}${8 - (index >> 4)}`;
}

function getMoveFlags(flags) {
  return MOVE_FLAG_BITS
    .filter(([bit]) => flags & bit)
    .map(([, flag]) => flag)
    .join('');
}

export function getAiMoves(game, rules, blinkLimit = SEARCH_BLINK_LIMIT) {
  // Verbose moves also build SAN and before/after FEN values for display; search needs only move data.
  const chessMoves = game['_moves']({ legal: true }).map((move) => ({
    ...move,
    flags: getMoveFlags(move.flags),
    from: toSquare(move.from),
    to: toSquare(move.to),
  })).filter((move) => isMoveAllowed(move, rules));
  const moves = chessMoves;
  const kingSquare = game.board().reduce((square, rank, row) =>
    square || rank.reduce((found, piece, column) =>
      found || (piece?.color === game.turn() && piece.type === 'k'
        ? `${FILES[column]}${8 - row}`
        : null),
    null),
  null);
  if (!kingSquare) return moves;
  const blinkMoves = getBlinkMoves(game, kingSquare, rules).flatMap((move) => {
    if (move.promotion) {
      return PROMOTIONS.map((promotion) => ({ ...move, promotion }));
    }
    return [move];
  });
  if (blinkMoves.length > blinkLimit) {
    const board = game.board();
    const [kingRow, kingColumn] = [8 - Number(kingSquare[1]), FILES.indexOf(kingSquare[0])];
    const king = board[kingRow][kingColumn];
    const originalScore = evaluateBoard(board);
    blinkMoves.sort((a, b) => {
      const score = (move) => {
        const [toRow, toColumn] = [8 - Number(move.to[1]), FILES.indexOf(move.to[0])];
        const swappedPiece = board[toRow][toColumn];
        const pieceAtKingSquare = move.promotion
          ? { ...swappedPiece, type: move.promotion }
          : swappedPiece;
        return originalScore
          - scorePiece(king, kingRow, kingColumn)
          - scorePiece(swappedPiece, toRow, toColumn)
          + scorePiece(pieceAtKingSquare, kingRow, kingColumn)
          + scorePiece(king, toRow, toColumn);
      };
      return (game.turn() === 'w' ? score(b) - score(a) : score(a) - score(b));
    });
    blinkMoves.length = blinkLimit;
  }
  moves.push(...blinkMoves);
  return moves;
}

function scorePiece(piece, row, column) {
  const sign = piece.color === 'w' ? 1 : -1;
  const centerDistance = Math.abs(3.5 - column) + Math.abs(3.5 - row);
  const centerBonus = Math.round((7 - centerDistance) * 3);
  const pawnAdvance = piece.type === 'p'
    ? (piece.color === 'w' ? 6 - row : row - 1) * 5
    : 0;
  const pawnCenter = piece.type === 'p'
    ? (3.5 - Math.abs(3.5 - column)) * 4
    : 0;
  const homeRank = piece.color === 'w' ? 7 : 0;
  const development = ['n', 'b'].includes(piece.type) && row === homeRank
    ? -18
    : 0;
  return sign * (
    PIECE_VALUES[piece.type]
    + centerBonus
    + pawnAdvance
    + pawnCenter
    + development
  );
}

function evaluateBoard(board) {
  let score = 0;
  board.forEach((rank, row) => {
    rank.forEach((piece, column) => {
      if (!piece) return;
      score += scorePiece(piece, row, column);
    });
  });
  return score;
}

function evaluate(game) {
  return evaluateBoard(game.board());
}

function getMoveKey(move) {
  return `${move.type || 'chess'}:${move.from}:${move.to}:${move.promotion || ''}`;
}

function getHistoryKey(move) {
  return `${move.color}:${move.type || 'chess'}:${move.from}:${move.to}`;
}

function isQuietMove(move) {
  return !move.captured && !move.flags?.includes('e') && !move.promotion;
}

function orderMoves(moves, searchState, ply, preferredMoveKey) {
  const killers = searchState.killers[ply] || [];
  const score = (move) => {
    if (getMoveKey(move) === preferredMoveKey) return 1_000_000;
    if (move.captured || move.flags?.includes('e')) {
      return 100_000
        + (PIECE_VALUES[move.captured || 'p'] * 10)
        - PIECE_VALUES[move.piece || 'p']
        + (move.promotion ? PIECE_VALUES[move.promotion] : 0);
    }
    if (move.promotion) return 90_000 + PIECE_VALUES[move.promotion];
    if (isQuietMove(move)) {
      const moveKey = getMoveKey(move);
      const killerIndex = killers.indexOf(moveKey);
      if (killerIndex === 0) return 80_000;
      if (killerIndex === 1) return 79_000;
      return searchState.history.get(getHistoryKey(move)) || 0;
    }
    return 0;
  };
  return moves.sort((a, b) => score(b) - score(a));
}

function recordQuietCutoff(searchState, move, depth, ply) {
  if (!isQuietMove(move)) return;
  const moveKey = getMoveKey(move);
  const killers = searchState.killers[ply] || [];
  if (killers[0] !== moveKey) {
    searchState.killers[ply] = [moveKey, killers[0]].filter(Boolean).slice(0, 2);
  }
  const historyKey = getHistoryKey(move);
  searchState.history.set(
    historyKey,
    Math.min(100_000, (searchState.history.get(historyKey) || 0) + depth * depth),
  );
}

function applyMove(game, move) {
  if (move.type === 'blink') {
    const fens = buildBlinkFens(
      game,
      move.from,
      move.to,
      typeof move.promotion === 'string' ? move.promotion : undefined,
    );
    if (!fens) throw new Error('AI generated an invalid Blink move.');
    game.load(fens.afterFen);
    return;
  }
  const chessMove = {
    from: move.from,
    to: move.to,
  };
  if (move.promotion) chessMove.promotion = move.promotion;
  game.move(chessMove);
}

function searchMove(game, rules, move, depth, alpha, beta, ply, repetitions, searchState) {
  const previousFen = game.fen();
  applyMove(game, move);
  const childKey = getPositionKey(game.fen());
  repetitions.set(childKey, (repetitions.get(childKey) || 0) + 1);
  const score = search(
    game,
    rules,
    depth,
    alpha,
    beta,
    ply,
    repetitions,
    searchState,
  );
  const occurrences = repetitions.get(childKey) - 1;
  if (occurrences === 0) repetitions.delete(childKey);
  else repetitions.set(childKey, occurrences);
  game.load(previousFen);
  return score;
}

function search(game, rules, depth, alpha, beta, ply, repetitions, searchState) {
  searchState.nodes += 1;
  const fen = game.fen();
  const positionKey = getPositionKey(fen);
  const repetitionCount = repetitions.get(positionKey) || 0;
  const fiftyMoveDraw = game.isDrawByFiftyMoves();
  if (
    repetitionCount >= 3
    || game.isInsufficientMaterial()
  ) {
    return 0;
  }

  const [board, turn, castlingRights, enPassant, halfmoveClock] = fen.split(' ');
  const tableKey = [board, turn, castlingRights, enPassant, halfmoveClock].join(' ');
  const canUseTable = depth > 0 && repetitionCount <= 1 && !fiftyMoveDraw;
  searchState.ttProbes += canUseTable ? 1 : 0;
  const cached = canUseTable ? searchState.table.get(tableKey) : undefined;
  const originalAlpha = alpha;
  const originalBeta = beta;
  if (cached?.depth >= depth) {
    if (cached.bound === 'exact') {
      searchState.ttCutoffs += 1;
      return cached.score;
    }
    if (cached.bound === 'lower') alpha = Math.max(alpha, cached.score);
    if (cached.bound === 'upper') beta = Math.min(beta, cached.score);
    if (alpha >= beta) {
      searchState.ttCutoffs += 1;
      return cached.score;
    }
  }

  const moves = getAiMoves(game, rules);
  searchState.generatedMoves += moves.length;
  if (moves.length === 0) {
    return game.isCheck()
      ? (game.turn() === 'w' ? -MATE_SCORE + ply : MATE_SCORE - ply)
      : 0;
  }
  if (fiftyMoveDraw) return 0;
  if (depth === 0) return evaluate(game);

  if (cached?.bestMove) searchState.ttMoveOrders += 1;
  orderMoves(moves, searchState, ply, cached?.bestMove);

  const maximizing = game.turn() === 'w';
  let bestScore = maximizing ? -Infinity : Infinity;
  let bestMoveKey = null;
  let firstMove = true;
  for (const move of moves) {
    let score;
    if (firstMove) {
      score = searchMove(
        game, rules, move, depth - 1, alpha, beta, ply + 1, repetitions, searchState,
      );
    } else if (maximizing) {
      score = searchMove(
        game,
        rules,
        move,
        depth - 1,
        alpha,
        Math.min(beta, alpha + 1),
        ply + 1,
        repetitions,
        searchState,
      );
      if (score > alpha && score < beta) {
        score = searchMove(
          game, rules, move, depth - 1, alpha, beta, ply + 1, repetitions, searchState,
        );
      }
    } else {
      score = searchMove(
        game,
        rules,
        move,
        depth - 1,
        Math.max(alpha, beta - 1),
        beta,
        ply + 1,
        repetitions,
        searchState,
      );
      if (score < beta && score > alpha) {
        score = searchMove(
          game, rules, move, depth - 1, alpha, beta, ply + 1, repetitions, searchState,
        );
      }
    }
    firstMove = false;

    if (maximizing) {
      if (score > bestScore) {
        bestScore = score;
        bestMoveKey = getMoveKey(move);
      }
      alpha = Math.max(alpha, bestScore);
    } else {
      if (score < bestScore) {
        bestScore = score;
        bestMoveKey = getMoveKey(move);
      }
      beta = Math.min(beta, bestScore);
    }
    if (beta <= alpha) {
      searchState.alphaBetaCutoffs += 1;
      recordQuietCutoff(searchState, move, depth, ply);
      break;
    }
  }
  if (repetitionCount <= 1 && Math.abs(bestScore) < MATE_SCORE - 1000) {
    searchState.table.set(tableKey, {
      bestMove: bestMoveKey,
      bound: bestScore <= originalAlpha
        ? 'upper'
        : bestScore >= originalBeta
          ? 'lower'
          : 'exact',
      depth,
      score: bestScore,
    });
  }
  return bestScore;
}

export function chooseAiMove(
  fen,
  rules,
  moveRecords,
  startingFen,
  depth = 2,
  metrics = null,
) {
  const game = new Chess(fen);
  const moves = getAiMoves(game, rules, Infinity);
  if (moves.length === 0) return null;

  const repetitions = new Map();
  const searchState = {
    alphaBetaCutoffs: 0,
    generatedMoves: 0,
    history: new Map(),
    iterations: [],
    killers: [],
    nodes: 0,
    table: new Map(),
    ttCutoffs: 0,
    ttMoveOrders: 0,
    ttProbes: 0,
  };
  [startingFen, ...moveRecords.map((record) => record.afterFen)].forEach((position) => {
    const key = getPositionKey(position);
    repetitions.set(key, (repetitions.get(key) || 0) + 1);
  });

  const rootKey = getPositionKey(fen);
  let bestMove = null;
  let bestScore = game.turn() === 'w' ? -Infinity : Infinity;
  for (let currentDepth = 1; currentDepth <= depth; currentDepth += 1) {
    const iterationStart = performance.now();
    const startNodes = searchState.nodes;
    const startTtCutoffs = searchState.ttCutoffs;
    const startAlphaBetaCutoffs = searchState.alphaBetaCutoffs;
    const preferredMove = bestMove ? getMoveKey(bestMove) : undefined;
    const orderedMoves = orderMoves([...moves], searchState, 0, preferredMove);
    searchState.generatedMoves += orderedMoves.length;
    const maximizing = game.turn() === 'w';
    let iterationBestMove = null;
    let iterationBestScore = maximizing ? -Infinity : Infinity;
    let alpha = -Infinity;
    let beta = Infinity;

    let firstMove = true;
    for (const move of orderedMoves) {
      searchState.nodes += 1;
      let score;
      if (firstMove) {
        score = searchMove(
          game,
          rules,
          move,
          currentDepth - 1,
          alpha,
          beta,
          1,
          repetitions,
          searchState,
        );
      } else if (maximizing) {
        score = searchMove(
          game,
          rules,
          move,
          currentDepth - 1,
          alpha,
          Math.min(beta, alpha + 1),
          1,
          repetitions,
          searchState,
        );
        if (score > alpha && score < beta) {
          score = searchMove(
            game,
            rules,
            move,
            currentDepth - 1,
            alpha,
            beta,
            1,
            repetitions,
            searchState,
          );
        }
      } else {
        score = searchMove(
          game,
          rules,
          move,
          currentDepth - 1,
          Math.max(alpha, beta - 1),
          beta,
          1,
          repetitions,
          searchState,
        );
        if (score < beta && score > alpha) {
          score = searchMove(
            game,
            rules,
            move,
            currentDepth - 1,
            alpha,
            beta,
            1,
            repetitions,
            searchState,
          );
        }
      }
      firstMove = false;

      if (
        (maximizing && score > iterationBestScore)
        || (!maximizing && score < iterationBestScore)
      ) {
        iterationBestMove = move;
        iterationBestScore = score;
      }
      if (maximizing) alpha = Math.max(alpha, iterationBestScore);
      else beta = Math.min(beta, iterationBestScore);
    }

    bestMove = iterationBestMove;
    bestScore = iterationBestScore;
    searchState.table.set(rootKey, {
      bestMove: getMoveKey(bestMove),
      bound: 'exact',
      depth: currentDepth,
      score: bestScore,
    });
    searchState.iterations.push({
      alphaBetaCutoffs: searchState.alphaBetaCutoffs - startAlphaBetaCutoffs,
      depth: currentDepth,
      elapsedMs: Math.round(performance.now() - iterationStart),
      nodes: searchState.nodes - startNodes,
      ttCutoffs: searchState.ttCutoffs - startTtCutoffs,
    });
  }

  if (metrics) {
    Object.assign(metrics, {
      alphaBetaCutoffs: searchState.alphaBetaCutoffs,
      generatedMoves: searchState.generatedMoves,
      iterations: searchState.iterations,
      nodes: searchState.nodes,
      ttCutoffs: searchState.ttCutoffs,
      ttMoveOrders: searchState.ttMoveOrders,
      ttProbes: searchState.ttProbes,
    });
  }
  return bestMove;
}
