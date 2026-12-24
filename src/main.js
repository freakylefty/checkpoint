import { Chess } from "chess.js";
import {
  buildBlinkFens,
  getAllowedMoves,
  getGameState,
} from "./chess-rules.js";
import "./style.css";

const PIECES = {
  w: { k: "♔", q: "♕", r: "♖", b: "♗", n: "♘", p: "♙" },
  b: { k: "♚", q: "♛", r: "♜", b: "♝", n: "♞", p: "♟" },
};
const PIECE_NAMES = {
  k: "king",
  q: "queen",
  r: "rook",
  b: "bishop",
  n: "knight",
  p: "pawn",
};
const FILES = "abcdefgh";
const STORAGE_KEY = "checkpoint.app-state.v1";
const THEMES = new Set(["classic", "terminal", "neon"]);
const GAME_MODES = new Set(["pvp", "ai"]);
const AI_LEVELS = {
  easy: { name: "Greg", label: "Easy", depth: 2 },
  medium: { name: "Gregor", label: "Medium", depth: 3 },
  hard: { name: "Gregory", label: "Hard", depth: 4 },
};
const AI_DIFFICULTIES = new Set(Object.keys(AI_LEVELS));

const game = new Chess();
let aiWorker;
const startingFen = game.fen();
const moveRecords = [];
const boardElement = document.querySelector("#board");
const promotionDialog = document.querySelector("#promotion-dialog");
const promotionChoices = document.querySelector("#promotion-choices");
const modeDialog = document.querySelector("#mode-dialog");
const modeForm = document.querySelector("#mode-form");
const difficultyChoice = document.querySelector("#difficulty-choice");
const difficultySelect = document.querySelector("#ai-difficulty");
const cancelNewGameButton = document.querySelector("#cancel-new-game");
const themeButtons = [...document.querySelectorAll("[data-theme-choice]")];
const rulesSummary = document.querySelector("#rules-summary");
const themeSummary = document.querySelector("#theme-summary");
const rulesHelpButton = document.querySelector("#rules-help-button");
const rulesCollapsedIcon = document.querySelector("#rules-collapsed-icon");
const rulesOptions = document.querySelector("#rules-options");
const rulesHelp = document.querySelector("#rules-help");
const panelToggles = [...document.querySelectorAll("[data-panel-toggle]")];
const panelContents = {
  rules: document.querySelector("#rules-content"),
  themes: document.querySelector("#themes-content"),
};
const ruleOptions = {
  blink: document.querySelector("#blink-rule"),
  castling: document.querySelector("#castling-rule"),
  enPassant: document.querySelector("#en-passant-rule"),
};
const expandedPanels = { rules: false, themes: false };
let selectedSquare = null;
let legalMoves = [];
let lastMove = null;
let rulesHelpVisible = false;
let gameMode = "pvp";
let aiDifficulty = "medium";
let aiThinking = false;
let aiWorkerBusy = false;
let aiError = false;
let aiTimer = null;
let aiRequestId = 0;
let requireModeSelection = false;

function getRuleState() {
  return {
    blink: ruleOptions.blink.checked,
    castling: ruleOptions.castling.checked,
    enPassant: ruleOptions.enPassant.checked,
  };
}

function isValidFen(fen) {
  try {
    new Chess(fen);
    return true;
  } catch {
    return false;
  }
}

function isValidSavedState(state) {
  if (
    !state ||
    state.version !== 1 ||
    typeof state.fen !== "string" ||
    !THEMES.has(state.theme) ||
    !state.rules ||
    !["blink", "castling", "enPassant"].every(
      (key) => typeof state.rules[key] === "boolean",
    ) ||
    !state.panels ||
    !["rules", "themes"].every(
      (key) => typeof state.panels[key] === "boolean",
    ) ||
    typeof state.rulesHelpVisible !== "boolean" ||
    !Array.isArray(state.moveRecords) ||
    (state.gameMode !== undefined && !GAME_MODES.has(state.gameMode)) ||
    (state.aiDifficulty !== undefined &&
      !AI_DIFFICULTIES.has(state.aiDifficulty))
  ) {
    return false;
  }

  let previousFen = startingFen;
  for (const record of state.moveRecords) {
    if (
      !record ||
      typeof record.beforeFen !== "string" ||
      typeof record.afterFen !== "string" ||
      !/^[a-h][1-8]$/.test(record.from) ||
      !/^[a-h][1-8]$/.test(record.to) ||
      record.beforeFen !== previousFen ||
      !isValidFen(record.beforeFen) ||
      !isValidFen(record.afterFen)
    ) {
      return false;
    }
    previousFen = record.afterFen;
  }

  return state.fen === previousFen && isValidFen(state.fen);
}

