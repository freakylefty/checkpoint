import { Chess } from 'chess.js';

const FILES = 'abcdefgh';

export function isMoveAllowed(move, rules) {
  if (
    !rules.castling
    && (move.flags.includes('k') || move.flags.includes('q'))
  ) {
    return false;
  }
  if (!rules.enPassant && move.flags.includes('e')) {
    return false;
  }
  return true;
}

export function buildBlinkFens(game, from, to, promotion) {
  const fen = game.fen().split(' ');
  const movingKing = game.get(from);
  const swappedPiece = game.get(to);
  if (!movingKing || movingKing.type !== 'k' || !swappedPiece) return null;

  const board = game.board().map((rank) =>
    rank.map((piece) => piece && { ...piece }),
  );
  const fromRow = 8 - Number(from[1]);
  const fromColumn = FILES.indexOf(from[0]);
  const toRow = 8 - Number(to[1]);
  const toColumn = FILES.indexOf(to[0]);
  const pieceAtKingSquare = { ...swappedPiece };
  const isBackRank = from[1] === '1' || from[1] === '8';
  const promotionRank = swappedPiece.color === 'w' ? '8' : '1';
  const isPromotionSquare = from[1] === promotionRank;

  if (swappedPiece.type === 'p' && isBackRank) {
    if (!isPromotionSquare || !promotion) return null;
    pieceAtKingSquare.type = promotion;
  }

  board[fromRow][fromColumn] = pieceAtKingSquare;
  board[toRow][toColumn] = { ...movingKing };

  const boardFen = board.map((rank) => {
    let emptySquares = 0;
    let encodedRank = '';
    for (const piece of rank) {
      if (!piece) {
        emptySquares += 1;
      } else {
        if (emptySquares) encodedRank += emptySquares;
        emptySquares = 0;
        encodedRank += piece.color === 'w' ? piece.type.toUpperCase() : piece.type;
      }
    }
    if (emptySquares) encodedRank += emptySquares;
    return encodedRank;
  }).join('/');

  const turn = movingKing.color;
  let castlingRights = fen[2].replace(turn === 'w' ? /[KQ]/g : /[kq]/g, '');
  const rookRight = swappedPiece.color === 'w'
    ? { a1: 'Q', h1: 'K' }[to]
    : { a8: 'q', h8: 'k' }[to];
  if (swappedPiece.type === 'r' && rookRight) {
    castlingRights = castlingRights.replace(rookRight, '');
  }
  castlingRights ||= '-';

  const halfmoveClock = swappedPiece.type === 'p' ? 0 : Number(fen[4]) + 1;
  const fullmoveNumber = Number(fen[5]) + (turn === 'b' ? 1 : 0);
  const fields = [
    boardFen,
    turn,
    castlingRights,
    '-',
    String(halfmoveClock),
    String(fullmoveNumber),
  ];
  const validationFen = fields.join(' ');
  fields[1] = turn === 'w' ? 'b' : 'w';
  return { afterFen: fields.join(' '), validationFen };
}

export function getBlinkMoves(game, square, rules) {
  const king = game.get(square);
  if (
    !rules.blink
    || game.isCheck()
    || !king
    || king.type !== 'k'
    || king.color !== game.turn()
  ) {
    return [];
  }

  const blinkMoves = [];
  const kingRow = 8 - Number(square[1]);
  const kingColumn = FILES.indexOf(square[0]);
  game.board().forEach((rank, row) => {
    rank.forEach((piece, column) => {
      if (!piece || piece.color !== king.color || (row === kingRow && column === kingColumn)) {
        return;
      }
      const to = `${FILES[column]}${8 - row}`;
      const needsPromotion = piece.type === 'p'
        && square[1] === (piece.color === 'w' ? '8' : '1');
      const fens = buildBlinkFens(game, square, to, needsPromotion ? 'q' : undefined);
      if (fens && !new Chess(fens.validationFen).isCheck()) {
        blinkMoves.push({
          color: king.color,
          from: square,
          promotion: needsPromotion,
          to,
          type: 'blink',
        });
      }
    });
  });
  return blinkMoves;
}

export function getAllowedMoves(game, square, rules) {
  return [
    ...game.moves({ square, verbose: true }).filter((move) => isMoveAllowed(move, rules)),
    ...getBlinkMoves(game, square, rules),
  ];
}

function getPositionKey(fen) {
  const [board, turn, castlingRights, enPassantSquare] = fen.split(' ');
  const hasLegalEnPassant = enPassantSquare !== '-'
    && new Chess(fen).moves({ verbose: true }).some((move) => move.flags.includes('e'));
  return [
    board,
    turn,
    castlingRights,
    hasLegalEnPassant ? enPassantSquare : '-',
  ].join(' ');
}

function isThreefoldRepetition(game, moveRecords, startingFen) {
  const currentPosition = getPositionKey(game.fen());
  const positions = [startingFen, ...moveRecords.map((move) => move.afterFen)];
  return positions.filter((fen) => getPositionKey(fen) === currentPosition).length >= 3;
}

export function getGameState(game, rules, moveRecords, startingFen) {
  const turn = game.turn();
  const hasAllowedMoves = game.board().some((rank, row) =>
    rank.some((piece, column) =>
      piece
      && piece.color === turn
      && getAllowedMoves(game, `${FILES[column]}${8 - row}`, rules).length > 0,
    ),
  );
  const inCheck = game.isCheck();
  const checkmate = !hasAllowedMoves && inCheck;
  const stalemate = !hasAllowedMoves && !inCheck;
  const draw = stalemate
    || isThreefoldRepetition(game, moveRecords, startingFen)
    || game.isInsufficientMaterial()
    || game.isDrawByFiftyMoves();

  return { checkmate, draw, inCheck, isGameOver: checkmate || draw, stalemate };
}
