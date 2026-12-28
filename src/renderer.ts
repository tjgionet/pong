import { createInitialState, spawnBall, stepBall, type GameState } from './game.ts';

export function initRenderer(canvasId: string): void {
  const canvas = document.createElement('canvas');
  canvas.id = canvasId;
  canvas.width = 400;
  canvas.height = 600;
  canvas.style.display = 'block';
  canvas.style.margin = '0 auto';
  canvas.style.background = '#000';
  document.body.appendChild(canvas);

  const state: GameState = createInitialState(canvas.width, canvas.height);
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const keyboardStep = 20;

  // Expose canvas dimensions immediately
  canvas.setAttribute('data-canvas-w', String(canvas.width));
  canvas.setAttribute('data-canvas-h', String(canvas.height));

  function updateDataAttrs(): void {
    canvas.setAttribute('data-player-bumper-x', String(state.playerBumper.x));
    canvas.setAttribute('data-player-bumper-y', String(state.playerBumper.y));
    canvas.setAttribute('data-player-bumper-h', String(state.playerBumper.height));
    canvas.setAttribute('data-computer-bumper-y', String(state.computerBumper.y));
    canvas.setAttribute('data-computer-bumper-h', String(state.computerBumper.height));
    canvas.setAttribute('data-canvas-h', String(state.canvasHeight));
    canvas.setAttribute('data-canvas-w', String(state.canvasWidth));
    canvas.setAttribute('data-ball-x', String(state.ball.x));
    canvas.setAttribute('data-ball-y', String(state.ball.y));
    canvas.setAttribute('data-ball-vx', String(state.ball.vx));
    canvas.setAttribute('data-ball-vy', String(state.ball.vy));
    const speed = Math.sqrt(state.ball.vx * state.ball.vx + state.ball.vy * state.ball.vy);
    canvas.setAttribute('data-ball-speed', String(speed));
    canvas.setAttribute('data-ball-active', String(state.ballActive));
    canvas.setAttribute('data-lives', String(state.lives));
  }

  function draw(): void {
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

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

    // Draw ball (if active)
    if (state.ballActive) {
      ctx.fillStyle = '#ff0';
      ctx.beginPath();
      ctx.arc(state.ball.x, state.ball.y, state.ball.radius, 0, Math.PI * 2);
      ctx.fill();
    }

    updateDataAttrs();
  }

  // Respawn timer
  let respawnTimer: number | null = null;

  function gameLoop(): void {
    if (state.ballActive) {
      stepBall(state);
      // If ball was just deactivated by stepBall, schedule respawn (if lives remain)
      if (!state.ballActive && state.lives > 0) {
        // Update attrs immediately to show active=false
        updateDataAttrs();
        respawnTimer = window.setTimeout(() => {
          spawnBall(state);
          respawnTimer = null;
        }, 200);
      }
    }
    draw();
    requestAnimationFrame(gameLoop);
  }

  // Expose teleport hook for tests
  (window as unknown as Record<string, unknown>)['__test_teleportBall'] = (
    x: number, y: number, vx: number, vy: number
  ): void => {
    state.ball.x = x;
    state.ball.y = y;
    state.ball.vx = vx;
    state.ball.vy = vy;
    state.ballActive = true;
    // Also update lastSpeed so respawn inherits it
    state.lastSpeed = Math.sqrt(vx * vx + vy * vy);
    updateDataAttrs();
  };

  draw();
  requestAnimationFrame(gameLoop);

  // Keyboard input
  window.addEventListener('keydown', (e: KeyboardEvent) => {
    if (e.code === 'ArrowLeft' || e.code === 'KeyA') {
      state.playerBumper.x = Math.max(0, state.playerBumper.x - keyboardStep);
      draw();
    } else if (e.code === 'ArrowRight' || e.code === 'KeyD') {
      state.playerBumper.x = Math.min(
        state.canvasWidth - state.playerBumper.width,
        state.playerBumper.x + keyboardStep
      );
      draw();
    }
  });

  // Touch input
  let touchStartX: number | null = null;

  canvas.addEventListener('touchstart', (e: TouchEvent) => {
    e.preventDefault();
    if (e.changedTouches.length > 0) {
      touchStartX = e.changedTouches[0].clientX;
    }
  }, { passive: false });

  canvas.addEventListener('touchmove', (e: TouchEvent) => {
    e.preventDefault();
    if (touchStartX === null || e.changedTouches.length === 0) return;
    const currentX = e.changedTouches[0].clientX;
    const delta = currentX - touchStartX;
    touchStartX = currentX;
    state.playerBumper.x = Math.max(
      0,
      Math.min(
        state.canvasWidth - state.playerBumper.width,
        state.playerBumper.x + delta
      )
    );
    draw();
  }, { passive: false });

  canvas.addEventListener('touchend', (_e: TouchEvent) => {
    touchStartX = null;
  });
}