function readSavedState() {
  let serialized;
  try {
    serialized = window.localStorage.getItem(STORAGE_KEY);
  } catch (error) {
    console.error(
      "Checkpoint could not read saved state from local storage.",
      error,
    );
    return null;
  }
  if (!serialized) return null;

  let state;
  try {
    state = JSON.parse(serialized);
  } catch (error) {
    console.error(
      "Checkpoint found unreadable saved state in local storage.",
      error,
    );
    return null;
  }
  if (!isValidSavedState(state)) {
    console.warn(
      "Checkpoint found invalid saved state and will start a new game.",
    );
    return null;
  }
  return state;
}

function getSavedState() {
  return {
    version: 1,
    fen: game.fen(),
    moveRecords: moveRecords.map((record) => ({ ...record })),
    theme: document.documentElement.dataset.theme,
    rules: getRuleState(),
    panels: { ...expandedPanels },
    rulesHelpVisible,
    gameMode,
    aiDifficulty,
  };
}

function saveState() {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(getSavedState()));
  } catch (error) {
    console.error("Checkpoint could not save state to local storage.", error);
  }
}

function updatePanelSummaries() {
  const activeRuleCount = Object.values(ruleOptions).filter(
    (input) => input.checked,
  ).length;
  const activeRuleLabel = activeRuleCount === 1 ? "rule" : "rules";
  rulesSummary.textContent = `${activeRuleCount} ${activeRuleLabel} active`;

  const selectedTheme = themeButtons.find(
    (button) =>
      button.dataset.themeChoice === document.documentElement.dataset.theme,
  );
  themeSummary.textContent = selectedTheme
    .querySelector("strong")
    .textContent.trim();
}

function setRulesHelpVisible(visible) {
  rulesHelpVisible = visible;
  rulesHelp.hidden = !visible;
  rulesOptions.hidden = visible;
  rulesHelpButton.setAttribute("aria-pressed", String(visible));
  rulesHelpButton.setAttribute(
    "aria-label",
    visible ? "Show rule toggles" : "Show Blink instructions",
  );
}

function restoreSavedState() {
  const state = readSavedState();
  if (!state) return false;

  game.load(state.fen);
  moveRecords.push(...state.moveRecords);
  const previousMove = moveRecords.at(-1);
  lastMove = previousMove
    ? { from: previousMove.from, to: previousMove.to }
    : null;
  document.documentElement.dataset.theme = state.theme;
  themeButtons.forEach((button) => {
    button.setAttribute(
      "aria-pressed",
      String(button.dataset.themeChoice === state.theme),
    );
  });
  Object.entries(ruleOptions).forEach(([key, input]) => {
    input.checked = state.rules[key];
  });
  Object.entries(expandedPanels).forEach(([key]) => {
    expandedPanels[key] = state.panels[key];
    panelContents[key].hidden = !state.panels[key];
    panelToggles
      .find((button) => button.dataset.panelToggle === key)
      .setAttribute("aria-expanded", String(state.panels[key]));
  });
  rulesCollapsedIcon.hidden = expandedPanels.rules;
  rulesHelpButton.hidden = !expandedPanels.rules;
  setRulesHelpVisible(state.rulesHelpVisible);
  gameMode = state.gameMode || "pvp";
  aiDifficulty = state.aiDifficulty || "medium";
  updatePlayerNames();
  return true;
}

function updatePlayerNames() {
  const whiteLabel = document.querySelector("#white-player-name");
  const blackLabel = document.querySelector("#black-player-name");
  const difficultyLabel = document.querySelector("#computer-difficulty");
  if (gameMode === "ai") {
    whiteLabel.textContent = "You";
    blackLabel.textContent = AI_LEVELS[aiDifficulty].name;
    difficultyLabel.textContent = AI_LEVELS[aiDifficulty].label;
  } else {
    whiteLabel.textContent = "White";
    blackLabel.textContent = "Black";
  }
  difficultyLabel.hidden = gameMode !== "ai";
}

function populateAiDifficultyOptions() {
  difficultySelect.replaceChildren(
    ...Object.entries(AI_LEVELS).map(([value, level]) => {
      const option = document.createElement("option");
      option.value = value;
      option.textContent = level.name;
      return option;
    }),
  );
}

