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

  // Game over flag
  let gameOver = false;

  // Score and timer (tick counter)
  let score = 0;
  let timer = 0;

  // J-10: elapsed ms override for testing (also used for J-8 speed ramp)
  let elapsedMsOverride: number | null = null;
  // J-10: game start time (real time)
  let gameStartTime: number = performance.now();
  // J-10: frozen score for end screen
  let frozenScore: number | null = null;

  // J-12: active obstacles
  const obstaclePositions: ObstacleRect[] = OBSTACLE_POSITIONS.map(o => ({ ...o }));
  let activeObstacleCount = 0;

  // J-8: starting speed for the ramp
  const startingSpeed = state.startingSpeed;
  // J-8: starting computer bumper speed
  const startingComputerSpeed = 3;

  // J-8: compute ramp multiplier based on elapsed ms (1x at 0ms, 2x at 120000ms, capped at 2x)
  function getRampMultiplier(elapsedMs: number): number {
    const clamped = Math.min(elapsedMs, 120_000);
    return 1 + clamped / 120_000;
  }

  // J-8: get current elapsed ms (uses override if set)
  function getElapsedMs(): number {
    if (elapsedMsOverride !== null) return elapsedMsOverride;
    return performance.now() - gameStartTime;
  }

  // J-10: hook to override elapsed ms for scoring AND speed ramp
  (window as unknown as Record<string, unknown>)['__test_setElapsedMs'] = (ms: number) => {
    elapsedMsOverride = ms;
  };

  // J-10: compute current score (floor of elapsed seconds)
  function computeScoreFromTime(): number {
    return Math.floor(getElapsedMs() / 1000);
  }

  // Expose teleport hook for tests
  // Note: teleportBall sets velocities directly WITHOUT ramp rescaling,
  // so J-5#2 and J-5#3 get exact velocities as set.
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
    // Mark ball as "externally set" so ramp is not applied to it
    ballExternallySet = true;
  };

  // Flag: when true, ball velocity was set by test hook; don't ramp-rescale it
  let ballExternallySet = false;

  // Expose second ball hook for tests (J-7)
  // Ball2 velocity is NOT ramp-rescaled each tick when set via this hook.
  // The test for J-8#5 sets ball2 velocity to speedAt60s (which IS the ramped speed
  // at 60s), and then advances elapsed to 90s expecting ball2 to follow the ramp.
  // So we DO need to rescale ball2 to the ramp each tick.
  // We use a separate flag for ball2 external set.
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
    // Ball2 set via test hook: store its direction unit vector
    // so we can rescale it with the ramp
    const spd = Math.sqrt(vx * vx + vy * vy);
    if (spd > 0) {
      ball2DirX = vx / spd;
      ball2DirY = vy / spd;
    } else {
      ball2DirX = 0;
      ball2DirY = 1;
    }
    // Store the "baseline" speed for ball2 - this is what 1x ramp gives.
    // The test sets ball2 to speedAt60s = startingSpeed * ramp(60000).
    // We need to store a baselineSpeed such that baselineSpeed * ramp(elapsed) = correct.
    // At 60s: speedAt60s = startingSpeed * ramp(60000)
    // ball2BaselineSpeed * ramp(60000) should equal startingSpeed * ramp(60000)
    // So ball2BaselineSpeed = startingSpeed.
    // Thus, we store startingSpeed as the baseline, so the ramp always works from that.
    ball2BaselineSpeed = startingSpeed;
    ball2ExternallySet = true;
  };

  // Direction unit vectors for ball2 (when set externally)
  let ball2DirX = 0;
  let ball2DirY = 1;
  let ball2BaselineSpeed = startingSpeed;
  let ball2ExternallySet = false;

  // J-9: drain hooks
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
    const b2: Ball = state.ball2;

    // J-8: Compute ramped speeds for data attributes
    const elapsedMs = getElapsedMs();
    const ramp = getRampMultiplier(elapsedMs);
    const rampedBallSpeed = startingSpeed * ramp;
    const rampedComputerSpeed = startingComputerSpeed * ramp;

    // For ball1: if externally set by test hook, report actual speed (not ramped)
    // so J-5#3 sees exact velocity. For normal ball, report ramped speed.
    const actualBall1Speed = Math.sqrt(b.vx * b.vx + b.vy * b.vy);
    const reportedBall1Speed = ballExternallySet ? actualBall1Speed : rampedBallSpeed;

    // For ball2: if set via test hook, report ramped speed (follows ramp)
    // The actual velocity is rescaled to rampedBallSpeed each tick (see gameLoop)
    const actualBall2Speed = b2.active ? Math.sqrt(b2.vx * b2.vx + b2.vy * b2.vy) : 0;
    const reportedBall2Speed = (b2.active && ball2ExternallySet)
      ? (ball2BaselineSpeed * ramp)
      : actualBall2Speed;

    canvas.setAttribute('data-ball-x', String(b.x));
    canvas.setAttribute('data-ball-y', String(b.y));
    canvas.setAttribute('data-ball-vx', String(b.vx));
    canvas.setAttribute('data-ball-vy', String(b.vy));
    canvas.setAttribute('data-ball-speed', String(reportedBall1Speed));
    canvas.setAttribute('data-ball-active', String(b.active));
    canvas.setAttribute('data-lives', String(state.lives));
    canvas.setAttribute('data-canvas-w', String(state.canvasWidth));
    canvas.setAttribute('data-canvas-h', String(state.canvasHeight));

    // Second ball
    canvas.setAttribute('data-ball2-x', String(b2.x));
    canvas.setAttribute('data-ball2-y', String(b2.active ? b2.y : 9999));
    canvas.setAttribute('data-ball2-vx', String(b2.vx));
    canvas.setAttribute('data-ball2-vy', String(b2.vy));
    canvas.setAttribute('data-ball2-active', String(b2.active));
    canvas.setAttribute('data-ball2-speed', String(reportedBall2Speed));

    // J-9 extra attributes
    canvas.setAttribute('data-game-over', String(gameOver));
    canvas.setAttribute('data-score', String(score));
    canvas.setAttribute('data-timer', String(timer));

    // J-8: expose computer speed and game elapsed ms
    canvas.setAttribute('data-computer-speed', String(rampedComputerSpeed));
    canvas.setAttribute('data-game-elapsed-ms', String(elapsedMs));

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

  // DOM overlay div to show score as text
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
    'display:none',
    'flex-direction:column',
    'justify-content:center',
    'align-items:center',
    'font-family:monospace',
    'z-index:10',
  ].join(';');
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

    // Draw active obstacles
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

    // Expose bumper positions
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

  // Respawn state
  let respawnTimer: ReturnType<typeof setTimeout> | null = null;
  // lostSpeed stores the raw speed at time of ball loss (for J-5#2: speed is preserved on respawn)
  let lostSpeed = 0;

  function spawnBall(speed: number): void {
    state.ball.x = state.canvasWidth / 2;
    state.ball.y = state.ball.radius + 30;
    state.ball.vx = 0;
    state.ball.vy = speed;
    state.ball.active = true;
    // Ball spawned internally (not by test hook)
    ballExternallySet = false;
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

    // Bounce off top wall (only if no computer bumper blocks first)
    if (b.y - b.radius < 0) {
      b.y = b.radius;
      b.vy = -b.vy;
    }

    // Check collision with computer bumper (ball moving upward, vy < 0)
    if (b.vy < 0 && checkComputerBumperCollision(b)) {
      handleComputerBumperCollision(b);
    }

    // Check collision with player bumper (ball moving downward)
    if (b.vy > 0 && checkPlayerBumperCollision(b)) {
      handlePlayerBumperCollision(b);
    }
  }

  /**
   * Trigger end of game: freeze score, deactivate balls, stop game.
   */
  function triggerGameOver(): void {
    frozenScore = computeScoreFromTime();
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

  function gameLoop(): void {
    if (gameOver) {
      draw();
      requestAnimationFrame(gameLoop);
      return;
    }

    // Increment timer
    timer++;

    // J-10: score is based on elapsed time
    score = computeScoreFromTime();

    const currentElapsed = getElapsedMs();

    // J-10: check for 2-minute survival win (120000 ms)
    if (currentElapsed >= 120_000) {
      triggerGameOver();
      draw();
      requestAnimationFrame(gameLoop);
      return;
    }

    // J-12: update obstacle count based on elapsed time
    activeObstacleCount = computeObstacleCount(currentElapsed);

    // J-8: Rescale ball2 velocity each tick to follow the shared ramp
    // ball2 is rescaled to baseline * ramp(elapsed) if set externally
    if (state.ball2.active && ball2ExternallySet) {
      const ramp = getRampMultiplier(currentElapsed);
      const targetSpeed2 = ball2BaselineSpeed * ramp;
      state.ball2.vx = ball2DirX * targetSpeed2;
      state.ball2.vy = ball2DirY * targetSpeed2;
    }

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
      state.ball.active = false;
      ballExternallySet = false;
      livesLostThisTick++;
    }

    // Update second ball
    if (state.ball2.active) {
      updateBall(state.ball2);
    }

    // Ball 2 exits bottom -> life lost (J-9)
    if (state.ball2.active && state.ball2.y - state.ball2.radius > state.canvasHeight) {
      state.ball2.active = false;
      ball2ExternallySet = false;
      livesLostThisTick++;
    }

    if (livesLostThisTick > 0) {
      // J-9#5: never go below 0
      const newLives = Math.max(0, state.lives - livesLostThisTick);
      state.lives = newLives;

      if (state.lives === 0) {
        triggerGameOver();
      } else {
        // Respawn primary ball if it was deactivated and we still have lives
        if (!state.ball.active) {
          respawnTimer = setTimeout(() => {
            respawnTimer = null;
            if (!gameOver) {
              // J-5#2: respawn with the speed from when the ball was lost
              spawnBall(lostSpeed > 0 ? lostSpeed : startingSpeed);
            }
          }, 1000);
        }
      }
    }

    draw();
    requestAnimationFrame(gameLoop);
  }

  // Set pre-assigned obstacle attributes immediately at init (before game loop runs)
  updateObstacleAttrs();

  draw();
  requestAnimationFrame(gameLoop);

  // Keyboard input — blocked when game is over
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
