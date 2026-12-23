import { describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import { chooseAiMove, getAiMoves } from './chess-ai.js';
import {
  buildBlinkFens,
  getAllowedMoves,
  getBlinkMoves,
} from './chess-rules.js';

const rules = { blink: true, castling: true, enPassant: true };

describe('chess opponent', () => {
  it('matches chess.js legal moves with castling, en passant, and promotion rules', () => {
    const positions = [
      new Chess(),
      new Chess('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1'),
      new Chess('4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1'),
      new Chess('4k3/P7/8/8/8/8/8/4K3 w - - 0 1'),
    ];

    const ruleSets = [
      rules,
      { ...rules, castling: false },
      { ...rules, enPassant: false },
      { ...rules, castling: false, enPassant: false },
    ];

    ruleSets.forEach((testRules) => positions.forEach((game) => {
      const actual = getAiMoves(game, { ...testRules, blink: false }, Infinity)
        .map(({ color, from, to, piece, captured, promotion, flags }) => ({
          color, from, to, piece, captured, promotion, flags,
        }))
        .sort((a, b) => `${a.from}${a.to}${a.promotion}`.localeCompare(`${b.from}${b.to}${b.promotion}`));
      const expected = game.moves({ verbose: true })
        .map(({ color, from, to, piece, captured, promotion, flags }) => ({
          color, from, to, piece, captured, promotion, flags,
        }))
        .filter((move) => {
          if (!testRules.castling && (move.flags.includes('k') || move.flags.includes('q'))) return false;
          if (!testRules.enPassant && move.flags.includes('e')) return false;
          return true;
        })
        .sort((a, b) => `${a.from}${a.to}${a.promotion}`.localeCompare(`${b.from}${b.to}${b.promotion}`));

      expect(actual).toEqual(expected);
    }));
  });

  it('only offers Blink moves accepted by the position validator', () => {
    const positions = [
      new Chess(),
      new Chess('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR b KQkq - 0 1'),
      new Chess('4k3/8/8/8/8/8/8/R3K2R w KQ - 0 1'),
      new Chess('4k3/8/8/8/8/8/PP6/4K3 w - - 0 1'),
    ];

    positions.forEach((game) => {
      const king = game.board().flatMap((rank, row) =>
        rank.map((piece, column) => piece?.type === 'k' && piece.color === game.turn()
          ? `${'abcdefgh'[column]}${8 - row}`
          : null),
      ).find(Boolean);
      if (!king) return;
      const expected = game.board().flatMap((rank, row) =>
        rank.flatMap((piece, column) => {
          if (!piece || piece.color !== game.turn() || `${'abcdefgh'[column]}${8 - row}` === king) {
            return [];
          }
          const to = `${'abcdefgh'[column]}${8 - row}`;
          const needsPromotion = piece.type === 'p'
            && king[1] === (piece.color === 'w' ? '8' : '1');
          const fens = buildBlinkFens(game, king, to, needsPromotion ? 'q' : undefined);
          return fens && !new Chess(fens.validationFen).isCheck() ? [to] : [];
        }),
      ).sort();
      const actual = getBlinkMoves(game, king, rules).map((move) => move.to).sort();
      expect(actual).toEqual(expected);
    });
  });

  it('chooses a legal move without changing the supplied position', () => {
    const game = new Chess();
    game.move('e4');
    const fen = game.fen();
    const moveRecords = [{ afterFen: fen }];

    const move = chooseAiMove(fen, rules, moveRecords, new Chess().fen(), 1);
    const legalMoves = game.board().flatMap((rank, row) =>
      rank.flatMap((piece, column) =>
        piece?.color === game.turn()
          ? getAllowedMoves(game, `${'abcdefgh'[column]}${8 - row}`, rules)
          : [],
      ),
    );

    expect(legalMoves.some((candidate) =>
      candidate.from === move.from && candidate.to === move.to,
    )).toBe(true);
    expect(game.fen()).toBe(fen);
  });

  it('iteratively deepens and provides useful search metrics', () => {
    const game = new Chess();
    game.move('e4');
    const metrics = {};

    chooseAiMove(game.fen(), rules, [], new Chess().fen(), 2, metrics);

    expect(metrics.iterations.map((iteration) => iteration.depth)).toEqual([1, 2]);
    expect(metrics.nodes).toBeGreaterThan(0);
    expect(metrics.generatedMoves).toBeGreaterThan(0);
  });

  it('finds an immediate checkmate', () => {
    const fen = '7k/8/5KQ1/8/8/8/8/8 w - - 0 1';
    const game = new Chess(fen);
    const move = chooseAiMove(
      fen,
      { ...rules, blink: false },
      [],
      new Chess().fen(),
      1,
    );

    const chessMove = { from: move.from, to: move.to };
    if (move.promotion) chessMove.promotion = move.promotion;
    game.move(chessMove);
    expect(game.isCheckmate()).toBe(true);
  });

  it('includes legal Blink options in the search move set', () => {
    const game = new Chess('8/8/8/8/8/5k2/8/R3K3 b - - 0 1');
    game.put({ type: 'n', color: 'b' }, 'e8');
    const blinkMove = getAiMoves(game, rules, Infinity)
      .find((move) => move.type === 'blink');

    expect(blinkMove).toBeDefined();
    expect(getBlinkMoves(game, blinkMove.from, rules).some((candidate) =>
      candidate.to === blinkMove.to,
    )).toBe(true);
  });
});