function isAiTurn() {
  return gameMode === "ai" && game.turn() === "b";
}

function renderBoard() {
  boardElement.replaceChildren();
  const board = game.board();

  board.forEach((rank, row) => {
    rank.forEach((piece, column) => {
      const square = `${FILES[column]}${8 - row}`;
      const button = document.createElement("button");
      const isLight = (row + column) % 2 === 0;
      const move = legalMoves.find((candidate) => candidate.to === square);
      const isBlink = move?.type === "blink";
      const isCapture =
        move && !isBlink && (move.captured || move.flags.includes("e"));
      button.type = "button";
      button.className = `square ${isLight ? "light" : "dark"}`;
      button.disabled = aiThinking || isAiTurn();
      button.setAttribute("role", "gridcell");
      const squareLabel = piece
        ? `${PIECE_NAMES[piece.type]} ${piece.color === "w" ? "white" : "black"} on ${square}`
        : `Empty ${square}`;
      button.setAttribute(
        "aria-label",
        `${squareLabel}${isBlink ? ", Blink target" : ""}`,
      );

      if (square === selectedSquare) button.classList.add("selected");
      if (lastMove && (square === lastMove.from || square === lastMove.to)) {
        button.classList.add("last-move");
      }
      if (isBlink) {
        button.classList.add("blink-target");
      } else if (move) {
        button.classList.add(isCapture ? "capture-target" : "move-target");
      }

      if (piece) {
        const glyph = document.createElement("span");
        glyph.className = `piece ${piece.color === "w" ? "white-piece" : "black-piece"}`;
        glyph.textContent = PIECES[piece.color][piece.type];
        glyph.setAttribute("aria-hidden", "true");
        button.append(glyph);
      }

      button.addEventListener("click", () => handleSquareClick(square));
      boardElement.append(button);
    });
  });
}

function renderLabels() {
  document.querySelector("#rank-labels").innerHTML = Array.from(
    { length: 8 },
    (_, index) => `<span>${8 - index}</span>`,
  ).join("");
  document.querySelector("#file-labels").innerHTML = [...FILES]
    .map((file) => `<span>${file}</span>`)
    .join("");
}

function renderStatus() {
  const turn = game.turn();
  const colorName = turn === "w" ? "White" : "Black";
  const statusText = document.querySelector("#status-text");
  const checkLabel = document.querySelector("#check-label");
  const { checkmate, draw, inCheck, isGameOver, stalemate } = getGameState(
    game,
    getRuleState(),
    moveRecords,
    startingFen,
  );
  let message = aiError
    ? "Computer could not find a move — undo or start a new game"
    : aiThinking
      ? "Computer thinking…"
      : `${colorName} to move`;

  if (aiError || aiThinking) {
    checkLabel.hidden = true;
  } else if (checkmate) {
    message = `Checkmate — ${turn === "w" ? "Black" : "White"} wins`;
  } else if (stalemate) {
    message = "Draw — stalemate";
  } else if (draw) {
    message = "Draw — the game is drawn";
  }

  statusText.textContent = message;
  checkLabel.hidden = aiError || aiThinking || !inCheck || isGameOver;
  document
    .querySelector("#status-dot")
    .classList.toggle("finished", isGameOver);
  document
    .querySelector("#white-turn")
    .classList.toggle("active", turn === "w" && !isGameOver);
  const blackTurn = document.querySelector("#black-turn");
  blackTurn.classList.toggle("active", turn === "b" && !isGameOver);
  blackTurn.classList.toggle(
    "thinking",
    aiThinking && isAiTurn() && !isGameOver,
  );
  document.querySelector("#undo-button").disabled = moveRecords.length === 0;
}

function render() {
  renderBoard();
  renderStatus();
}

function playMove(from, to, promotion) {
  const beforeFen = game.fen();
  const chessMove = { from, to };
  if (promotion) chessMove.promotion = promotion;
  const move = game.move(chessMove);
  moveRecords.push({
    afterFen: game.fen(),
    beforeFen,
    from: move.from,
    to: move.to,
  });
  lastMove = { from: move.from, to: move.to };
  selectedSquare = null;
  legalMoves = [];
  render();
  saveState();
  scheduleAiMove();
}

