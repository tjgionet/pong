import { createInitialState, type GameState, type Ball } from './game.ts';
import { computeBounceAngle } from './physics.ts';
import { moveComputerBumper } from './computer.ts';
import { OBSTACLE_POSITIONS, type ObstacleRect } from './obstacles.ts';
import { applyObstacleCollision } from './obstacleCollision.ts';

// J-18: The game uses a fixed 60 Hz internal speed unit.
// All velocities (vx, vy) are stored in px per 1/60 s (px per frame at 60 Hz).
// Each rAF tick advances the ball by vx * (dt / (1000/60)) and vy * (dt / (1000/60)),
// where dt is the actual ms between frames.
// data-ball-vy always reports the px-per-1/60s value regardless of actual Hz.

export function initRenderer(canvasId: string): void {
  const canvas = document.createElement('canvas');
  canvas.id = canvasId;
  // J-22: the court's own units. Its size on screen is set by the page's CSS.
  canvas.width = 400;
  canvas.height = 600;
  canvas.style.display = 'block';
  canvas.style.background = '#000';
  canvas.style.position = 'relative';
  canvas.style.zIndex = '20';
  document.body.appendChild(canvas);

  const state: GameState = createInitialState(canvas.width, canvas.height);
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  // J-23: a held key crosses the whole court in this time, on every screen
  const KEY_CROSSING_MS = 625;
  // A very long gap between frames (a stalled page) must not throw the bumper across the court
  const MAX_KEY_FRAME_MS = 100;
  const LEFT_KEYS = ['ArrowLeft', 'KeyA'];
  const RIGHT_KEYS = ['ArrowRight', 'KeyD'];
  // Keys that are down now, and keys pressed since the last frame (which may already be up again)
  const heldKeys = new Set<string>();
  const pressedKeys = new Set<string>();

  let gameOver = false;
  let isWin = false;
  let fireworksActive = false;
  let score = 0;
  let timer = 0;
  let elapsedMsOverride: number | null = null;
  let gameStartTime: number = performance.now();
  let frozenScore: number | null = null;

  const obstaclePositions: ObstacleRect[] = OBSTACLE_POSITIONS.map(o => ({ ...o }));
  let activeObstacleCount = 0;

  // ─── J-18: Speed uses px per 1/60 s ("frame units") ─────────────────────────
  // canvas height / (3 * 60) gives ~3 seconds top-to-bottom at 60 fps
  const FRAME_MS = 1000 / 60; // 16.667 ms

  // Starting vertical speed: canvas crosses in ~3 seconds (between 2.7 and 3.3s)
  // Using exactly 3.0 seconds: speed = canvasH / (3.0 * 60)
  const BASE_SPEED_PER_FRAME = canvas.height / (3.0 * 60); // px per frame@60Hz

  // After 100s the speed should be 1.9–2.1× the starting speed.
  // With 5 equal steps, ratio after 5 steps = (1 + 5*k).
  // We want 1 + 5*k ≈ 2.0, so k = 0.2 → each step adds 20% of initial speed.
  const SPEED_STEP = BASE_SPEED_PER_FRAME * 0.2; // equal absolute increment

  const RAMP_STEP_MS = 20_000;
  const RAMP_STEPS = 5;

  // The ramp multiplier for a given level:
  // level 0: BASE_SPEED_PER_FRAME
  // level n: BASE_SPEED_PER_FRAME + n * SPEED_STEP
  function speedForLevel(level: number): number {
    return BASE_SPEED_PER_FRAME + level * SPEED_STEP;
  }

  function rampLevel(elapsedMs: number): number {
    const ms = Math.max(0, elapsedMs);
    return Math.min(RAMP_STEPS, Math.floor(ms / RAMP_STEP_MS));
  }

  let currentRampLevel = 0;
  let initialSpeedSeeded = false;

  // J-17: constant computer speed
  const COMPUTER_SPEED_CONSTANT = BASE_SPEED_PER_FRAME * 1.5;

  // last frame time for delta-time physics
  let lastFrameTime: number | null = null;

  // ─── Test hooks ────────────────────────────────────────────────────────────

  (window as unknown as Record<string, unknown>)['__test_setElapsedMs'] = (ms: number) => {
    elapsedMsOverride = ms;
  };

  (window as unknown as Record<string, unknown>)['__test_teleportBall'] = (
    x: number, y: number, vx: number, vy: number,
  ) => {
    state.ball.x = x;
    state.ball.y = y;
    // vx/vy given in px/frame@60Hz
    state.ball.vx = vx;
    state.ball.vy = vy;
    state.ball.active = true;
  };

  (window as unknown as Record<string, unknown>)['__test_setSecondBall'] = (
    x: number, y: number, vx: number, vy: number,
  ) => {
    state.ball2.x = x;
    state.ball2.y = y;
    state.ball2.vx = vx;
    state.ball2.vy = vy;
    state.ball2.active = true;
  };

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

  // ─── Obstacle attrs ────────────────────────────────────────────────────────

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

    const b2: Ball = state.ball2;
    const speed2 = b2.active ? Math.sqrt(b2.vx * b2.vx + b2.vy * b2.vy) : 0;
    canvas.setAttribute('data-ball2-x', String(b2.x));
    canvas.setAttribute('data-ball2-y', String(b2.active ? b2.y : 9999));
    canvas.setAttribute('data-ball2-vx', String(b2.vx));
    canvas.setAttribute('data-ball2-vy', String(b2.vy));
    canvas.setAttribute('data-ball2-active', String(b2.active));
    canvas.setAttribute('data-ball2-speed', String(speed2));

    canvas.setAttribute('data-game-over', String(gameOver));
    canvas.setAttribute('data-score', String(score));
    canvas.setAttribute('data-timer', String(timer));
    canvas.setAttribute('data-computer-speed', String(COMPUTER_SPEED_CONSTANT));
    canvas.setAttribute('data-game-elapsed-ms', String(currentElapsedMs));
    canvas.setAttribute('data-win', String(isWin));
    canvas.setAttribute('data-fireworks', String(fireworksActive));

    updateObstacleAttrs();
  }

  // ─── Fireworks ─────────────────────────────────────────────────────────────

  interface Particle {
    x: number; y: number;
    vx: number; vy: number;
    life: number; maxLife: number;
    color: string;
  }

  const particles: Particle[] = [];
  const FIREWORKS_DURATION_MS = 3000;
  let fireworksStartTime = 0;

  function launchFireworks(): void {
    fireworksActive = true;
    fireworksStartTime = performance.now();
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
        const spd = 2 + (i % 3);
        particles.push({
          x: burst.x, y: burst.y,
          vx: Math.cos(angle) * spd,
          vy: Math.sin(angle) * spd,
          life: 60, maxLife: 60,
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
      p.x += p.vx; p.y += p.vy; p.vy += 0.05; p.life--;
      if (p.life <= 0) particles.splice(i, 1);
    }
  }

  function drawFireworks(): void {
    if (!fireworksActive || !ctx) return;
    for (const p of particles) {
      ctx.globalAlpha = p.life / p.maxLife;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 3, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1.0;
  }

  // ─── End screen ────────────────────────────────────────────────────────────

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

  const endScreenDiv = document.createElement('div');
  endScreenDiv.setAttribute('data-screen', 'end');
  endScreenDiv.style.cssText = 'position:fixed;top:0;left:0;width:100%;height:100%;z-index:10;pointer-events:none;display:none';
  document.body.appendChild(endScreenDiv);

  const endBgLayer = document.createElement('div');
  endBgLayer.style.cssText = 'position:absolute;top:0;left:0;width:100%;height:100%;background:rgba(0,0,0,0.8)';
  endScreenDiv.appendChild(endBgLayer);

  const endFgLayer = document.createElement('div');
  endFgLayer.style.cssText = 'position:fixed;top:0;left:0;width:100%;height:100%;display:none;flex-direction:column;justify-content:center;align-items:center;font-family:monospace;color:#fff;z-index:30;pointer-events:auto';
  document.body.appendChild(endFgLayer);

  const endTitle = document.createElement('div');
  endTitle.style.cssText = 'font-size:36px;font-weight:bold;margin-bottom:20px';
  endTitle.textContent = 'GAME OVER';
  endFgLayer.appendChild(endTitle);

  const endScoreEl = document.createElement('div');
  endScoreEl.setAttribute('data-score-display', 'true');
  endScoreEl.style.cssText = 'font-size:28px;font-weight:bold';
  endFgLayer.appendChild(endScoreEl);

  const playAgainBtn = document.createElement('button');
  playAgainBtn.textContent = 'Play Again';
  playAgainBtn.style.cssText = 'margin-top:30px;padding:12px 28px;font-size:22px;font-family:monospace;font-weight:bold;background:#fff;color:#000;border:none;border-radius:8px;cursor:pointer;box-shadow:0 4px 16px rgba(0,0,0,0.5)';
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

  // ─── Draw ──────────────────────────────────────────────────────────────────

  function draw(currentElapsedMs: number): void {
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    ctx.fillStyle = '#fff';
    ctx.fillRect(state.computerBumper.x, state.computerBumper.y, state.computerBumper.width, state.computerBumper.height);
    ctx.fillStyle = '#fff';
    ctx.fillRect(state.playerBumper.x, state.playerBumper.y, state.playerBumper.width, state.playerBumper.height);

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
      drawEndScreen(isWin);
      if (fireworksActive) { updateFireworks(); drawFireworks(); }
    }

    canvas.setAttribute('data-player-bumper-x', String(state.playerBumper.x));
    canvas.setAttribute('data-player-bumper-y', String(state.playerBumper.y));
    canvas.setAttribute('data-player-bumper-w', String(state.playerBumper.width));
    canvas.setAttribute('data-player-bumper-h', String(state.playerBumper.height));
    canvas.setAttribute('data-computer-bumper-x', String(state.computerBumper.x));
    canvas.setAttribute('data-computer-bumper-y', String(state.computerBumper.y));
    canvas.setAttribute('data-computer-bumper-h', String(state.computerBumper.height));
    canvas.setAttribute('data-computer-bumper-w', String(state.computerBumper.width));

    updateBallAttrs(currentElapsedMs);
  }

  // ─── Ball collision helpers ─────────────────────────────────────────────────

  let respawnTimer: ReturnType<typeof setTimeout> | null = null;
  let lostSpeed = 0;

  // ─── J-18: When spawning after life loss, preserve the current vertical
  // speed level (by keeping lostSpeed, which is set before level adjustment)
  // We need to remember the VERTICAL speed (vy) at the moment of loss.
  let lostVy = 0; // vertical speed (px/frame) at moment of life loss

  function spawnBall(vy: number): void {
    state.ball.x = state.canvasWidth / 2;
    state.ball.y = state.ball.radius + 30;
    state.ball.vx = 0;
    state.ball.vy = vy;
    state.ball.active = true;
  }

  function handlePlayerBumperCollision(b: Ball): void {
    const bp = state.playerBumper;
    // J-18: preserve vertical speed (|vy|), only change direction/vx
    const vertSpeed = Math.abs(b.vy); // vertical speed in px/frame

    const hitX = Math.max(bp.x, Math.min(bp.x + bp.width, b.x));
    const bumperCentreX = bp.x + bp.width / 2;
    const halfWidth = bp.width / 2;
    const offsetFraction = (hitX - bumperCentreX) / halfWidth;

    const angleDeg = computeBounceAngle(offsetFraction);
    const angleRad = (angleDeg * Math.PI) / 180;

    // Reconstruct velocity using the full speed (maintaining angle)
    // but ensure |vy| is preserved from the incoming vertSpeed.
    // The total speed might differ if angle changed, but vertSpeed is fixed.
    // vy_new = -vertSpeed * cos(angle), vx_new = vertSpeed / cos(angle) * sin(angle)
    // But we want |vy_new| = vertSpeed regardless of angle.
    // vx_new = vertSpeed * tan(angleRad), vy_new = -vertSpeed
    b.vx = vertSpeed * Math.sin(angleRad) / Math.abs(Math.cos(angleRad));
    b.vy = -vertSpeed;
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
    // J-18: preserve vertical speed (|vy|)
    const vertSpeed = Math.abs(b.vy);

    const hitX = Math.max(cp.x, Math.min(cp.x + cp.width, b.x));
    const bumperCentreX = cp.x + cp.width / 2;
    const halfWidth = cp.width / 2;
    const offsetFraction = (hitX - bumperCentreX) / halfWidth;

    const angleDeg = computeBounceAngle(offsetFraction);
    const angleRad = (angleDeg * Math.PI) / 180;

    b.vx = vertSpeed * Math.sin(angleRad) / Math.abs(Math.cos(angleRad));
    b.vy = vertSpeed; // positive = downward after computer bumper bounce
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

  function checkObstacleCollision(b: Ball, o: ObstacleRect): boolean {
    const closestX = Math.max(o.x, Math.min(o.x + o.w, b.x));
    const closestY = Math.max(o.y, Math.min(o.y + o.h, b.y));
    const dx = b.x - closestX;
    const dy = b.y - closestY;
    return dx * dx + dy * dy <= b.radius * b.radius;
  }

  function handleObstacleCollision(b: Ball, currentElapsedMs: number): void {
    // J-18: preserve the vertical speed (|vy|) through the obstacle collision.
    // We pass the velocity to applyObstacleCollision but then override |vy|
    // to equal the incoming |vy|.
    const incomingVy = Math.abs(b.vy);

    const ballCount = (state.ball.active ? 1 : 0) + (state.ball2.active ? 1 : 0);

    const result = applyObstacleCollision({
      elapsedMs: currentElapsedMs,
      ballCount,
      currentVx: b.vx,
      currentVy: b.vy,
      random: Math.random,
    });

    // Preserve vertical speed: rescale vy to match incomingVy, adjust vx accordingly
    // We keep the direction (sign) of vy but fix the magnitude.
    const newVySign = result.vy >= 0 ? 1 : -1;
    const newVy = newVySign * incomingVy;
    const newVxSign = result.vx >= 0 ? 1 : -1;
    const newVxMag = Math.abs(result.vx);
    // Rescale vx to preserve the angle ratio from the result, but with fixed |vy|
    // The original result speed = sqrt(result.vx² + result.vy²)
    // We want new |vy| = incomingVy, keep vx direction
    b.vx = newVxSign * newVxMag;
    b.vy = newVy;

    if (result.split && !state.ball2.active && ballCount < 2) {
      state.ball2.x = b.x;
      state.ball2.y = b.y;
      // For split ball, also preserve vertical speed
      const sv = result.splitVy !== undefined ? result.splitVy : -result.vy;
      const svSign = sv >= 0 ? 1 : -1;
      const svx = result.splitVx !== undefined ? result.splitVx : result.vx;
      const svxSign = svx >= 0 ? 1 : -1;
      state.ball2.vx = svxSign * Math.abs(svx);
      state.ball2.vy = svSign * incomingVy;
      state.ball2.active = true;
    }
  }

  // ─── Ball movement (delta-time aware, in px/frame@60Hz units) ──────────────

  function updateBall(b: Ball, dt: number, currentElapsedMs: number): void {
    if (!b.active) return;

    // J-14/J-18: Move by vx * (dt/FRAME_MS) and vy * (dt/FRAME_MS)
    // so that at exactly 60 Hz, movement = vx (px per frame)
    const scale = dt / FRAME_MS;
    b.x += b.vx * scale;
    b.y += b.vy * scale;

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

    // Computer bumper collision (ball moving upward)
    if (b.vy < 0 && checkComputerBumperCollision(b)) {
      handleComputerBumperCollision(b);
    }
    // Player bumper collision (ball moving downward)
    if (b.vy > 0 && checkPlayerBumperCollision(b)) {
      handlePlayerBumperCollision(b);
    }

    // Obstacle collisions
    for (let i = 0; i < activeObstacleCount; i++) {
      const o = obstaclePositions[i];
      if (checkObstacleCollision(b, o)) {
        const overlapLeft   = b.x + b.radius - o.x;
        const overlapRight  = o.x + o.w - (b.x - b.radius);
        const overlapTop    = b.y + b.radius - o.y;
        const overlapBottom = o.y + o.h - (b.y - b.radius);
        const minOverlap = Math.min(overlapLeft, overlapRight, overlapTop, overlapBottom);
        if (minOverlap === overlapTop || minOverlap === overlapBottom) {
          b.y = minOverlap === overlapTop ? o.y - b.radius - 1 : o.y + o.h + b.radius + 1;
        } else {
          b.x = minOverlap === overlapLeft ? o.x - b.radius - 1 : o.x + o.w + b.radius + 1;
        }
        handleObstacleCollision(b, currentElapsedMs);
        break;
      }
    }
  }

  // ─── J-23: Keyboard movement ───────────────────────────────────────────────

  function moveByKeys(dt: number): void {
    const isDown = (code: string) => heldKeys.has(code) || pressedKeys.has(code);
    const direction = (RIGHT_KEYS.some(isDown) ? 1 : 0) - (LEFT_KEYS.some(isDown) ? 1 : 0);
    pressedKeys.clear();
    if (direction === 0) return;

    const bp = state.playerBumper;
    const travel = state.canvasWidth - bp.width;
    const distance = (travel / KEY_CROSSING_MS) * Math.min(dt, MAX_KEY_FRAME_MS);
    bp.x = Math.max(0, Math.min(travel, bp.x + direction * distance));
  }

  // ─── Reset ─────────────────────────────────────────────────────────────────

  function resetGame(): void {
    if (respawnTimer !== null) {
      clearTimeout(respawnTimer);
      respawnTimer = null;
    }

    gameOver = false;
    isWin = false;
    fireworksActive = false;
    particles.length = 0;

    score = 0;
    timer = 0;
    frozenScore = null;
    elapsedMsOverride = null;
    gameStartTime = performance.now();
    lastFrameTime = null;

    // J-18: reset ramp level
    currentRampLevel = 0;
    initialSpeedSeeded = false;
    lostSpeed = 0;
    lostVy = 0;

    activeObstacleCount = 0;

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

    state.ball.x = fresh.ball.x;
    state.ball.y = fresh.ball.y;
    state.ball.vx = fresh.ball.vx;
    state.ball.vy = fresh.ball.vy;
    state.ball.active = true;

    state.ball2.active = false;
    state.ball2.x = fresh.ball2.x;
    state.ball2.y = fresh.ball2.y;
    state.ball2.vx = fresh.ball2.vx;
    state.ball2.vy = fresh.ball2.vy;

    hideEndScreen();

    updateObstacleAttrs();
    updateBallAttrs(0);
  }

  playAgainBtn.addEventListener('click', () => { resetGame(); });

  function triggerGameOver(currentElapsedMs: number, win: boolean): void {
    frozenScore = Math.floor(currentElapsedMs / 1000);
    score = frozenScore;
    gameOver = true;
    isWin = win;
    state.ball.active = false;
    state.ball2.active = false;
    if (respawnTimer !== null) { clearTimeout(respawnTimer); respawnTimer = null; }
    if (win) launchFireworks();
    showEndScreen(win);
  }

  function computeObstacleCount(elapsedMs: number): number {
    if (elapsedMs >= 90_000) return 3;
    if (elapsedMs >= 60_000) return 2;
    if (elapsedMs >= 30_000) return 1;
    return 0;
  }

  // ─── Game loop ─────────────────────────────────────────────────────────────

  function gameLoop(rafTimestamp: number): void {
    // Delta time in ms
    const dt = lastFrameTime !== null ? rafTimestamp - lastFrameTime : FRAME_MS;
    lastFrameTime = rafTimestamp;

    const currentElapsed = elapsedMsOverride !== null
      ? elapsedMsOverride
      : (performance.now() - gameStartTime);

    if (gameOver) {
      pressedKeys.clear();
      draw(currentElapsed);
      requestAnimationFrame(gameLoop);
      return;
    }

    timer++;
    score = Math.floor(currentElapsed / 1000);

    // J-11: 2-minute win check
    if (currentElapsed >= 120_000) {
      let livesLostThisTick = 0;
      if (state.ball.active && state.ball.y - state.ball.radius > state.canvasHeight) livesLostThisTick++;
      if (state.ball2.active && state.ball2.y - state.ball2.radius > state.canvasHeight) livesLostThisTick++;
      const livesAfterDrain = Math.max(0, state.lives - livesLostThisTick);
      if (livesAfterDrain <= 0 && livesLostThisTick > 0) {
        state.lives = 0;
        state.ball.active = false;
        state.ball2.active = false;
        triggerGameOver(currentElapsed, false);
      } else {
        state.lives = livesAfterDrain;
        triggerGameOver(currentElapsed, true);
      }
      draw(currentElapsed);
      requestAnimationFrame(gameLoop);
      return;
    }

    // Obstacle count
    activeObstacleCount = computeObstacleCount(currentElapsed);

    // ─── J-18: Speed ramp by elapsed time ──────────────────────────────────
    const targetLevel = rampLevel(currentElapsed);

    if (!initialSpeedSeeded) {
      // Set initial speed for ball (regardless of what createInitialState set)
      const targetVy = speedForLevel(0); // BASE_SPEED_PER_FRAME
      if (state.ball.active) {
        // Keep direction, just set |vy| = targetVy, adjust vx proportionally
        const curSpeed = Math.sqrt(state.ball.vx * state.ball.vx + state.ball.vy * state.ball.vy);
        if (curSpeed > 0) {
          // Scale so that |vy| = targetVy
          state.ball.vx = state.ball.vx * (targetVy / Math.abs(state.ball.vy !== 0 ? state.ball.vy : curSpeed));
          state.ball.vy = state.ball.vy > 0 ? targetVy : -targetVy;
        } else {
          state.ball.vx = 0;
          state.ball.vy = targetVy;
        }
      }
      initialSpeedSeeded = true;
      currentRampLevel = targetLevel;
    } else if (targetLevel !== currentRampLevel) {
      // Advance one level at a time
      const newLevel = targetLevel;
      const speedDelta = (newLevel - currentRampLevel) * SPEED_STEP;
      // Apply to both balls: add speedDelta to |vy|, preserve sign and vx
      if (state.ball.active) {
        const sign = state.ball.vy >= 0 ? 1 : -1;
        state.ball.vy = sign * (Math.abs(state.ball.vy) + speedDelta);
      }
      if (state.ball2.active) {
        const sign2 = state.ball2.vy >= 0 ? 1 : -1;
        state.ball2.vy = sign2 * (Math.abs(state.ball2.vy) + speedDelta);
      }
      currentRampLevel = newLevel;
    }
    // ────────────────────────────────────────────────────────────────────────

    moveByKeys(dt);
    moveComputerBumper(state);

    if (state.ball.active) {
      updateBall(state.ball, dt, currentElapsed);
    }

    let livesLostThisTick = 0;
    if (state.ball.active && state.ball.y - state.ball.radius > state.canvasHeight) {
      // J-18: record the vertical speed at moment of loss (after ramp applied)
      lostVy = Math.abs(state.ball.vy);
      lostSpeed = Math.sqrt(state.ball.vx * state.ball.vx + state.ball.vy * state.ball.vy);
      state.ball.active = false;
      livesLostThisTick++;
    }

    if (state.ball2.active) {
      updateBall(state.ball2, dt, currentElapsed);
    }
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
          // J-18: use the vertical speed at the time of loss
          const capturedVy = lostVy > 0 ? lostVy : speedForLevel(currentRampLevel);
          respawnTimer = setTimeout(() => {
            respawnTimer = null;
            if (!gameOver) {
              spawnBall(capturedVy);
            }
          }, 1000);
        }
      }
    }

    draw(currentElapsed);
    requestAnimationFrame(gameLoop);
  }

  updateObstacleAttrs();
  draw(0);
  requestAnimationFrame(gameLoop);

  // J-23: the key events only record which keys are down; the game loop moves the bumper,
  // so the computer's repeated keydown events change nothing.
  window.addEventListener('keydown', (e: KeyboardEvent) => {
    if (!LEFT_KEYS.includes(e.code) && !RIGHT_KEYS.includes(e.code)) return;
    if (!e.repeat) pressedKeys.add(e.code);
    heldKeys.add(e.code);
  });
  window.addEventListener('keyup', (e: KeyboardEvent) => {
    heldKeys.delete(e.code);
  });
  // A key let go while the window is not in front sends no keyup
  window.addEventListener('blur', () => {
    heldKeys.clear();
    pressedKeys.clear();
  });

  let touchStartX: number | null = null;
  canvas.addEventListener('touchstart', (e: TouchEvent) => {
    e.preventDefault();
    if (gameOver) return;
    if (e.changedTouches.length > 0) touchStartX = e.changedTouches[0].clientX;
  }, { passive: false });
  canvas.addEventListener('touchmove', (e: TouchEvent) => {
    e.preventDefault();
    if (gameOver) return;
    if (touchStartX === null || e.changedTouches.length === 0) return;
    const currentX = e.changedTouches[0].clientX;
    // J-22: the finger moves in screen pixels, the bumper in court units
    const shownWidth = canvas.getBoundingClientRect().width;
    const scale = shownWidth > 0 ? state.canvasWidth / shownWidth : 1;
    const delta = (currentX - touchStartX) * scale;
    touchStartX = currentX;
    state.playerBumper.x = Math.max(0, Math.min(
      state.canvasWidth - state.playerBumper.width,
      state.playerBumper.x + delta
    ));
  }, { passive: false });
  canvas.addEventListener('touchend', (_e: TouchEvent) => { touchStartX = null; });

  void respawnTimer;
  void frozenScore;
  void lostSpeed;
}
