import { describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import {
  buildBlinkFens,
  getAllowedMoves,
  getBlinkMoves,
  getGameState,
} from './chess-rules.js';

const enabledRules = {
  blink: true,
  castling: true,
  enPassant: true,
};

describe('Blink', () => {
  it('offers safe swaps and applies the swap with the correct turn and rights', () => {
    const game = new Chess();
    const moves = getBlinkMoves(game, 'e1', enabledRules);
    expect(moves.some((move) => move.to === 'b1')).toBe(true);

    const fens = buildBlinkFens(game, 'e1', 'b1');
    const afterBlink = new Chess(fens.afterFen);
    expect(afterBlink.get('b1')).toMatchObject({ color: 'w', type: 'k' });
    expect(afterBlink.get('e1')).toMatchObject({ color: 'w', type: 'n' });
    expect(afterBlink.turn()).toBe('b');
    expect(afterBlink.fen().split(' ')[2]).toBe('kq');
  });

  it('is unavailable when disabled, while in check, or if the destination is attacked', () => {
    const startingGame = new Chess();
    expect(getBlinkMoves(startingGame, 'e1', { ...enabledRules, blink: false })).toEqual([]);

    const checkedGame = new Chess('k7/8/8/8/8/8/4r3/1N2K3 w - - 0 1');
    expect(getBlinkMoves(checkedGame, 'e1', enabledRules)).toEqual([]);

    const attackedDestinationGame = new Chess('r3k3/8/8/8/8/8/8/N3K3 w - - 0 1');
    expect(
      getBlinkMoves(attackedDestinationGame, 'e1', enabledRules)
        .some((move) => move.to === 'a1'),
    ).toBe(false);
  });
});

describe('House-rule move filtering', () => {
  it('filters castling and en passant independently', () => {
    const castlingGame = new Chess('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1');
    const withCastling = getAllowedMoves(castlingGame, 'e1', enabledRules);
    const withoutCastling = getAllowedMoves(castlingGame, 'e1', {
      ...enabledRules,
      castling: false,
    });
    expect(withCastling.some((move) => move.flags.includes('k'))).toBe(true);
    expect(withCastling.some((move) => move.flags.includes('q'))).toBe(true);
    expect(withoutCastling.some((move) => move.flags.includes('k') || move.flags.includes('q'))).toBe(false);

    const enPassantGame = new Chess('4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1');
    const withEnPassant = getAllowedMoves(enPassantGame, 'e5', enabledRules);
    const withoutEnPassant = getAllowedMoves(enPassantGame, 'e5', {
      ...enabledRules,
      enPassant: false,
    });
    expect(withEnPassant.some((move) => move.flags.includes('e'))).toBe(true);
    expect(withoutEnPassant.some((move) => move.flags.includes('e'))).toBe(false);
  });
});

describe('Game status', () => {
  it('distinguishes checkmate from stalemate', () => {
    const checkmate = new Chess('7k/6Q1/6K1/8/8/8/8/8 b - - 0 1');
    const stalemate = new Chess('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1');

    expect(getGameState(checkmate, enabledRules, [], new Chess().fen())).toMatchObject({
      checkmate: true,
      draw: false,
      isGameOver: true,
      stalemate: false,
    });
    expect(getGameState(stalemate, enabledRules, [], new Chess().fen())).toMatchObject({
      checkmate: false,
      draw: true,
      isGameOver: true,
      stalemate: true,
    });
  });

  it('counts repeated positions when an en-passant square cannot be used', () => {
    const position = '4k2r/8/8/3p4/8/8/8/4K1R1 w - - 0 1';
    const samePositionWithEnPassantTarget = '4k2r/8/8/3p4/8/8/8/4K1R1 w - d6 0 1';
    const game = new Chess(samePositionWithEnPassantTarget);
    const moveRecords = [
      { afterFen: position },
      { afterFen: position },
    ];

    expect(
      getGameState(game, enabledRules, moveRecords, position).draw,
    ).toBe(true);
  });
});