function playBlink(from, to, promotion) {
  const fens = buildBlinkFens(game, from, to, promotion);
  if (!fens || new Chess(fens.validationFen).isCheck()) {
    throw new Error(`Blink from ${from} to ${to} is no longer legal.`);
  }

  const beforeFen = game.fen();
  game.load(fens.afterFen);
  moveRecords.push({
    afterFen: game.fen(),
    beforeFen,
    from,
    to,
  });
  lastMove = { from, to };
  selectedSquare = null;
  legalMoves = [];
  render();
  saveState();
  scheduleAiMove();
}

function askForPromotion(from, to, color) {
  promotionChoices.replaceChildren();
  const choices = ["q", "r", "b", "n"];
  for (const type of choices) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "promotion-choice";
    button.setAttribute("aria-label", `Promote to ${PIECE_NAMES[type]}`);
    button.innerHTML = `<span aria-hidden="true">${PIECES[color][type]}</span><small>${PIECE_NAMES[type]}</small>`;
    button.addEventListener("click", () => {
      promotionDialog.close();
      playMove(from, to, type);
    });
    promotionChoices.append(button);
  }
  promotionDialog.showModal();
}

function askForBlinkPromotion(from, to, color) {
  promotionChoices.replaceChildren();
  for (const type of ["q", "r", "b", "n"]) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "promotion-choice";
    button.setAttribute(
      "aria-label",
      `Blink and promote to ${PIECE_NAMES[type]}`,
    );
    button.innerHTML = `<span aria-hidden="true">${PIECES[color][type]}</span><small>${PIECE_NAMES[type]}</small>`;
    button.addEventListener("click", () => {
      promotionDialog.close();
      playBlink(from, to, type);
    });
    promotionChoices.append(button);
  }
  promotionDialog.showModal();
}

function handleSquareClick(square) {
  if (
    aiThinking ||
    isAiTurn() ||
    getGameState(game, getRuleState(), moveRecords, startingFen).isGameOver ||
    promotionDialog.open
  ) {
    return;
  }

  const piece = game.get(square);
  if (selectedSquare) {
    const chosenMove = legalMoves.find((move) => move.to === square);
    if (chosenMove) {
      if (chosenMove.type === "blink") {
        if (chosenMove.promotion) {
          askForBlinkPromotion(
            chosenMove.from,
            chosenMove.to,
            chosenMove.color,
          );
        } else {
          playBlink(chosenMove.from, chosenMove.to);
        }
      } else if (chosenMove.promotion) {
        askForPromotion(chosenMove.from, chosenMove.to, chosenMove.color);
      } else {
        playMove(chosenMove.from, chosenMove.to);
      }
      return;
    }
  }

  if (piece && piece.color === game.turn()) {
    selectedSquare = square;
    legalMoves = getAllowedMoves(game, square, getRuleState());
  } else {
    selectedSquare = null;
    legalMoves = [];
  }
  renderBoard();
}

function cancelAiMove() {
  if (aiTimer !== null) {
    window.clearTimeout(aiTimer);
    aiTimer = null;
  }
  if (aiWorkerBusy) {
    aiWorker.terminate();
    aiWorker = createAiWorker();
    aiWorkerBusy = false;
  }
  aiRequestId += 1;
  aiThinking = false;
  aiError = false;
}

function scheduleAiMove() {
  if (
    !isAiTurn() ||
    getGameState(game, getRuleState(), moveRecords, startingFen).isGameOver
  ) {
    return;
  }
  cancelAiMove();
  aiThinking = true;
  render();
  const requestId = ++aiRequestId;
  aiTimer = window.setTimeout(() => {
    aiTimer = null;
    if (requestId !== aiRequestId) return;
    aiWorkerBusy = true;
    aiWorker.postMessage({
      depth: AI_LEVELS[aiDifficulty].depth,
      fen: game.fen(),
      id: requestId,
      moveRecords: moveRecords.map((record) => ({ ...record })),
      rules: getRuleState(),
      startingFen,
    });
  }, 50);
}

function createAiWorker() {
  const worker = new Worker(new URL("./chess-ai-worker.js", import.meta.url), {
    type: "module",
  });
  worker.addEventListener("message", handleAiMessage);
  worker.addEventListener("error", handleAiWorkerError);
  return worker;
}

function handleAiMessage({ data }) {
  aiWorkerBusy = false;
  if (data.id !== aiRequestId || !aiThinking) return;
  aiThinking = false;
  if (data.error || !data.move) {
    aiError = true;
    console.error(
      "Checkpoint could not make the computer move.",
      data.error || "No legal move is available.",
    );
    render();
    return;
  }
  try {
    if (data.move.type === "blink") {
      playBlink(
        data.move.from,
        data.move.to,
        typeof data.move.promotion === "string"
          ? data.move.promotion
          : undefined,
      );
    } else {
      playMove(data.move.from, data.move.to, data.move.promotion);
    }
  } catch (error) {
    aiError = true;
    console.error("Checkpoint could not apply the computer move.", error);
    render();
  }
}

