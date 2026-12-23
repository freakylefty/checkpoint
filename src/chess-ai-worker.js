import { chooseAiMove } from './chess-ai.js';

self.addEventListener('message', ({ data }) => {
  try {
    const move = chooseAiMove(
      data.fen,
      data.rules,
      data.moveRecords,
      data.startingFen,
      data.depth,
    );
    self.postMessage({ id: data.id, move });
  } catch (error) {
    self.postMessage({
      error: error instanceof Error ? error.message : String(error),
      id: data.id,
    });
  }
});
