import { createInitialState, type GameState, type Ball } from './game.ts';
import { computeBounceAngle } from './physics.ts';
import { moveComputerBumper } from './computer.ts';
import { OBSTACLE_POSITIONS, type ObstacleRect } from './obstacles.ts';
import { applyObstacleCollision } from './obstacleCollision.ts';

export function initRenderer(canvasId: string): void {
  const canvas = document.createElement('canvas');
  canvas.id = canvasId;
  canvas.width = 400;
  canvas.height = 600;
  canvas.style.display = 'block';
  canvas.style.margin = '0 auto';
  canvas.style.background = '#000';
  // J-16: Canvas must be above the end screen div in stacking order.
  // The end screen div has z-index:10 (position:fixed). We give the canvas
  // position:relative and z-index:20 so fireworks drawn on it are visible
  // in front of the end screen background.
  canvas.style.position = 'relative';
  canvas.style.zIndex = '20';
  document.body.appendChild(canvas);

  const state: GameState = createInitialState(canvas.width, canvas.height);
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const keyStep = 20;

  // Game over flag – set to true when lives reach 0 or timer hits 120 s
  let gameOver = false;

  // Win flag – true when game ends by surviving 120 s
  let isWin = false;

  // Fireworks flag – true when fireworks animation is active
  let fireworksActive = false;

  // Score and timer (tick counter)
  let score = 0;
  let timer = 0;

  // J-10: elapsed ms override for testing
  let elapsedMsOverride: number | null = null;
  // J-10: game start time (real time)
  let gameStartTime: number = performance.now();
  // J-10: frozen score for end screen
  let frozenScore: number | null = null;

  // J-12: active obstacles (shown after threshold crossings)
  const obstaclePositions: ObstacleRect[] = OBSTACLE_POSITIONS.map(o => ({ ...o }));
  let activeObstacleCount = 0;

  // ─── J-8: Speed ramp ───────────────────────────────────────────────────────
  const RAMP_START_SPEED = canvas.height / (3 * 60); // ~3.33 for 600px
  const COMPUTER_START_SPEED = RAMP_START_SPEED * 1.5;
  const RAMP_STEP_MS = 20_000;
  const RAMP_STEPS = 5;

  function rampLevel(elapsedMs: number): number {
    const ms = Math.max(0, elapsedMs);
    return Math.min(RAMP_STEPS, Math.floor(ms / RAMP_STEP_MS));
  }

  function rampMultiplier(level: number): number {
    return 1.0 + level * 0.2;
  }

  let prevRampLevel = 0;
  let initialSpeedSeeded = false;
  // ──────────────────────────────────────────────────────────────────────────

  // J-10: hook to override elapsed ms for scoring AND speed ramp.
  (window as unknown as Record<string, unknown>)['__test_setElapsedMs'] = (ms: number) => {
    elapsedMsOverride = ms;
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
    const level = rampLevel(currentElapsedMs);
    const compSpeed = COMPUTER_START_SPEED * rampMultiplier(level);
    canvas.setAttribute('data-computer-speed', String(compSpeed));

    // J-8: expose elapsed ms used by speed ramp
    canvas.setAttribute('data-game-elapsed-ms', String(currentElapsedMs));

    // J-11: win and fireworks attributes
    canvas.setAttribute('data-win', String(isWin));
    canvas.setAttribute('data-fireworks', String(fireworksActive));

    // J-12 obstacle attributes
    updateObstacleAttrs();
  }

  // ─── Fireworks particles ───────────────────────────────────────────────────
  interface Particle {
    x: number;
    y: number;
    vx: number;
    vy: number;
    life: number;
    maxLife: number;
    color: string;
  }

  const particles: Particle[] = [];
  const FIREWORKS_DURATION_MS = 3000;
  let fireworksStartTime = 0;

  function launchFireworks(): void {
    fireworksActive = true;
    fireworksStartTime = performance.now();
    // Create burst of particles from several points
    const colors = ['#ff0', '#f80', '#f0f', '#0ff', '#0f0', '#f00', '#fff'];
    const bursts = [
      { x: canvas.width * 0.25, y: canvas.height * 0.3 },
      { x: canvas.width * 0.75, y: canvas.height * 0.25 },
      { x: canvas.width * 0.5,  y: canvas.height * 0.4 },
      { x: canvas.width * 0.2,  y: canvas.height * 0.5 },
      { x: canvas.width * 0.8,  y: canvas.height * 0.45 },
    ];
    for (const burst of bursts) {
      for (let i = 0; i < 20; i++) {
        const angle = (i / 20) * Math.PI * 2;
        const speed = 2 + (i % 3);
        particles.push({
          x: burst.x,
          y: burst.y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          life: 60,
          maxLife: 60,
          color: colors[i % colors.length],
        });
      }
    }
  }

  function updateFireworks(): void {
    if (!fireworksActive) return;
    const elapsed = performance.now() - fireworksStartTime;
    if (elapsed > FIREWORKS_DURATION_MS) {
      fireworksActive = false;
      particles.length = 0;
      return;
    }
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.05; // gravity
      p.life--;
      if (p.life <= 0) {
        particles.splice(i, 1);
      }
    }
  }

  function drawFireworks(): void {
    if (!fireworksActive || !ctx) return;
    for (const p of particles) {
      const alpha = p.life / p.maxLife;
      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 3, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1.0;
  }
  // ──────────────────────────────────────────────────────────────────────────

  function drawEndScreen(win: boolean): void {
    if (!ctx) return;
    ctx.fillStyle = 'rgba(0,0,0,0.75)';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.textAlign = 'center';
    ctx.fillStyle = win ? '#ff0' : '#fff';
    ctx.font = 'bold 36px monospace';
    ctx.fillText(win ? 'YOU WIN!' : 'GAME OVER', canvas.width / 2, canvas.height / 2 - 60);

    ctx.font = 'bold 28px monospace';
    ctx.fillStyle = '#fff';
    ctx.fillText('Score: ' + String(score), canvas.width / 2, canvas.height / 2);

    ctx.font = '20px monospace';
    ctx.fillText('Survived: ' + String(score) + 's', canvas.width / 2, canvas.height / 2 + 50);
  }

  // Create a DOM overlay div to show score as text.
  // J-16: The end screen div has z-index:10. The canvas has z-index:20 (above
  // the end screen). The score and Play Again button are inside the end screen
  // div but need to appear ABOVE the canvas (z-index:20).
  // We achieve this by giving the endScreenDiv itself z-index:10 for its
  // background, but placing the interactive elements (score + button) in a
  // separate div with z-index:30 (above the canvas at z-index:20).
  // The end screen background (rgba overlay) stays at z-index:10 (behind canvas).
  // The score/button container sits at z-index:30 (in front of canvas).
  const endScreenDiv = document.createElement('div');
  endScreenDiv.setAttribute('data-screen', 'end');
  endScreenDiv.style.cssText = [
    'position:fixed',
    'top:0',
    'left:0',
    'width:100%',
    'height:100%',
    'z-index:10',
    'pointer-events:none',
  ].join(';');
  endScreenDiv.style.display = 'none';
  document.body.appendChild(endScreenDiv);

  // Background layer: behind the canvas (z-index:10 on the parent, background
  // fills the div, displayed below the canvas at z-index:20)
  const endBgLayer = document.createElement('div');
  endBgLayer.style.cssText = [
    'position:absolute',
    'top:0',
    'left:0',
    'width:100%',
    'height:100%',
    'background:rgba(0,0,0,0.8)',
  ].join(';');
  endScreenDiv.appendChild(endBgLayer);

  // Foreground layer: above the canvas (z-index:30 > canvas z-index:20)
  // Contains the title, score and Play Again button.
  const endFgLayer = document.createElement('div');
  endFgLayer.style.cssText = [
    'position:fixed',
    'top:0',
    'left:0',
    'width:100%',
    'height:100%',
    'display:none',
    'flex-direction:column',
    'justify-content:center',
    'align-items:center',
    'font-family:monospace',
    'color:#fff',
    'z-index:30',
    'pointer-events:auto',
  ].join(';');
  document.body.appendChild(endFgLayer);

  const endTitle = document.createElement('div');
  endTitle.style.cssText = 'font-size:36px;font-weight:bold;margin-bottom:20px';
  endTitle.textContent = 'GAME OVER';
  endFgLayer.appendChild(endTitle);

  const endScoreEl = document.createElement('div');
  endScoreEl.setAttribute('data-score-display', 'true');
  endScoreEl.style.cssText = 'font-size:28px;font-weight:bold';
  endFgLayer.appendChild(endScoreEl);

  // Play Again button
  const playAgainBtn = document.createElement('button');
  playAgainBtn.textContent = 'Play Again';
  playAgainBtn.style.cssText = [
    'margin-top:30px',
    'padding:12px 28px',
    'font-size:22px',
    'font-family:monospace',
    'font-weight:bold',
    'background:#fff',
    'color:#000',
    'border:none',
    'border-radius:8px',
    'cursor:pointer',
    'box-shadow:0 4px 16px rgba(0,0,0,0.5)',
  ].join(';');
  endFgLayer.appendChild(playAgainBtn);

  function showEndScreen(win: boolean): void {
    endTitle.textContent = win ? 'YOU WIN!' : 'GAME OVER';
    endScoreEl.textContent = 'Score: ' + String(score);
    endScreenDiv.style.display = 'block';
    endFgLayer.style.display = 'flex';
  }

  function hideEndScreen(): void {
    endScreenDiv.style.display = 'none';
    endFgLayer.style.display = 'none';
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
      drawEndScreen(isWin);
      if (fireworksActive) {
        updateFireworks();
        drawFireworks();
      }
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

  /**
   * Check if a ball overlaps an obstacle rect (AABB vs circle).
   */
  function checkObstacleCollision(b: Ball, o: ObstacleRect): boolean {
    const closestX = Math.max(o.x, Math.min(o.x + o.w, b.x));
    const closestY = Math.max(o.y, Math.min(o.y + o.h, b.y));
    const dx = b.x - closestX;
    const dy = b.y - closestY;
    return dx * dx + dy * dy <= b.radius * b.radius;
  }

  /**
   * Handle obstacle collision for a given ball.
   * Applies the applyObstacleCollision result, and if split, activates ball2.
   */
  function handleObstacleCollision(b: Ball, currentElapsedMs: number): void {
    const ballCount = (state.ball.active ? 1 : 0) + (state.ball2.active ? 1 : 0);

    const result = applyObstacleCollision({
      elapsedMs: currentElapsedMs,
      ballCount,
      currentVx: b.vx,
      currentVy: b.vy,
      random: Math.random,
    });

    b.vx = result.vx;
    b.vy = result.vy;

    // Handle split: activate ball2 if not already active and not exceeding 2 balls
    if (result.split && !state.ball2.active && ballCount < 2) {
      state.ball2.x = b.x;
      state.ball2.y = b.y;
      state.ball2.vx = result.splitVx ?? result.vx;
      state.ball2.vy = result.splitVy ?? -result.vy;
      state.ball2.active = true;
    }
  }

  function updateBall(b: Ball, currentElapsedMs: number): void {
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

    // Check collision with computer bumper (ball moving upward, vy < 0)
    if (b.vy < 0 && checkComputerBumperCollision(b)) {
      handleComputerBumperCollision(b);
    }

    // Check collision with player bumper (ball moving downward)
    if (b.vy > 0 && checkPlayerBumperCollision(b)) {
      handlePlayerBumperCollision(b);
    }

    // Check collisions with active obstacles (J-13)
    for (let i = 0; i < activeObstacleCount; i++) {
      const o = obstaclePositions[i];
      if (checkObstacleCollision(b, o)) {
        // Push ball out of obstacle
        // Determine which side the ball hit by checking penetration depth
        const overlapLeft = b.x + b.radius - o.x;
        const overlapRight = o.x + o.w - (b.x - b.radius);
        const overlapTop = b.y + b.radius - o.y;
        const overlapBottom = o.y + o.h - (b.y - b.radius);
        const minOverlap = Math.min(overlapLeft, overlapRight, overlapTop, overlapBottom);
        if (minOverlap === overlapTop || minOverlap === overlapBottom) {
          if (minOverlap === overlapTop) {
            b.y = o.y - b.radius - 1;
          } else {
            b.y = o.y + o.h + b.radius + 1;
          }
        } else {
          if (minOverlap === overlapLeft) {
            b.x = o.x - b.radius - 1;
          } else {
            b.x = o.x + o.w + b.radius + 1;
          }
        }
        handleObstacleCollision(b, currentElapsedMs);
        break; // Only handle one obstacle collision per frame
      }
    }
  }

  /**
   * Reset the game state to start a new game.
   */
  function resetGame(): void {
    // Cancel any pending respawn
    if (respawnTimer !== null) {
      clearTimeout(respawnTimer);
      respawnTimer = null;
    }

    // Reset state
    gameOver = false;
    isWin = false;
    fireworksActive = false;
    particles.length = 0;

    score = 0;
    timer = 0;
    frozenScore = null;
    elapsedMsOverride = null;
    gameStartTime = performance.now();

    // Reset ramp
    prevRampLevel = 0;
    initialSpeedSeeded = false;
    lostSpeed = 0;

    // Reset obstacles
    activeObstacleCount = 0;

    // Reset game state to initial
    const fresh = createInitialState(canvas.width, canvas.height);
    state.lives = fresh.lives;
    state.playerBumper.x = fresh.playerBumper.x;
    state.playerBumper.y = fresh.playerBumper.y;
    state.playerBumper.width = fresh.playerBumper.width;
    state.playerBumper.height = fresh.playerBumper.height;
    state.computerBumper.x = fresh.computerBumper.x;
    state.computerBumper.y = fresh.computerBumper.y;
    state.computerBumper.width = fresh.computerBumper.width;
    state.computerBumper.height = fresh.computerBumper.height;

    // Reset ball 1
    state.ball.x = fresh.ball.x;
    state.ball.y = fresh.ball.y;
    state.ball.vx = fresh.ball.vx;
    state.ball.vy = fresh.ball.vy;
    state.ball.active = true;

    // Deactivate ball 2
    state.ball2.active = false;
    state.ball2.x = fresh.ball2.x;
    state.ball2.y = fresh.ball2.y;
    state.ball2.vx = fresh.ball2.vx;
    state.ball2.vy = fresh.ball2.vy;

    // Hide end screen
    hideEndScreen();

    // Update attributes immediately
    updateObstacleAttrs();
    updateBallAttrs(0);
  }

  // Wire up Play Again button
  playAgainBtn.addEventListener('click', () => {
    resetGame();
  });

  /**
   * Trigger end of game: freeze score, deactivate balls, stop game.
   */
  function triggerGameOver(currentElapsedMs: number, win: boolean): void {
    frozenScore = computeScoreFromTime(currentElapsedMs);
    score = frozenScore;

    gameOver = true;
    isWin = win;

    state.ball.active = false;
    state.ball2.active = false;

    if (respawnTimer !== null) {
      clearTimeout(respawnTimer);
      respawnTimer = null;
    }

    if (win) {
      launchFireworks();
    }

    showEndScreen(win);
  }

  // J-12: compute how many obstacles should be active based on elapsed ms
  function computeObstacleCount(elapsedMs: number): number {
    if (elapsedMs >= 90_000) return 3;
    if (elapsedMs >= 60_000) return 2;
    if (elapsedMs >= 30_000) return 1;
    return 0;
  }

  function gameLoop(): void {
    // Compute current elapsed time
    const currentElapsed = elapsedMsOverride !== null
      ? elapsedMsOverride
      : (performance.now() - gameStartTime);

    if (gameOver) {
      draw(currentElapsed);
      requestAnimationFrame(gameLoop);
      return;
    }

    // Increment timer
    timer++;

    // J-10: score is based on elapsed time
    score = computeScoreFromTime(currentElapsed);

    // J-11: check for 2-minute survival win (120000 ms)
    if (currentElapsed >= 120_000) {
      let livesLostThisTick = 0;
      if (state.ball.active && state.ball.y - state.ball.radius > state.canvasHeight) {
        livesLostThisTick++;
      }
      if (state.ball2.active && state.ball2.y - state.ball2.radius > state.canvasHeight) {
        livesLostThisTick++;
      }
      const livesAfterDrain = Math.max(0, state.lives - livesLostThisTick);

      if (livesAfterDrain <= 0 && livesLostThisTick > 0) {
        // Last life lost on same tick as 120 s → it's a LOSS
        state.lives = 0;
        state.ball.active = false;
        state.ball2.active = false;
        triggerGameOver(currentElapsed, false);
      } else {
        // Player survives → WIN
        state.lives = livesAfterDrain;
        triggerGameOver(currentElapsed, true);
      }
      draw(currentElapsed);
      requestAnimationFrame(gameLoop);
      return;
    }

    // J-12: update obstacle count based on elapsed time
    activeObstacleCount = computeObstacleCount(currentElapsed);

    // ─── J-8: Apply speed ramp ───────────────────────────────────────────────
    const currentLevel = rampLevel(currentElapsed);

    if (!initialSpeedSeeded) {
      if (state.ball.active) {
        const curSpeed = Math.sqrt(state.ball.vx * state.ball.vx + state.ball.vy * state.ball.vy);
        if (curSpeed > 0) {
          const scale = RAMP_START_SPEED / curSpeed;
          state.ball.vx *= scale;
          state.ball.vy *= scale;
        } else {
          state.ball.vx = 0;
          state.ball.vy = RAMP_START_SPEED;
        }
      }
      initialSpeedSeeded = true;
      prevRampLevel = currentLevel;
    } else if (currentLevel !== prevRampLevel) {
      const oldMult = rampMultiplier(prevRampLevel);
      const newMult = rampMultiplier(currentLevel);
      const ratio = newMult / oldMult;
      if (state.ball.active) {
        state.ball.vx *= ratio;
        state.ball.vy *= ratio;
      }
      if (state.ball2.active) {
        state.ball2.vx *= ratio;
        state.ball2.vy *= ratio;
      }
      prevRampLevel = currentLevel;
    }
    // ────────────────────────────────────────────────────────────────────────

    // Move the computer bumper to track the active ball(s)
    moveComputerBumper(state);

    if (state.ball.active) {
      updateBall(state.ball, currentElapsed);
    }

    // Track how many balls drain this tick
    let livesLostThisTick = 0;

    // Ball 1 exits bottom -> life lost
    if (state.ball.active && state.ball.y - state.ball.radius > state.canvasHeight) {
      lostSpeed = Math.sqrt(state.ball.vx * state.ball.vx + state.ball.vy * state.ball.vy);
      state.ball.active = false;
      livesLostThisTick++;
    }

    // Update second ball
    if (state.ball2.active) {
      updateBall(state.ball2, currentElapsed);
    }

    // Ball 2 exits bottom -> life lost (J-9)
    if (state.ball2.active && state.ball2.y - state.ball2.radius > state.canvasHeight) {
      state.ball2.active = false;
      livesLostThisTick++;
    }

    if (livesLostThisTick > 0) {
      const newLives = Math.max(0, state.lives - livesLostThisTick);
      state.lives = newLives;

      if (state.lives === 0) {
        triggerGameOver(currentElapsed, false);
      } else {
        if (!state.ball.active) {
          const capturedLostSpeed = lostSpeed;
          respawnTimer = setTimeout(() => {
            respawnTimer = null;
            if (!gameOver) {
              spawnBall(capturedLostSpeed > 0 ? capturedLostSpeed : RAMP_START_SPEED);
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
