import { initRenderer } from './renderer.ts';

const wrapper = document.getElementById('court-wrapper');
if (wrapper) {
  initRenderer('pong-canvas', wrapper);
} else {
  initRenderer('pong-canvas');
}