function handleAiWorkerError(event) {
  if (!aiThinking) return;
  aiWorkerBusy = false;
  aiWorker.terminate();
  aiWorker = createAiWorker();
  aiThinking = false;
  aiError = true;
  console.error("Checkpoint computer worker failed.", event.message);
  render();
}

function openNewGameDialog(initial = false) {
  cancelAiMove();
  render();
  populateAiDifficultyOptions();
  modeForm.querySelector(
    `input[name="game-mode"][value="${gameMode}"]`,
  ).checked = true;
  difficultySelect.value = aiDifficulty;
  difficultyChoice.hidden = gameMode !== "ai";
  cancelNewGameButton.hidden = initial;
  requireModeSelection = initial;
  modeDialog.showModal();
}

document.querySelectorAll('input[name="game-mode"]').forEach((input) => {
  input.addEventListener("change", () => {
    difficultyChoice.hidden = input.value !== "ai";
  });
});

document.querySelector("#reset-button").addEventListener("click", () => {
  openNewGameDialog();
});

modeForm.addEventListener("submit", (event) => {
  event.preventDefault();
  gameMode = modeForm.querySelector('input[name="game-mode"]:checked').value;
  aiDifficulty = difficultySelect.value;
  requireModeSelection = false;
  cancelAiMove();
  game.reset();
  moveRecords.length = 0;
  lastMove = null;
  selectedSquare = null;
  legalMoves = [];
  updatePlayerNames();
  modeDialog.close();
  render();
  saveState();
});

cancelNewGameButton.addEventListener("click", () => {
  modeDialog.close();
  scheduleAiMove();
});

modeDialog.addEventListener("cancel", (event) => {
  if (requireModeSelection) {
    event.preventDefault();
  } else {
    scheduleAiMove();
  }
});

document.querySelector("#undo-button").addEventListener("click", () => {
  cancelAiMove();
  let undoCount =
    gameMode === "ai" && game.turn() === "w" && moveRecords.length > 1 ? 2 : 1;
  while (undoCount > 0) {
    const undoneMove = moveRecords.pop();
    if (!undoneMove) break;
    game.load(undoneMove.beforeFen);
    undoCount -= 1;
  }
  const previousMove = moveRecords.at(-1);
  lastMove = previousMove
    ? { from: previousMove.from, to: previousMove.to }
    : null;
  selectedSquare = null;
  legalMoves = [];
  render();
  saveState();
});

Object.values(ruleOptions).forEach((input) => {
  input.addEventListener("change", () => {
    cancelAiMove();
    if (selectedSquare) {
      legalMoves = getAllowedMoves(game, selectedSquare, getRuleState());
    }
    renderBoard();
    renderStatus();
    updatePanelSummaries();
    saveState();
    scheduleAiMove();
  });
});

themeButtons.forEach((button) => {
  button.addEventListener("click", () => {
    const theme = button.dataset.themeChoice;
    document.documentElement.dataset.theme = theme;
    themeButtons.forEach((themeButton) => {
      themeButton.setAttribute("aria-pressed", String(themeButton === button));
    });
    updatePanelSummaries();
    saveState();
  });
});

panelToggles.forEach((button) => {
  button.addEventListener("click", () => {
    const panel = button.dataset.panelToggle;
    expandedPanels[panel] = !expandedPanels[panel];
    panelContents[panel].hidden = !expandedPanels[panel];
    button.setAttribute("aria-expanded", String(expandedPanels[panel]));
    if (panel === "rules") {
      rulesCollapsedIcon.hidden = expandedPanels.rules;
      rulesHelpButton.hidden = !expandedPanels.rules;
    }
    saveState();
  });
});

rulesHelpButton.addEventListener("click", () => {
  setRulesHelpVisible(!rulesHelpVisible);
  saveState();
});

promotionDialog.addEventListener("click", (event) => {
  if (event.target === promotionDialog) promotionDialog.close();
});

aiWorker = createAiWorker();
const hasSavedGame = restoreSavedState();
updatePanelSummaries();
renderLabels();
render();
if (hasSavedGame) {
  saveState();
  scheduleAiMove();
} else {
  openNewGameDialog(true);
}
