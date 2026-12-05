// The computer player's thinking, off the screen's thread (see game-ai.js).
import { bestMove } from './game-ai.js';

self.onmessage = e => {
  const { id, g, st, p, level } = e.data || {};
  let mv = null;
  try { mv = bestMove(g, st, p, level); } catch (err) { mv = null; }
  self.postMessage({ id, mv });
};
