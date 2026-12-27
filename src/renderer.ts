import { createInitialState } from './game.ts';

export function initRenderer(canvasId: string): void {
  const canvas = document.createElement('canvas');
  canvas.id = canvasId;
  canvas.width = 400;
  canvas.height = 600;
  canvas.style.display = 'block';
  canvas.style.margin = '0 auto';
  canvas.style.background = '#000';
  document.body.appendChild(canvas);

  const state = createInitialState(canvas.width, canvas.height);
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  // Draw computer bumper (top)
  ctx.fillStyle = '#fff';
  ctx.fillRect(
    state.computerBumper.x,
    state.computerBumper.y,
    state.computerBumper.width,
    state.computerBumper.height
  );

  // Draw player bumper (bottom)
  ctx.fillStyle = '#fff';
  ctx.fillRect(
    state.playerBumper.x,
    state.playerBumper.y,
    state.playerBumper.width,
    state.playerBumper.height
  );

  // Expose positions via data attributes for the test harness
  canvas.setAttribute('data-player-bumper-y', String(state.playerBumper.y));
  canvas.setAttribute('data-player-bumper-h', String(state.playerBumper.height));
  canvas.setAttribute('data-computer-bumper-y', String(state.computerBumper.y));
  canvas.setAttribute('data-computer-bumper-h', String(state.computerBumper.height));
  canvas.setAttribute('data-canvas-h', String(state.canvasHeight));
}
