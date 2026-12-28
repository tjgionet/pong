import { createInitialState, type GameState, type Ball } from './game.ts';
import { computeBounceAngle } from './physics.ts';
import { moveComputerBumper } from './computer.ts';
import { OBSTACLE_POSITIONS, type ObstacleRect } from './obstacles.ts';

// Speed ramp constants
// canvasHeight = 600, target ~3 s to cross at 60 fps => 600/(3*60) = 3.33 px/frame
const SPEED_RAMP_START = 10 / 3; // ≈3.33 px/frame
const SPEED_RAMP_DURATION_MS = 120_000; // 2 minutes
// At 2 minutes, speed = 2 * SPEED_RAMP_START
// speedFactor(t) = 1 + t/SPEED_RAMP_DURATION_MS  (linear from 1 to 2)

function speedFactor(elapsedMs: number): number {
  const t = Math.min(elapsedMs, SPEED_RAMP_DURATION_MS);
  return 1 + t / SPEED_RAMP_DURATION_MS;
}

function rampedSpeed(elapsedMs: number): number {
  return SPEED_RAMP_START * speedFactor(elapsedMs);
}

/**
 * Scale a ball's velocity vector so its magnitude equals newSpeed.
 */
function scaleBallToSpeed(b: Ball, newSpeed: number): void {
  const currentSpeed = Math.sqrt(b.vx * b.vx + b.vy * b.vy);
  if (currentSpeed < 0.0001) return; // avoid division by zero
  const factor = newSpeed / currentSpeed;
  b.vx *= factor;
  b.vy *= factor;
}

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

  // Set the initial ball speed to match the ramp start speed
  state.ball.vy = SPEED_RAMP_START;
  state.startingSpeed = SPEED_RAMP_START;

  const keyStep = 20;

  // Game over flag – set to true when lives reach 0
  let gameOver = false;

  // Score and timer (tick counter)
  let score = 0;
  let timer = 0;

  // J-8: elapsed ms override for testing (also used for speed ramp)
  let elapsedMsOverride: number | null = null;
  // Game start time (real time)
  let gameStartTime: number = performance.now();
  // Frozen score for end screen
  let frozenScore: number | null = null;

  // J-12: active obstacles (shown after threshold crossings)
  const obstaclePositions: ObstacleRect[] = OBSTACLE_POSITIONS.map(o => ({ ...o }));
  let activeObstacleCount = 0;

  // Computer bumper base speed (tracks ball's x per tick, speed-limited)
  // We expose the "speed cap per tick" as the ramp value
  let computerSpeedCap = SPEED_RAMP_START;

  // J-8/J-10: hook to override elapsed ms for scoring AND speed ramp
  (window as unknown as Record<string, unknown>)['__test_setElapsedMs'] = (ms: number) => {
    elapsedMsOverride = ms;
  };

  // J-10: compute current score (floor of elapsed seconds)
  function computeScoreFromTime(): number {
    if (elapsedMsOverride !== null) {
      return Math.floor(elapsedMsOverride / 1000);
    }
    return Math.floor((performance.now() - gameStartTime) / 1000);
  }

  function getElapsedMs(): number {
    if (elapsedMsOverride !== null) return elapsedMsOverride;
    return performance.now() - gameStartTime;
  }

  // Expose a teleport hook for tests
  (window as unknown as Record<string, unknown>)['__test_teleportBall'] = (
    x: number,
    y: number,
    vx: number,
    vy: number,
  ) => {
    state.ball.x = x;
    state.ball.y = y;
    state.ball.vx = vx;
    state.ball.vy = vy;
    state.ball.active = true;
  };

  // Expose a hook to activate a second ball for tests (J-7)
  (window as unknown as Record<string, unknown>)['__test_setSecondBall'] = (
    x: number,
    y: number,
    vx: number,
    vy: number,
  ) => {
    state.ball2.x = x;
    state.ball2.y = y;
    state.ball2.vx = vx;
    state.ball2.vy = vy;
    state.ball2.active = true;
  };

  // J-9: drain hooks — immediately trigger life loss for primary ball
  (window as unknown as Record<string, unknown>)['__test_drainBall'] = () => {
    if (gameOver) return;
    if (!state.ball.active) {
      state.ball.x = state.canvasWidth / 2;
      state.ball.y = state.canvasHeight + state.ball.radius + 1;
      state.ball.vx = 0;
      state.ball.vy = 1;
      state.ball.active = true;
    } else {
      state.ball.y = state.canvasHeight + state.ball.radius + 1;
    }
  };

  // J-9: drain ball2
  (window as unknown as Record<string, unknown>)['__test_drainBall2'] = () => {
    if (gameOver) return;
    if (!state.ball2.active) {
      state.ball2.x = state.canvasWidth / 2;
      state.ball2.y = state.canvasHeight + state.ball2.radius + 1;
      state.ball2.vx = 0;
      state.ball2.vy = 1;
      state.ball2.active = true;
    } else {
      state.ball2.y = state.canvasHeight + state.ball2.radius + 1;
    }
  };

  // J-12: update obstacle data attributes
  function updateObstacleAttrs(): void {
    const isActive = !gameOver && activeObstacleCount > 0;
    canvas.setAttribute('data-obstacles-active', String(isActive));
    canvas.setAttribute('data-obstacle-count', String(activeObstacleCount));
    for (let i = 0; i < 3; i++) {
      const o = obstaclePositions[i];
      canvas.setAttribute(`data-obstacle-${i}-x`, String(o.x));
      canvas.setAttribute(`data-obstacle-${i}-y`, String(o.y));
      canvas.setAttribute(`data-obstacle-${i}-w`, String(o.w));
      canvas.setAttribute(`data-obstacle-${i}-h`, String(o.h));
    }
  }

  function updateBallAttrs(): void {
    const b: Ball = state.ball;
    const speed = Math.sqrt(b.vx * b.vx + b.vy * b.vy);
    canvas.setAttribute('data-ball-x', String(b.x));
    canvas.setAttribute('data-ball-y', String(b.y));
    canvas.setAttribute('data-ball-vx', String(b.vx));
    canvas.setAttribute('data-ball-vy', String(b.vy));
    canvas.setAttribute('data-ball-speed', String(speed));
    canvas.setAttribute('data-ball-active', String(b.active));
    canvas.setAttribute('data-lives', String(state.lives));
    canvas.setAttribute('data-canvas-w', String(state.canvasWidth));
    canvas.setAttribute('data-canvas-h', String(state.canvasHeight));

    // J-8: expose ball2 speed (0 if not active)
    const b2: Ball = state.ball2;
    const speed2 = b2.active ? Math.sqrt(b2.vx * b2.vx + b2.vy * b2.vy) : 0;
    canvas.setAttribute('data-ball2-x', String(b2.x));
    canvas.setAttribute('data-ball2-y', String(b2.active ? b2.y : 9999));
    canvas.setAttribute('data-ball2-vx', String(b2.vx));
    canvas.setAttribute('data-ball2-vy', String(b2.vy));
    canvas.setAttribute('data-ball2-active', String(b2.active));
    canvas.setAttribute('data-ball2-speed', String(speed2));

    // J-8: expose computer speed cap
    canvas.setAttribute('data-computer-speed', String(computerSpeedCap));

    // J-8: expose elapsed ms used for speed ramp
    canvas.setAttribute('data-game-elapsed-ms', String(getElapsedMs()));

    // J-9 extra attributes
    canvas.setAttribute('data-game-over', String(gameOver));
    canvas.setAttribute('data-score', String(score));
    canvas.setAttribute('data-timer', String(timer));

    // J-12 obstacle attributes
    updateObstacleAttrs();
  }

  function drawEndScreen(): void {
    if (!ctx) return;
    ctx.fillStyle = 'rgba(0,0,0,0.75)';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.textAlign = 'center';
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 36px monospace';
    ctx.fillText('GAME OVER', canvas.width / 2, canvas.height / 2 - 60);

    ctx.font = 'bold 28px monospace';
    ctx.fillText('Score: ' + String(score), canvas.width / 2, canvas.height / 2);

    ctx.font = '20px monospace';
    ctx.fillText('Survived: ' + String(score) + 's', canvas.width / 2, canvas.height / 2 + 50);
  }

  // Create a DOM overlay div to show score as text
  const endScreenDiv = document.createElement('div');
  endScreenDiv.setAttribute('data-screen', 'end');
  endScreenDiv.style.cssText = [
    'display:none',
    'position:fixed',
    'top:0',
    'left:0',
    'width:100%',
    'height:100%',
    'background:rgba(0,0,0,0.8)',
    'color:#fff',
    'flex-direction:column',
    'justify-content:center',
    'align-items:center',
    'font-family:monospace',
    'z-index:10',
  ].join(';');
  endScreenDiv.style.display = 'none';
  document.body.appendChild(endScreenDiv);

  const endTitle = document.createElement('div');
  endTitle.style.cssText = 'font-size:36px;font-weight:bold;margin-bottom:20px';
  endTitle.textContent = 'GAME OVER';
  endScreenDiv.appendChild(endTitle);

  const endScoreEl = document.createElement('div');
  endScoreEl.setAttribute('data-score-display', 'true');
  endScoreEl.style.cssText = 'font-size:28px;font-weight:bold';
  endScreenDiv.appendChild(endScoreEl);

  function showEndScreen(): void {
    endScoreEl.textContent = 'Score: ' + String(score);
    endScreenDiv.style.display = 'flex';
  }

  function draw(): void {
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    ctx.fillStyle = '#fff';
    ctx.fillRect(
      state.computerBumper.x,
      state.computerBumper.y,
      state.computerBumper.width,
      state.computerBumper.height
    );

    ctx.fillStyle = '#fff';
    ctx.fillRect(
      state.playerBumper.x,
      state.playerBumper.y,
      state.playerBumper.width,
      state.playerBumper.height
    );

    if (state.ball.active) {
      ctx.fillStyle = '#ff0';
      ctx.beginPath();
      ctx.arc(state.ball.x, state.ball.y, state.ball.radius, 0, Math.PI * 2);
      ctx.fill();
    }

    if (state.ball2.active) {
      ctx.fillStyle = '#f80';
      ctx.beginPath();
      ctx.arc(state.ball2.x, state.ball2.y, state.ball2.radius, 0, Math.PI * 2);
      ctx.fill();
    }

    if (!gameOver) {
      ctx.fillStyle = '#0af';
      for (let i = 0; i < activeObstacleCount; i++) {
        const o = obstaclePositions[i];
        ctx.fillRect(o.x, o.y, o.w, o.h);
      }
    }

    if (gameOver) {
      drawEndScreen();
    }

    canvas.setAttribute('data-player-bumper-x', String(state.playerBumper.x));
    canvas.setAttribute('data-player-bumper-y', String(state.playerBumper.y));
    canvas.setAttribute('data-player-bumper-w', String(state.playerBumper.width));
    canvas.setAttribute('data-player-bumper-h', String(state.playerBumper.height));
    canvas.setAttribute('data-computer-bumper-x', String(state.computerBumper.x));
    canvas.setAttribute('data-computer-bumper-y', String(state.computerBumper.y));
    canvas.setAttribute('data-computer-bumper-h', String(state.computerBumper.height));
    canvas.setAttribute('data-computer-bumper-w', String(state.computerBumper.width));

    updateBallAttrs();
  }

  let respawnTimer: ReturnType<typeof setTimeout> | null = null;
  let lostSpeed = 0;

  function spawnBall(speed: number): void {
    state.ball.x = state.canvasWidth / 2;
    state.ball.y = state.ball.radius + 30;
    state.ball.vx = 0;
    state.ball.vy = speed;
    state.ball.active = true;
  }

  function handlePlayerBumperCollision(b: Ball): void {
    const bp = state.playerBumper;
    const speed = Math.sqrt(b.vx * b.vx + b.vy * b.vy);

    const hitX = Math.max(bp.x, Math.min(bp.x + bp.width, b.x));
    const bumperCentreX = bp.x + bp.width / 2;
    const halfWidth = bp.width / 2;
    const offsetFraction = (hitX - bumperCentreX) / halfWidth;

    const angleDeg = computeBounceAngle(offsetFraction);
    const angleRad = (angleDeg * Math.PI) / 180;

    b.vx = speed * Math.sin(angleRad);
    b.vy = -speed * Math.cos(angleRad);
    b.y = bp.y - b.radius - 1;
  }

  function checkPlayerBumperCollision(b: Ball): boolean {
    const bp = state.playerBumper;
    const closestX = Math.max(bp.x, Math.min(bp.x + bp.width, b.x));
    const closestY = Math.max(bp.y, Math.min(bp.y + bp.height, b.y));
    const dx = b.x - closestX;
    const dy = b.y - closestY;
    return dx * dx + dy * dy <= b.radius * b.radius;
  }

  function handleComputerBumperCollision(b: Ball): void {
    const cp = state.computerBumper;
    const speed = Math.sqrt(b.vx * b.vx + b.vy * b.vy);

    const hitX = Math.max(cp.x, Math.min(cp.x + cp.width, b.x));
    const bumperCentreX = cp.x + cp.width / 2;
    const halfWidth = cp.width / 2;
    const offsetFraction = (hitX - bumperCentreX) / halfWidth;

    const angleDeg = computeBounceAngle(offsetFraction);
    const angleRad = (angleDeg * Math.PI) / 180;

    b.vx = speed * Math.sin(angleRad);
    b.vy = speed * Math.cos(angleRad);
    b.y = cp.y + cp.height + b.radius + 1;
  }

  function checkComputerBumperCollision(b: Ball): boolean {
    const cp = state.computerBumper;
    const closestX = Math.max(cp.x, Math.min(cp.x + cp.width, b.x));
    const closestY = Math.max(cp.y, Math.min(cp.y + cp.height, b.y));
    const dx = b.x - closestX;
    const dy = b.y - closestY;
    return dx * dx + dy * dy <= b.radius * b.radius;
  }

  function updateBall(b: Ball): void {
    if (!b.active) return;

    b.x += b.vx;
    b.y += b.vy;

    if (b.x - b.radius < 0) {
      b.x = b.radius;
      b.vx = -b.vx;
    }

    if (b.x + b.radius > state.canvasWidth) {
      b.x = state.canvasWidth - b.radius;
      b.vx = -b.vx;
    }

    if (b.y - b.radius < 0) {
      b.y = b.radius;
      b.vy = -b.vy;
    }

    if (b.vy < 0 && checkComputerBumperCollision(b)) {
      handleComputerBumperCollision(b);
    }

    if (b.vy > 0 && checkPlayerBumperCollision(b)) {
      handlePlayerBumperCollision(b);
    }
  }

  function triggerGameOver(): void {
    frozenScore = computeScoreFromTime();
    score = frozenScore;

    gameOver = true;

    state.ball.active = false;
    state.ball2.active = false;

    if (respawnTimer !== null) {
      clearTimeout(respawnTimer);
      respawnTimer = null;
    }

    showEndScreen();
  }

  // J-12: compute how many obstacles should be active based on elapsed ms
  function computeObstacleCount(elapsedMs: number): number {
    if (elapsedMs >= 90_000) return 3;
    if (elapsedMs >= 60_000) return 2;
    if (elapsedMs >= 30_000) return 1;
    return 0;
  }

  function gameLoop(): void {
    if (gameOver) {
      draw();
      requestAnimationFrame(gameLoop);
      return;
    }

    timer++;

    score = computeScoreFromTime();

    const currentElapsed = getElapsedMs();

    if (currentElapsed >= 120_000) {
      triggerGameOver();
      draw();
      requestAnimationFrame(gameLoop);
      return;
    }

    // J-8: update speed ramp
    const targetSpeed = rampedSpeed(currentElapsed);
    computerSpeedCap = targetSpeed;

    // J-8: scale active balls to the ramped speed (preserving direction)
    if (state.ball.active) {
      scaleBallToSpeed(state.ball, targetSpeed);
    }
    if (state.ball2.active) {
      scaleBallToSpeed(state.ball2, targetSpeed);
    }

    // J-12: update obstacle count based on elapsed time
    activeObstacleCount = computeObstacleCount(currentElapsed);

    // Move the computer bumper to track the active ball(s)
    moveComputerBumper(state);

    if (state.ball.active) {
      updateBall(state.ball);
    }

    let livesLostThisTick = 0;

    if (state.ball.active && state.ball.y - state.ball.radius > state.canvasHeight) {
      lostSpeed = Math.sqrt(state.ball.vx * state.ball.vx + state.ball.vy * state.ball.vy);
      state.ball.active = false;
      livesLostThisTick++;
    }

    if (state.ball2.active) {
      updateBall(state.ball2);
    }

    if (state.ball2.active && state.ball2.y - state.ball2.radius > state.canvasHeight) {
      state.ball2.active = false;
      livesLostThisTick++;
    }

    if (livesLostThisTick > 0) {
      const newLives = Math.max(0, state.lives - livesLostThisTick);
      state.lives = newLives;

      if (state.lives === 0) {
        triggerGameOver();
      } else {
        if (!state.ball.active) {
          respawnTimer = setTimeout(() => {
            respawnTimer = null;
            if (!gameOver) {
              spawnBall(lostSpeed > 0 ? lostSpeed : rampedSpeed(getElapsedMs()));
            }
          }, 1000);
        }
      }
    }

    draw();
    requestAnimationFrame(gameLoop);
  }

  updateObstacleAttrs();

  draw();
  requestAnimationFrame(gameLoop);

  window.addEventListener('keydown', (e: KeyboardEvent) => {
    if (gameOver) return;

    if (e.code === 'ArrowLeft' || e.code === 'KeyA') {
      state.playerBumper.x = Math.max(0, state.playerBumper.x - keyStep);
    } else if (e.code === 'ArrowRight' || e.code === 'KeyD') {
      state.playerBumper.x = Math.min(
        state.canvasWidth - state.playerBumper.width,
        state.playerBumper.x + keyStep
      );
    }
  });

  let touchStartX: number | null = null;

  canvas.addEventListener('touchstart', (e: TouchEvent) => {
    e.preventDefault();
    if (gameOver) return;
    if (e.changedTouches.length > 0) {
      touchStartX = e.changedTouches[0].clientX;
    }
  }, { passive: false });

  canvas.addEventListener('touchmove', (e: TouchEvent) => {
    e.preventDefault();
    if (gameOver) return;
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
  }, { passive: false });

  canvas.addEventListener('touchend', (_e: TouchEvent) => {
    touchStartX = null;
  });

  void respawnTimer;
  void frozenScore;
  void gameStartTime;
}
