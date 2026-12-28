import { createInitialState, type GameState, type Ball } from './game.ts';
import { computeBounceAngle } from './physics.ts';
import { moveComputerBumper } from './computer.ts';
import { OBSTACLE_POSITIONS, type ObstacleRect } from './obstacles.ts';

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

  const keyStep = 20;

  // J-8: Speed ramp constants.
  // Starting speed: canvas.height / (3 * 60) px/frame  (~3.33 for 600px)
  // At t=0 the ramp multiplier is 1.0; at t=120000ms it is 2.0.
  const RAMP_DURATION_MS = 120_000;
  // The game starting speed (also used for respawn when no lostSpeed is recorded)
  // J-8#2: ball must take ~3s to cross canvas height => canvasH / (3*60) px/frame
  const RAMP_START_SPEED = canvas.height / (3 * 60); // ~3.33 for 600px
  // Computer bumper starting speed (also ramped).
  const COMPUTER_START_SPEED = RAMP_START_SPEED * 1.5;

  // Compute the ramp multiplier at a given elapsed ms.
  function rampFactor(elapsedMs: number): number {
    const t = Math.max(0, Math.min(RAMP_DURATION_MS, elapsedMs));
    return 1.0 + t / RAMP_DURATION_MS;
  }

  // Game over flag – set to true when lives reach 0
  let gameOver = false;

  // Score and timer (tick counter)
  let score = 0;
  let timer = 0;

  // J-10: elapsed ms override for testing (also used by J-8 speed ramp)
  let elapsedMsOverride: number | null = null;
  // J-10: game start time (real time)
  let gameStartTime: number = performance.now();
  // J-10: frozen score for end screen
  let frozenScore: number | null = null;

  // J-8: Track the ramp factor at the last tick, so we can compute the ratio
  // of new/old ramp factor and multiply velocities proportionally.
  // We store the previous elapsed ms so rampFactor(prevElapsed) is available.
  let prevElapsedMs = 0;

  // J-12: active obstacles (shown after threshold crossings)
  // Pre-assigned positions from obstacles.ts
  const obstaclePositions: ObstacleRect[] = OBSTACLE_POSITIONS.map(o => ({ ...o }));
  // How many are currently visible (0, 1, 2, or 3)
  let activeObstacleCount = 0;

  // J-10: hook to override elapsed ms for scoring AND speed ramp
  (window as unknown as Record<string, unknown>)['__test_setElapsedMs'] = (ms: number) => {
    elapsedMsOverride = ms;
    // Reset prevElapsedMs so the next tick's delta is computed from this new baseline.
    // This prevents a huge ramp-jump when the test jumps elapsed time forward.
    prevElapsedMs = ms;
  };

  // J-10: compute current score (floor of elapsed seconds)
  function computeScoreFromTime(elapsedMs: number): number {
    return Math.floor(elapsedMs / 1000);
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
      // Activate it at bottom so it triggers drain logic
      state.ball.x = state.canvasWidth / 2;
      state.ball.y = state.canvasHeight + state.ball.radius + 1;
      state.ball.vx = 0;
      state.ball.vy = 1;
      state.ball.active = true;
    } else {
      // Teleport past bottom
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
    // Always expose all 3 pre-assigned positions (even before they appear)
    for (let i = 0; i < 3; i++) {
      const o = obstaclePositions[i];
      canvas.setAttribute(`data-obstacle-${i}-x`, String(o.x));
      canvas.setAttribute(`data-obstacle-${i}-y`, String(o.y));
      canvas.setAttribute(`data-obstacle-${i}-w`, String(o.w));
      canvas.setAttribute(`data-obstacle-${i}-h`, String(o.h));
    }
  }

  function updateBallAttrs(currentElapsedMs: number): void {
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

    // Second ball attributes
    const b2: Ball = state.ball2;
    const speed2 = b2.active ? Math.sqrt(b2.vx * b2.vx + b2.vy * b2.vy) : 0;
    canvas.setAttribute('data-ball2-x', String(b2.x));
    canvas.setAttribute('data-ball2-y', String(b2.active ? b2.y : 9999));
    canvas.setAttribute('data-ball2-vx', String(b2.vx));
    canvas.setAttribute('data-ball2-vy', String(b2.vy));
    canvas.setAttribute('data-ball2-active', String(b2.active));
    canvas.setAttribute('data-ball2-speed', String(speed2));

    // J-9 extra attributes
    canvas.setAttribute('data-game-over', String(gameOver));
    canvas.setAttribute('data-score', String(score));
    canvas.setAttribute('data-timer', String(timer));

    // J-8: expose computer speed (ramp-based speed cap)
    const compSpeed = COMPUTER_START_SPEED * rampFactor(currentElapsedMs);
    canvas.setAttribute('data-computer-speed', String(compSpeed));

    // J-8: expose elapsed ms used by speed ramp
    canvas.setAttribute('data-game-elapsed-ms', String(currentElapsedMs));

    // J-12 obstacle attributes
    updateObstacleAttrs();
  }

  function drawEndScreen(): void {
    if (!ctx) return;
    // Draw semi-transparent overlay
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

  function draw(currentElapsedMs: number): void {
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

    // Draw ball
    if (state.ball.active) {
      ctx.fillStyle = '#ff0';
      ctx.beginPath();
      ctx.arc(state.ball.x, state.ball.y, state.ball.radius, 0, Math.PI * 2);
      ctx.fill();
    }

    // Draw second ball
    if (state.ball2.active) {
      ctx.fillStyle = '#f80';
      ctx.beginPath();
      ctx.arc(state.ball2.x, state.ball2.y, state.ball2.radius, 0, Math.PI * 2);
      ctx.fill();
    }

    // Draw active obstacles (J-12)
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

    // Expose bumper positions via data attributes for tests
    canvas.setAttribute('data-player-bumper-x', String(state.playerBumper.x));
    canvas.setAttribute('data-player-bumper-y', String(state.playerBumper.y));
    canvas.setAttribute('data-player-bumper-w', String(state.playerBumper.width));
    canvas.setAttribute('data-player-bumper-h', String(state.playerBumper.height));
    canvas.setAttribute('data-computer-bumper-x', String(state.computerBumper.x));
    canvas.setAttribute('data-computer-bumper-y', String(state.computerBumper.y));
    canvas.setAttribute('data-computer-bumper-h', String(state.computerBumper.height));
    canvas.setAttribute('data-computer-bumper-w', String(state.computerBumper.width));

    // Update ball data attributes
    updateBallAttrs(currentElapsedMs);
  }

  // Respawn timer state
  let respawnTimer: ReturnType<typeof setTimeout> | null = null;
  let lostSpeed = 0;

  // J-8: The ramp speed at the moment of respawn, used to seed the respawned
  // ball at the correct speed for the current time.
  // We set this when the ball drains and use it at respawn.
  let rampSpeedAtDrain = 0;

  function spawnBall(speed: number): void {
    state.ball.x = state.canvasWidth / 2;
    state.ball.y = state.ball.radius + 30;
    state.ball.vx = 0;
    state.ball.vy = speed;
    state.ball.active = true;
  }

  /**
   * Handle collision between a ball and the player bumper.
   */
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

  /**
   * Check if a ball is colliding with the player bumper.
   */
  function checkPlayerBumperCollision(b: Ball): boolean {
    const bp = state.playerBumper;
    const closestX = Math.max(bp.x, Math.min(bp.x + bp.width, b.x));
    const closestY = Math.max(bp.y, Math.min(bp.y + bp.height, b.y));
    const dx = b.x - closestX;
    const dy = b.y - closestY;
    return dx * dx + dy * dy <= b.radius * b.radius;
  }

  /**
   * Handle collision between a ball and the computer bumper.
   */
  function handleComputerBumperCollision(b: Ball): void {
    const cp = state.computerBumper;
    const speed = Math.sqrt(b.vx * b.vx + b.vy * b.vy);

    const hitX = Math.max(cp.x, Math.min(cp.x + cp.width, b.x));
    const bumperCentreX = cp.x + cp.width / 2;
    const halfWidth = cp.width / 2;
    const offsetFraction = (hitX - bumperCentreX) / halfWidth;

    const angleDeg = computeBounceAngle(offsetFraction);
    const angleRad = (angleDeg * Math.PI) / 180;

    // After bounce off computer bumper, ball travels downward (vy > 0)
    b.vx = speed * Math.sin(angleRad);
    b.vy = speed * Math.cos(angleRad);
    b.y = cp.y + cp.height + b.radius + 1;
  }

  /**
   * Check if a ball is colliding with the computer bumper.
   */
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

    // Bounce off left wall
    if (b.x - b.radius < 0) {
      b.x = b.radius;
      b.vx = -b.vx;
    }

    // Bounce off right wall
    if (b.x + b.radius > state.canvasWidth) {
      b.x = state.canvasWidth - b.radius;
      b.vx = -b.vx;
    }

    // Bounce off top wall
    if (b.y - b.radius < 0) {
      b.y = b.radius;
      b.vy = -b.vy;
    }

    // Check collision with computer bumper
    if (b.vy < 0 && checkComputerBumperCollision(b)) {
      handleComputerBumperCollision(b);
    }

    // Check collision with player bumper
    if (b.vy > 0 && checkPlayerBumperCollision(b)) {
      handlePlayerBumperCollision(b);
    }
  }

  /**
   * Trigger end of game: freeze score, deactivate balls, stop game.
   */
  function triggerGameOver(currentElapsedMs: number): void {
    // Freeze score at this moment using time-based score
    frozenScore = computeScoreFromTime(currentElapsedMs);
    score = frozenScore;

    gameOver = true;

    // J-9#7: remove all balls from play
    state.ball.active = false;
    state.ball2.active = false;

    // Cancel any pending respawn
    if (respawnTimer !== null) {
      clearTimeout(respawnTimer);
      respawnTimer = null;
    }

    // Show end screen overlay
    showEndScreen();
  }

  // J-12: compute how many obstacles should be active based on elapsed ms
  function computeObstacleCount(elapsedMs: number): number {
    if (elapsedMs >= 90_000) return 3;
    if (elapsedMs >= 60_000) return 2;
    if (elapsedMs >= 30_000) return 1;
    return 0;
  }

  // J-8: apply ramp to a ball — multiply its velocity by the ratio of new/old
  // ramp factor. This scales the existing velocity proportionally rather than
  // forcing it to any specific absolute speed.
  // Key invariant: when __test_setElapsedMs is called, prevElapsedMs is updated
  // to match, so applyRampDelta is a no-op on that tick (ratio = 1).
  function applyRampDelta(b: Ball, oldElapsed: number, newElapsed: number): void {
    if (!b.active) return;
    const oldFactor = rampFactor(oldElapsed);
    const newFactor = rampFactor(newElapsed);
    if (oldFactor === 0) return;
    const ratio = newFactor / oldFactor;
    b.vx *= ratio;
    b.vy *= ratio;
  }

  function gameLoop(): void {
    // Compute current elapsed time (used for speed ramp AND score)
    const currentElapsed = elapsedMsOverride !== null
      ? elapsedMsOverride
      : (performance.now() - gameStartTime);

    if (gameOver) {
      // When game over, just keep drawing (balls stopped, timer stopped, obstacles stopped)
      draw(currentElapsed);
      requestAnimationFrame(gameLoop);
      return;
    }

    // Increment timer
    timer++;

    // J-10: score is based on elapsed time
    score = computeScoreFromTime(currentElapsed);

    // J-10: check for 2-minute survival win (120000 ms)
    if (currentElapsed >= 120_000) {
      triggerGameOver(currentElapsed);
      draw(currentElapsed);
      requestAnimationFrame(gameLoop);
      return;
    }

    // J-12: update obstacle count based on elapsed time
    activeObstacleCount = computeObstacleCount(currentElapsed);

    // J-8: apply the ramp delta to both active balls (proportional scale)
    // prevElapsedMs is set to currentElapsed by __test_setElapsedMs when it fires,
    // so after a jump the ratio is 1.0 (no sudden speed change).
    applyRampDelta(state.ball, prevElapsedMs, currentElapsed);
    applyRampDelta(state.ball2, prevElapsedMs, currentElapsed);
    prevElapsedMs = currentElapsed;

    // Move the computer bumper to track the active ball(s)
    moveComputerBumper(state);

    if (state.ball.active) {
      updateBall(state.ball);
    }

    // Track how many balls drain this tick
    let livesLostThisTick = 0;

    // Ball 1 exits bottom -> life lost
    if (state.ball.active && state.ball.y - state.ball.radius > state.canvasHeight) {
      lostSpeed = Math.sqrt(state.ball.vx * state.ball.vx + state.ball.vy * state.ball.vy);
      rampSpeedAtDrain = RAMP_START_SPEED * rampFactor(currentElapsed);
      state.ball.active = false;
      livesLostThisTick++;
    }

    // Update second ball
    if (state.ball2.active) {
      updateBall(state.ball2);
    }

    // Ball 2 exits bottom -> life lost (J-9)
    if (state.ball2.active && state.ball2.y - state.ball2.radius > state.canvasHeight) {
      state.ball2.active = false;
      livesLostThisTick++;
    }

    if (livesLostThisTick > 0) {
      // J-9#5: never go below 0
      const newLives = Math.max(0, state.lives - livesLostThisTick);
      state.lives = newLives;

      if (state.lives === 0) {
        // Freeze score and end game
        triggerGameOver(currentElapsed);
      } else {
        // Respawn primary ball if it was deactivated and we still have lives
        if (!state.ball.active) {
          // Capture ramp speed now for use at respawn
          const capturedRampSpeed = rampSpeedAtDrain > 0 ? rampSpeedAtDrain : RAMP_START_SPEED;
          const capturedLostSpeed = lostSpeed;
          respawnTimer = setTimeout(() => {
            respawnTimer = null;
            if (!gameOver) {
              // J-5#2: Respawn at the speed the ball had when it drained.
              // J-8#5: Since the ramp continues from the shared prevElapsedMs,
              // the ball will continue to accelerate from this point onwards.
              // We use lostSpeed (actual velocity magnitude at drain moment).
              // But if the ramp was overridden by __test_setElapsedMs the
              // lostSpeed reflects the teleported speed, not the ramp speed.
              // The ramp will continue to work via applyRampDelta each tick.
              const spawnSpeed = capturedLostSpeed > 0 ? capturedLostSpeed : capturedRampSpeed;
              spawnBall(spawnSpeed);
            }
          }, 1000);
        }
      }
    }

    draw(currentElapsed);
    requestAnimationFrame(gameLoop);
  }

  // Set pre-assigned obstacle attributes immediately at init (before game loop runs)
  updateObstacleAttrs();

  // Initial draw - pass 0 elapsed ms
  draw(0);
  requestAnimationFrame(gameLoop);

  // Keyboard input — blocked when game is over
  window.addEventListener('keydown', (e: KeyboardEvent) => {
    // J-9#8: no input after game over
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

  // Touch input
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
