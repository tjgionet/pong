// Tests for J-18: Ball vertical speed is normalised to wall-clock time (frames-per-second independence).
//
// Contract: the game exposes on the canvas element:
//   data-ball-vy         — velocity of ball 1, distance in pixels per 1/60 s (a "frame unit" at 60 fps)
//   data-ball2-vy        — velocity of ball 2, same units
//   data-ball-active     — 'true' | 'false'
//   data-ball2-active    — 'true' | 'false'
//   data-ball-y          — ball 1 centre y (canvas pixels)
//   data-ball2-y         — ball 2 centre y (canvas pixels)
//   data-canvas-h        — canvas height (canvas pixels)
//   data-canvas-w        — canvas width  (canvas pixels)
//   data-game-over       — 'true' | 'false'
//   data-game-elapsed-ms — elapsed ms as seen by the game loop
//   data-lives           — remaining lives
//
// window.__test_setElapsedMs(ms: number)  — overrides elapsed time
// window.__test_teleportBall(x, y, vx, vy)
// window.__test_setSecondBall(x, y, vx, vy)
// window.__test_drainBall()               — drain primary ball
//
// The "frame unit" used throughout: data-ball-vy is pixels per (1/60 s).
// At 60 fps one frame = 16.667 ms. At 90 fps one frame ≈ 11.11 ms. Etc.
// The normalised vertical speed is what data-ball-vy reports.
//
// Top-to-bottom crossing time:
//   canvasHeight / (vy_per_frame × 60)  seconds.
// At start (ramp level 0) this must be in [2.7, 3.3] s on every screen refresh rate.
//
// Speed ramp: multiplier = 1 + level * 0.2, levels at 20/40/60/80/100 s.
// After 100 s multiplier = 2.0 → speed is between 1.9 and 2.1 times start.

import { test, expect, type Page } from '@playwright/test';

// ─── shared helpers ─────────────────────────────────────────────────────────

async function waitForCanvas(page: Page): Promise<void> {
  await expect(page.locator('canvas').first()).toHaveAttribute(
    'data-ball-active', /true|false/, { timeout: 10_000 }
  );
  await expect(page.locator('canvas').first()).toHaveAttribute(
    'data-ball-vy', /^-?\d/, { timeout: 10_000 }
  );
}

async function readCanvasAttrs(page: Page): Promise<{
  ballVy: number; ball2Vy: number; ballY: number; ball2Y: number;
  ballActive: boolean; ball2Active: boolean; canvasH: number; canvasW: number;
  elapsedMs: number;
}> {
  return page.evaluate(() => {
    const c = document.querySelector('canvas') as HTMLCanvasElement;
    if (!c) throw new Error('no canvas');
    return {
      ballVy:      Number(c.getAttribute('data-ball-vy')),
      ball2Vy:     Number(c.getAttribute('data-ball2-vy') ?? '0'),
      ballY:       Number(c.getAttribute('data-ball-y')),
      ball2Y:      Number(c.getAttribute('data-ball2-y') ?? '9999'),
      ballActive:  c.getAttribute('data-ball-active') === 'true',
      ball2Active: c.getAttribute('data-ball2-active') === 'true',
      canvasH:     Number(c.getAttribute('data-canvas-h')),
      canvasW:     Number(c.getAttribute('data-canvas-w')),
      elapsedMs:   Number(c.getAttribute('data-game-elapsed-ms') ?? '0'),
    };
  });
}

async function setElapsedMs(page: Page, ms: number): Promise<void> {
  await page.evaluate((ms: number) => {
    const fn = (window as unknown as Record<string, unknown>)['__test_setElapsedMs'] as
      ((ms: number) => void) | undefined;
    if (!fn) throw new Error('__test_setElapsedMs not found');
    fn(ms);
  }, ms);
}

async function waitForElapsedMs(page: Page, targetMs: number, timeout = 6_000): Promise<void> {
  await page.waitForFunction(
    (expected: number) => {
      const c = document.querySelector('canvas') as HTMLCanvasElement | null;
      if (!c) return false;
      return Math.abs(Number(c.getAttribute('data-game-elapsed-ms') ?? '-1') - expected) <= 200;
    },
    targetMs,
    { timeout }
  );
}

async function teleportBall(page: Page, x: number, y: number, vx: number, vy: number): Promise<void> {
  await page.evaluate(
    ([bx, by, bvx, bvy]: number[]) => {
      const fn = (window as unknown as Record<string, unknown>)['__test_teleportBall'] as
        | ((a: number, b: number, c: number, d: number) => void)
        | undefined;
      if (!fn) throw new Error('__test_teleportBall not found');
      fn(bx, by, bvx, bvy);
    },
    [x, y, vx, vy] as number[]
  );
}

async function setSecondBall(page: Page, x: number, y: number, vx: number, vy: number): Promise<void> {
  await page.evaluate(
    ([bx, by, bvx, bvy]: number[]) => {
      const fn = (window as unknown as Record<string, unknown>)['__test_setSecondBall'] as
        | ((a: number, b: number, c: number, d: number) => void)
        | undefined;
      if (!fn) throw new Error('__test_setSecondBall not found');
      fn(bx, by, bvx, bvy);
    },
    [x, y, vx, vy] as number[]
  );
}

/**
 * Drive the game loop at a synthetic frame rate and measure how many
 * simulated milliseconds it takes for the ball to travel from y=startY to
 * y >= canvasH - 5. Returns simulated ms.
 */
async function measureCrossingTime(
  page: Page,
  hz: number,
  startY: number,
  canvasH: number,
  canvasW: number
): Promise<number> {
  return page.evaluate(
    ([h, w, sy, frameHz]: number[]): Promise<number> =>
      new Promise((resolve, reject) => {
        const c = document.querySelector('canvas') as HTMLCanvasElement | null;
        if (!c) return reject(new Error('no canvas'));

        const frameDt = 1000 / frameHz;

        // Reset elapsed to 0 so speed ramp is at starting level
        const setElapsed = (window as unknown as Record<string, unknown>)['__test_setElapsedMs'] as
          ((ms: number) => void) | undefined;
        if (setElapsed) setElapsed(0);

        const teleport = (window as unknown as Record<string, unknown>)['__test_teleportBall'] as
          ((x: number, y: number, vx: number, vy: number) => void) | undefined;
        if (!teleport) return reject(new Error('__test_teleportBall not found'));

        // Patch performance.now to return controlled time
        const realPerfNow = performance.now.bind(performance);
        let simNow = realPerfNow();
        (window.performance as unknown as Record<string, unknown>)['now'] = () => simNow;

        let pendingCallback: FrameRequestCallback | null = null;
        const realRaf = window.requestAnimationFrame.bind(window);
        (window as unknown as Record<string, unknown>)['requestAnimationFrame'] =
          (cb: FrameRequestCallback) => { pendingCallback = cb; return 0; };

        const startSimNow = simNow;

        realRaf(() => {
          // Place ball going straight down from startY
          teleport(w / 2, sy, 0, 0);
          // vy=0 means the ramp will set actual speed on first tick

          let totalFrames = 0;
          const MAX_FRAMES = 50_000;

          function driveFrame() {
            if (++totalFrames > MAX_FRAMES) {
              (window.performance as unknown as Record<string, unknown>)['now'] = realPerfNow;
              (window as unknown as Record<string, unknown>)['requestAnimationFrame'] = window.requestAnimationFrame.bind(window);
              return reject(new Error(`Ball did not cross height within ${MAX_FRAMES} frames at ${frameHz} Hz`));
            }

            simNow += frameDt;
            const cb = pendingCallback;
            pendingCallback = null;
            if (cb) cb(simNow);

            const y = Number(c!.getAttribute('data-ball-y'));
            const active = c!.getAttribute('data-ball-active') === 'true';

            if (!active || y >= h - 5) {
              const elapsed = simNow - startSimNow;
              (window.performance as unknown as Record<string, unknown>)['now'] = realPerfNow;
              (window as unknown as Record<string, unknown>)['requestAnimationFrame'] = window.requestAnimationFrame.bind(window);
              resolve(elapsed);
              return;
            }

            driveFrame();
          }

          driveFrame();
        });
      }),
    [canvasH, canvasW, startY, hz] as number[]
  );
}

async function drainBall(page: Page, currentLives: number): Promise<void> {
  const targetLives = Math.max(0, currentLives - 1);
  await page.evaluate(() => {
    const fn = (window as unknown as Record<string, unknown>)['__test_drainBall'] as (() => void) | undefined;
    if (!fn) throw new Error('__test_drainBall not found');
    fn();
  });
  const canvas = page.locator('canvas').first();
  if (targetLives === 0) {
    await expect(canvas).toHaveAttribute('data-game-over', 'true', { timeout: 5_000 });
  } else {
    await expect(canvas).toHaveAttribute('data-lives', String(targetLives), { timeout: 5_000 });
  }
}

function playAgainLocator(page: Page) {
  return page.getByRole('button', { name: /play again/i }).first();
}

// ─── J-18#1, #2, #3: same crossing time at 60, 90, 120 Hz ───────────────────

test('a ball going straight down takes the same time to cross top-to-bottom at 60 Hz [J-18#1]', async ({ page }) => {
  await page.goto('/');
  await waitForCanvas(page);

  const { canvasH, canvasW } = await readCanvasAttrs(page);
  const startY = 10;

  const ms60 = await measureCrossingTime(page, 60, startY, canvasH, canvasW);
  await page.screenshot({ path: 'test-results/J-18-crossing-60hz.png' });

  expect(ms60, `Crossing time at 60 Hz (${ms60.toFixed(0)} ms) must be between 2700 and 3300 ms [J-18#1]`
  ).toBeGreaterThanOrEqual(2700);
  expect(ms60, `Crossing time at 60 Hz (${ms60.toFixed(0)} ms) must be between 2700 and 3300 ms [J-18#1]`
  ).toBeLessThanOrEqual(3300);
});

test('a ball going straight down takes the same time to cross top-to-bottom at 90 Hz [J-18#2]', async ({ page }) => {
  await page.goto('/');
  await waitForCanvas(page);

  const { canvasH, canvasW } = await readCanvasAttrs(page);
  const startY = 10;

  const ms90 = await measureCrossingTime(page, 90, startY, canvasH, canvasW);
  await page.screenshot({ path: 'test-results/J-18-crossing-90hz.png' });

  expect(ms90, `Crossing time at 90 Hz (${ms90.toFixed(0)} ms) must be between 2700 and 3300 ms [J-18#2]`
  ).toBeGreaterThanOrEqual(2700);
  expect(ms90, `Crossing time at 90 Hz (${ms90.toFixed(0)} ms) must be between 2700 and 3300 ms [J-18#2]`
  ).toBeLessThanOrEqual(3300);
});

test('a ball going straight down takes the same time to cross top-to-bottom at 120 Hz [J-18#3]', async ({ page }) => {
  await page.goto('/');
  await waitForCanvas(page);

  const { canvasH, canvasW } = await readCanvasAttrs(page);
  const startY = 10;

  const ms120 = await measureCrossingTime(page, 120, startY, canvasH, canvasW);
  await page.screenshot({ path: 'test-results/J-18-crossing-120hz.png' });

  expect(ms120, `Crossing time at 120 Hz (${ms120.toFixed(0)} ms) must be between 2700 and 3300 ms [J-18#3]`
  ).toBeGreaterThanOrEqual(2700);
  expect(ms120, `Crossing time at 120 Hz (${ms120.toFixed(0)} ms) must be between 2700 and 3300 ms [J-18#3]`
  ).toBeLessThanOrEqual(3300);
});

// ─── J-18#4 to #7: same crossing time at angles vs straight down ─────────────
//
// The vertical component of speed decides crossing time regardless of angle.
// If |vy| is constant, the crossing time is the same at every angle.
// We use the synthetic-rAF driver but inject the ball at the given angle.
// We compare the angled crossing time against the straight-down crossing time
// (measured with the same Hz, same ramp level).

async function measureCrossingAtAngle(
  page: Page,
  angleDeg: number,
  startY: number,
  canvasH: number,
  canvasW: number
): Promise<number> {
  return page.evaluate(
    ([h, w, sy, angle]: number[]): Promise<number> =>
      new Promise((resolve, reject) => {
        const c = document.querySelector('canvas') as HTMLCanvasElement | null;
        if (!c) return reject(new Error('no canvas'));

        const HZ = 60;
        const frameDt = 1000 / HZ;

        const setElapsed = (window as unknown as Record<string, unknown>)['__test_setElapsedMs'] as
          ((ms: number) => void) | undefined;
        if (setElapsed) setElapsed(0);

        const teleport = (window as unknown as Record<string, unknown>)['__test_teleportBall'] as
          ((x: number, y: number, vx: number, vy: number) => void) | undefined;
        if (!teleport) return reject(new Error('__test_teleportBall not found'));

        const realPerfNow = performance.now.bind(performance);
        let simNow = realPerfNow();
        (window.performance as unknown as Record<string, unknown>)['now'] = () => simNow;

        let pendingCallback: FrameRequestCallback | null = null;
        const realRaf = window.requestAnimationFrame.bind(window);
        (window as unknown as Record<string, unknown>)['requestAnimationFrame'] =
          (cb: FrameRequestCallback) => { pendingCallback = cb; return 0; };

        const startSimNow = simNow;

        realRaf(() => {
          // We first run one tick with vy=0 so the ramp sets the base speed,
          // then teleport again with the angled velocity.
          teleport(w / 2, sy, 0, 0);

          // Drive one frame to let the ramp initialise
          simNow += frameDt;
          const initCb = pendingCallback;
          pendingCallback = null;
          if (initCb) initCb(simNow);

          // Now read the vy that the ramp set
          const baseVy = Math.abs(Number(c!.getAttribute('data-ball-vy')));
          if (baseVy <= 0) {
            (window.performance as unknown as Record<string, unknown>)['now'] = realPerfNow;
            (window as unknown as Record<string, unknown>)['requestAnimationFrame'] = window.requestAnimationFrame.bind(window);
            return reject(new Error('baseVy is 0 after ramp init'));
          }

          // Set the ball at the given angle: vx = baseVy * tan(angle), vy = baseVy
          const angleRad = angle * Math.PI / 180;
          const newVx = baseVy * Math.sin(angleRad);
          const newVy = baseVy; // same magnitude vertical component
          teleport(w / 2, sy, newVx, newVy);

          // Reset sim time so we measure from now
          const crossStartSim = simNow;

          let frames = 0;
          const MAX_FRAMES = 50_000;

          function driveFrame() {
            if (++frames > MAX_FRAMES) {
              (window.performance as unknown as Record<string, unknown>)['now'] = realPerfNow;
              (window as unknown as Record<string, unknown>)['requestAnimationFrame'] = window.requestAnimationFrame.bind(window);
              return reject(new Error(`Ball did not cross within ${MAX_FRAMES} frames at angle ${angle}°`));
            }

            simNow += frameDt;
            const cb = pendingCallback;
            pendingCallback = null;
            if (cb) cb(simNow);

            const y = Number(c!.getAttribute('data-ball-y'));
            const active = c!.getAttribute('data-ball-active') === 'true';

            if (!active || y >= h - 5) {
              const elapsed = simNow - crossStartSim;
              (window.performance as unknown as Record<string, unknown>)['now'] = realPerfNow;
              (window as unknown as Record<string, unknown>)['requestAnimationFrame'] = window.requestAnimationFrame.bind(window);
              resolve(elapsed);
              return;
            }

            driveFrame();
          }

          driveFrame();
        });
      }),
    [canvasH, canvasW, startY, angleDeg] as number[]
  );
}

test('a ball at 35° left takes the same time top-to-bottom as straight down [J-18#4]', async ({ page }) => {
  await page.goto('/');
  await waitForCanvas(page);
  const { canvasH, canvasW } = await readCanvasAttrs(page);
  const startY = 10;

  const straightMs = await measureCrossingAtAngle(page, 0, startY, canvasH, canvasW);
  await page.goto('/');
  await waitForCanvas(page);
  const angledMs = await measureCrossingAtAngle(page, -35, startY, canvasH, canvasW);

  await page.screenshot({ path: 'test-results/J-18-crossing-35left.png' });

  const tolerance = 0.15; // 15%
  expect(
    Math.abs(angledMs - straightMs) / straightMs,
    `35° left crossing (${angledMs.toFixed(0)} ms) must match straight down (${straightMs.toFixed(0)} ms) within 15% [J-18#4]`
  ).toBeLessThanOrEqual(tolerance);
});

test('a ball at 35° right takes the same time top-to-bottom as straight down [J-18#5]', async ({ page }) => {
  await page.goto('/');
  await waitForCanvas(page);
  const { canvasH, canvasW } = await readCanvasAttrs(page);
  const startY = 10;

  const straightMs = await measureCrossingAtAngle(page, 0, startY, canvasH, canvasW);
  await page.goto('/');
  await waitForCanvas(page);
  const angledMs = await measureCrossingAtAngle(page, 35, startY, canvasH, canvasW);

  await page.screenshot({ path: 'test-results/J-18-crossing-35right.png' });

  const tolerance = 0.15;
  expect(
    Math.abs(angledMs - straightMs) / straightMs,
    `35° right crossing (${angledMs.toFixed(0)} ms) must match straight down (${straightMs.toFixed(0)} ms) within 15% [J-18#5]`
  ).toBeLessThanOrEqual(tolerance);
});

test('a ball at 70° left takes the same time top-to-bottom as straight down [J-18#6]', async ({ page }) => {
  await page.goto('/');
  await waitForCanvas(page);
  const { canvasH, canvasW } = await readCanvasAttrs(page);
  const startY = 10;

  const straightMs = await measureCrossingAtAngle(page, 0, startY, canvasH, canvasW);
  await page.goto('/');
  await waitForCanvas(page);
  const angledMs = await measureCrossingAtAngle(page, -70, startY, canvasH, canvasW);

  await page.screenshot({ path: 'test-results/J-18-crossing-70left.png' });

  const tolerance = 0.15;
  expect(
    Math.abs(angledMs - straightMs) / straightMs,
    `70° left crossing (${angledMs.toFixed(0)} ms) must match straight down (${straightMs.toFixed(0)} ms) within 15% [J-18#6]`
  ).toBeLessThanOrEqual(tolerance);
});

test('a ball at 70° right takes the same time top-to-bottom as straight down [J-18#7]', async ({ page }) => {
  await page.goto('/');
  await waitForCanvas(page);
  const { canvasH, canvasW } = await readCanvasAttrs(page);
  const startY = 10;

  const straightMs = await measureCrossingAtAngle(page, 0, startY, canvasH, canvasW);
  await page.goto('/');
  await waitForCanvas(page);
  const angledMs = await measureCrossingAtAngle(page, 70, startY, canvasH, canvasW);

  await page.screenshot({ path: 'test-results/J-18-crossing-70right.png' });

  const tolerance = 0.15;
  expect(
    Math.abs(angledMs - straightMs) / straightMs,
    `70° right crossing (${angledMs.toFixed(0)} ms) must match straight down (${straightMs.toFixed(0)} ms) within 15% [J-18#7]`
  ).toBeLessThanOrEqual(tolerance);
});

// ─── J-18#8: at game start, normalised vy produces 2.7–3.3 s crossing ────────
// data-ball-vy is pixels per 1/60 s. Crossing time = canvasH / (vy × 60) seconds.

test('at game start normalised vertical speed produces a 2.7-to-3.3 second top-to-bottom crossing time on every screen [J-18#8]', async ({ page }) => {
  await page.goto('/');
  await waitForCanvas(page);

  // Let the first game-loop tick run so the ramp seeds the speed
  await page.waitForFunction(
    () => {
      const c = document.querySelector('canvas') as HTMLCanvasElement | null;
      if (!c) return false;
      const vy = Math.abs(Number(c.getAttribute('data-ball-vy') ?? '0'));
      return vy > 0;
    },
    { timeout: 5_000 }
  );

  const { ballVy, canvasH } = await readCanvasAttrs(page);
  await page.screenshot({ path: 'test-results/J-18-start-vy.png' });

  // vy is in pixels per frame (1/60 s). Crossing time in seconds:
  const absVy = Math.abs(ballVy);
  expect(absVy, 'data-ball-vy at game start must be > 0 [J-18#8]').toBeGreaterThan(0);

  const crossingTimeSec = canvasH / (absVy * 60);
  expect(
    crossingTimeSec,
    `Normalised vy=${absVy.toFixed(4)} px/frame → crossing time=${crossingTimeSec.toFixed(3)} s must be in [2.7, 3.3] s [J-18#8]`
  ).toBeGreaterThanOrEqual(2.7);
  expect(
    crossingTimeSec,
    `Normalised vy=${absVy.toFixed(4)} px/frame → crossing time=${crossingTimeSec.toFixed(3)} s must be in [2.7, 3.3] s [J-18#8]`
  ).toBeLessThanOrEqual(3.3);
});

// ─── J-18#9: speed ramp fires at 20/40/60/80/100 s, stable between ───────────

test('ball vertical speed goes up at 20, 40, 60, 80, 100 s and does not change between those moments [J-18#9]', async ({ page }) => {
  await page.goto('/');
  await waitForCanvas(page);

  const thresholds = [20_000, 40_000, 60_000, 80_000, 100_000];
  const sampleMs = [
    500,
    ...thresholds.flatMap(t => [t - 500, t + 500]),
    119_000,
  ];

  const speedAt: Record<number, number> = {};

  for (const ms of sampleMs) {
    await setElapsedMs(page, ms);
    await waitForElapsedMs(page, ms);
    // extra wait for the ramp to process
    await page.waitForFunction(
      (expected: number) => {
        const c = document.querySelector('canvas') as HTMLCanvasElement | null;
        return c !== null &&
          Math.abs(Number(c.getAttribute('data-game-elapsed-ms') ?? '-1') - expected) <= 200;
      },
      ms,
      { timeout: 5_000 }
    );
    const { ballVy } = await readCanvasAttrs(page);
    speedAt[ms] = Math.abs(ballVy);
  }

  await page.screenshot({ path: 'test-results/J-18-ramp-samples.png' });

  // 1. Speed increases at each threshold
  for (const t of thresholds) {
    const before = speedAt[t - 500];
    const after = speedAt[t + 500];
    expect(
      after,
      `|vy| must increase at ${t / 1000}s: before=${before.toFixed(4)} after=${after.toFixed(4)} [J-18#9]`
    ).toBeGreaterThan(before * 1.001);
  }

  // 2. Speed is stable between thresholds
  const betweenPairs: [number, number][] = [
    [500, thresholds[0] - 500],
    [thresholds[0] + 500, thresholds[1] - 500],
    [thresholds[1] + 500, thresholds[2] - 500],
    [thresholds[2] + 500, thresholds[3] - 500],
    [thresholds[3] + 500, thresholds[4] - 500],
    [thresholds[4] + 500, 119_000],
  ];
  for (const [t1, t2] of betweenPairs) {
    const s1 = speedAt[t1];
    const s2 = speedAt[t2];
    if (s1 === undefined || s2 === undefined) continue;
    expect(
      Math.abs(s2 - s1),
      `|vy| must not change between ${t1 / 1000}s and ${t2 / 1000}s: ${s1.toFixed(4)} vs ${s2.toFixed(4)} [J-18#9]`
    ).toBeLessThanOrEqual(s1 * 0.01 + 0.0001);
  }
});

// ─── J-18#10: each speed step is equal; after 100 s speed is 1.9–2.1× start ─

test('each speed step is the same increment and after 100 s speed is between 1.9 and 2.1 times the start speed [J-18#10]', async ({ page }) => {
  await page.goto('/');
  await waitForCanvas(page);

  const thresholds = [20_000, 40_000, 60_000, 80_000, 100_000];
  const samplePoints = [500, ...thresholds.map(t => t + 500)];
  const speeds: number[] = [];

  for (const ms of samplePoints) {
    await setElapsedMs(page, ms);
    await waitForElapsedMs(page, ms);
    await page.waitForFunction(
      (expected: number) => {
        const c = document.querySelector('canvas') as HTMLCanvasElement | null;
        return c !== null &&
          Math.abs(Number(c.getAttribute('data-game-elapsed-ms') ?? '-1') - expected) <= 200;
      },
      ms,
      { timeout: 5_000 }
    );
    const { ballVy } = await readCanvasAttrs(page);
    speeds.push(Math.abs(ballVy));
  }

  await page.screenshot({ path: 'test-results/J-18-speed-steps.png' });

  const baseline = speeds[0];
  expect(baseline, 'Baseline speed must be > 0 [J-18#10]').toBeGreaterThan(0);

  const increments = speeds.slice(1).map((s, i) => s - speeds[i]);

  // All increments positive
  for (let i = 0; i < increments.length; i++) {
    expect(
      increments[i],
      `Step ${i + 1} increment must be positive [J-18#10]`
    ).toBeGreaterThan(0);
  }

  // All increments equal (within 1%)
  const avg = increments.reduce((a, b) => a + b, 0) / increments.length;
  for (let i = 0; i < increments.length; i++) {
    expect(
      Math.abs(increments[i] - avg) / avg,
      `Step ${i + 1} increment ${increments[i].toFixed(4)} must equal avg ${avg.toFixed(4)} within 1% [J-18#10]`
    ).toBeLessThanOrEqual(0.01);
  }

  // After 100 s speed is 1.9–2.1× start
  const speedAt100s = speeds[speeds.length - 1];
  const ratio = speedAt100s / baseline;
  expect(
    ratio,
    `After 100 s speed ratio=${ratio.toFixed(3)} must be in [1.9, 2.1] [J-18#10]`
  ).toBeGreaterThanOrEqual(1.9);
  expect(
    ratio,
    `After 100 s speed ratio=${ratio.toFixed(3)} must be in [1.9, 2.1] [J-18#10]`
  ).toBeLessThanOrEqual(2.1);
});

// ─── J-18#11: bounce off player bumper preserves |vy| ────────────────────────

test('a ball that bounces off the player bumper has the same vertical speed after the bounce as before it [J-18#11]', async ({ page }) => {
  await page.goto('/');
  await waitForCanvas(page);

  // Wait for initial speed to be set
  await page.waitForFunction(
    () => Math.abs(Number((document.querySelector('canvas') as HTMLCanvasElement | null)
      ?.getAttribute('data-ball-vy') ?? '0')) > 0,
    { timeout: 5_000 }
  );

  // Place ball just above the player bumper, moving straight down
  const attrs = await page.evaluate(() => {
    const c = document.querySelector('canvas') as HTMLCanvasElement;
    if (!c) throw new Error('no canvas');
    return {
      playerBumperY: Number(c.getAttribute('data-player-bumper-y')),
      playerBumperX: Number(c.getAttribute('data-player-bumper-x')),
      playerBumperW: Number(c.getAttribute('data-player-bumper-w')),
      ballRadius: 8,
      vy: Math.abs(Number(c.getAttribute('data-ball-vy'))),
    };
  });

  const bumperCentreX = attrs.playerBumperX + attrs.playerBumperW / 2;
  const ballY = attrs.playerBumperY - attrs.ballRadius - 2;

  // Teleport ball moving straight down toward the centre of the player bumper
  await teleportBall(page, bumperCentreX, ballY, 0, attrs.vy);

  // Record |vy| just before the bounce (what we just set)
  const vyBefore = attrs.vy;

  // Wait for the ball to bounce (vy flips to negative = moving upward)
  await page.waitForFunction(
    () => {
      const c = document.querySelector('canvas') as HTMLCanvasElement | null;
      if (!c) return false;
      const vy = Number(c.getAttribute('data-ball-vy'));
      return vy < 0; // bounced upward
    },
    { timeout: 5_000 }
  );

  const { ballVy } = await readCanvasAttrs(page);
  const vyAfter = Math.abs(ballVy);

  await page.screenshot({ path: 'test-results/J-18-player-bumper-bounce.png' });

  expect(
    Math.abs(vyAfter - vyBefore) / vyBefore,
    `|vy| before player-bumper bounce=${vyBefore.toFixed(4)}, after=${vyAfter.toFixed(4)}: must match within 1% [J-18#11]`
  ).toBeLessThanOrEqual(0.01);
});

// ─── J-18#12: bounce off computer bumper at any angle preserves |vy| ─────────

test('a ball that bounces off the computer bumper at any angle up to 70° has the same vertical speed after the bounce as before it [J-18#12]', async ({ page }) => {
  await page.goto('/');
  await waitForCanvas(page);

  await page.waitForFunction(
    () => Math.abs(Number((document.querySelector('canvas') as HTMLCanvasElement | null)
      ?.getAttribute('data-ball-vy') ?? '0')) > 0,
    { timeout: 5_000 }
  );

  const angles = [0, 35, -35, 70, -70];

  for (const angleDeg of angles) {
    // Fresh page for each angle to avoid state accumulation
    await page.goto('/');
    await waitForCanvas(page);

    const compAttrs = await page.evaluate(() => {
      const c = document.querySelector('canvas') as HTMLCanvasElement;
      if (!c) throw new Error('no canvas');
      return {
        bumperY:  Number(c.getAttribute('data-computer-bumper-y')),
        bumperH:  Number(c.getAttribute('data-computer-bumper-h')),
        bumperX:  Number(c.getAttribute('data-computer-bumper-x')),
        bumperW:  Number(c.getAttribute('data-computer-bumper-w')),
        baseVy:   Math.abs(Number(c.getAttribute('data-ball-vy'))),
      };
    });

    // If baseVy is 0, wait a tick
    let baseVy = compAttrs.baseVy;
    if (baseVy === 0) {
      await page.waitForFunction(
        () => Math.abs(Number((document.querySelector('canvas') as HTMLCanvasElement | null)
          ?.getAttribute('data-ball-vy') ?? '0')) > 0,
        { timeout: 3_000 }
      );
      baseVy = Math.abs((await readCanvasAttrs(page)).ballVy);
    }

    const bumperCentreX = compAttrs.bumperX + compAttrs.bumperW / 2;
    const ballY = compAttrs.bumperY + compAttrs.bumperH + 8 + 2; // just below computer bumper
    const angleRad = angleDeg * Math.PI / 180;
    const vx = baseVy * Math.sin(angleRad);
    // vy is negative (moving upward toward computer bumper)
    const vy = -baseVy;

    await teleportBall(page, bumperCentreX, ballY, vx, vy);

    // Wait for vy to become positive (bounced downward)
    await page.waitForFunction(
      () => {
        const c = document.querySelector('canvas') as HTMLCanvasElement | null;
        if (!c) return false;
        return Number(c.getAttribute('data-ball-vy')) > 0;
      },
      { timeout: 5_000 }
    );

    const { ballVy } = await readCanvasAttrs(page);
    const vyAfter = Math.abs(ballVy);

    await page.screenshot({ path: `test-results/J-18-computer-bumper-bounce-${angleDeg}deg.png` });

    expect(
      Math.abs(vyAfter - baseVy) / baseVy,
      `Computer-bumper bounce at ${angleDeg}°: |vy| before=${baseVy.toFixed(4)}, after=${vyAfter.toFixed(4)} — must match within 1% [J-18#12]`
    ).toBeLessThanOrEqual(0.01);
  }
});

// ─── J-18#13: obstacle hit preserves |vy| ────────────────────────────────────

test('a ball that hits an obstacle has the same vertical speed after the hit as before it [J-18#13]', async ({ page }) => {
  await page.goto('/');
  await waitForCanvas(page);

  // Enable obstacles by advancing to 30 s
  await setElapsedMs(page, 30_000);
  await waitForElapsedMs(page, 30_000);

  // Wait for at least one obstacle
  await page.waitForFunction(
    () => Number((document.querySelector('canvas') as HTMLCanvasElement | null)
      ?.getAttribute('data-obstacle-count') ?? '0') >= 1,
    { timeout: 5_000 }
  );

  const obsAttrs = await page.evaluate(() => {
    const c = document.querySelector('canvas') as HTMLCanvasElement;
    if (!c) throw new Error('no canvas');
    return {
      obsX: Number(c.getAttribute('data-obstacle-0-x')),
      obsY: Number(c.getAttribute('data-obstacle-0-y')),
      obsW: Number(c.getAttribute('data-obstacle-0-w')),
      obsH: Number(c.getAttribute('data-obstacle-0-h')),
      ballVy: Math.abs(Number(c.getAttribute('data-ball-vy'))),
    };
  });

  const ballRadius = 8;
  const ballX = obsAttrs.obsX + obsAttrs.obsW / 2;
  const ballY = obsAttrs.obsY - ballRadius - 2; // just above the obstacle
  const vy = obsAttrs.ballVy > 0 ? obsAttrs.ballVy : 3.33;

  const vyBefore = vy;
  await teleportBall(page, ballX, ballY, 0, vy);

  // Wait for the ball to interact with the obstacle (vy changes direction or magnitude changes)
  // We detect the obstacle collision by waiting for the ball's vy sign to change OR
  // y to move away from the obstacle.
  const vyAfterObs = await page.waitForFunction(
    ([oy, oh, br]: number[]) => {
      const c = document.querySelector('canvas') as HTMLCanvasElement | null;
      if (!c) return null;
      const ballY2 = Number(c.getAttribute('data-ball-y'));
      const vy2 = Number(c.getAttribute('data-ball-vy'));
      // Collision happened once ball has moved away from the obstacle area
      if (ballY2 < oy - br - 1 || ballY2 > oy + oh + br + 1) {
        return Math.abs(vy2);
      }
      return null;
    },
    [obsAttrs.obsY, obsAttrs.obsH, ballRadius] as number[],
    { timeout: 5_000 }
  ).then(h => h.jsonValue()).catch(() => null);

  await page.screenshot({ path: 'test-results/J-18-obstacle-hit.png' });

  expect(vyAfterObs, 'Should detect ball after obstacle collision [J-18#13]').not.toBeNull();
  if (vyAfterObs !== null) {
    const vyAfter = vyAfterObs as number;
    expect(
      Math.abs(vyAfter - vyBefore) / vyBefore,
      `Obstacle hit: |vy| before=${vyBefore.toFixed(4)}, after=${vyAfter.toFixed(4)} — must match within 5% [J-18#13]`
    ).toBeLessThanOrEqual(0.05);
  }
});

// ─── J-18#14: on split, each resulting ball has same |vy| as hitting ball ─────

test('when a ball splits into two balls on an obstacle hit each resulting ball has the same vertical speed as the hitting ball had before the hit [J-18#14]', async ({ page }) => {
  await page.goto('/');
  await waitForCanvas(page);

  // Enable split by advancing to 90 s (split threshold)
  await setElapsedMs(page, 91_000);
  await waitForElapsedMs(page, 91_000);

  // Wait for obstacles
  await page.waitForFunction(
    () => Number((document.querySelector('canvas') as HTMLCanvasElement | null)
      ?.getAttribute('data-obstacle-count') ?? '0') >= 3,
    { timeout: 5_000 }
  );

  // We need to trigger a split. Pin Math.random in the page to force split outcome.
  await page.evaluate(() => {
    // For split: outcome = r >= 2/3 when canSplit. Force r = 0.9.
    // Then for ball directions use r = 0.5.
    let callCount = 0;
    (window as unknown as Record<string, unknown>)['__orig_random'] = Math.random;
    Math.random = () => {
      const val = callCount === 0 ? 0.9 : 0.5;
      callCount++;
      return val;
    };
  });

  const obsAttrs = await page.evaluate(() => {
    const c = document.querySelector('canvas') as HTMLCanvasElement;
    if (!c) throw new Error('no canvas');
    return {
      obsX: Number(c.getAttribute('data-obstacle-0-x')),
      obsY: Number(c.getAttribute('data-obstacle-0-y')),
      obsW: Number(c.getAttribute('data-obstacle-0-w')),
      obsH: Number(c.getAttribute('data-obstacle-0-h')),
      ballVy: Math.abs(Number(c.getAttribute('data-ball-vy'))),
    };
  });

  const ballRadius = 8;
  const ballX = obsAttrs.obsX + obsAttrs.obsW / 2;
  const ballY = obsAttrs.obsY - ballRadius - 2;
  const vy = obsAttrs.ballVy > 0 ? obsAttrs.ballVy : 3.33;
  const vyBefore = vy;

  await teleportBall(page, ballX, ballY, 0, vy);

  // Wait for ball2 to become active (split happened)
  await page.waitForFunction(
    () => (document.querySelector('canvas') as HTMLCanvasElement | null)
      ?.getAttribute('data-ball2-active') === 'true',
    { timeout: 8_000 }
  );

  const { ballVy, ball2Vy } = await readCanvasAttrs(page);
  const vy1After = Math.abs(ballVy);
  const vy2After = Math.abs(ball2Vy);

  // Restore Math.random
  await page.evaluate(() => {
    const orig = (window as unknown as Record<string, unknown>)['__orig_random'] as
      (() => number) | undefined;
    if (orig) Math.random = orig;
  });

  await page.screenshot({ path: 'test-results/J-18-split-vy.png' });

  expect(
    Math.abs(vy1After - vyBefore) / vyBefore,
    `After split: ball1 |vy|=${vy1After.toFixed(4)}, before=${vyBefore.toFixed(4)}: must match within 5% [J-18#14]`
  ).toBeLessThanOrEqual(0.05);
  expect(
    Math.abs(vy2After - vyBefore) / vyBefore,
    `After split: ball2 |vy|=${vy2After.toFixed(4)}, before=${vyBefore.toFixed(4)}: must match within 5% [J-18#14]`
  ).toBeLessThanOrEqual(0.05);
});

// ─── J-18#15: losing a life does not change the ramp level ───────────────────

test('a ball that loses a life does not change the current vertical speed level and the ramp continues after respawn [J-18#15]', async ({ page }) => {
  await page.goto('/');
  await waitForCanvas(page);

  // Advance to 60 s so we are at ramp level 3
  await setElapsedMs(page, 61_000);
  await waitForElapsedMs(page, 61_000);

  await page.waitForFunction(
    () => Math.abs(Number((document.querySelector('canvas') as HTMLCanvasElement | null)
      ?.getAttribute('data-ball-vy') ?? '0')) > 0,
    { timeout: 5_000 }
  );

  const { ballVy: vyAtLevel3 } = await readCanvasAttrs(page);
  const vyLevel3 = Math.abs(vyAtLevel3);
  expect(vyLevel3, 'vy at ramp level 3 must be > 0 [J-18#15]').toBeGreaterThan(0);

  // Drain one life
  await drainBall(page, 3);

  // Keep elapsed at 61 s (do not let it advance to next ramp step)
  await setElapsedMs(page, 61_000);

  // Wait for the ball to respawn
  await page.waitForFunction(
    () => (document.querySelector('canvas') as HTMLCanvasElement | null)
      ?.getAttribute('data-ball-active') === 'true',
    { timeout: 8_000 }
  );

  const { ballVy: vyAfterRespawn } = await readCanvasAttrs(page);
  const vyRespawned = Math.abs(vyAfterRespawn);

  await page.screenshot({ path: 'test-results/J-18-ramp-after-drain.png' });

  // The ramp level should still be level 3 (61 s)
  expect(
    Math.abs(vyRespawned - vyLevel3) / vyLevel3,
    `After losing a life at ramp level 3 (vy=${vyLevel3.toFixed(4)}), respawned ball vy=${vyRespawned.toFixed(4)} must be within 5% [J-18#15]`
  ).toBeLessThanOrEqual(0.05);
});

// ─── J-18#16: Play Again after loss resets to starting speed ─────────────────

test('a game started with Play Again after a loss begins with the ball at the vertical speed of the start of a game [J-18#16]', async ({ page }) => {
  await page.goto('/');
  await waitForCanvas(page);

  // Record starting speed (ramp level 0)
  await page.waitForFunction(
    () => Math.abs(Number((document.querySelector('canvas') as HTMLCanvasElement | null)
      ?.getAttribute('data-ball-vy') ?? '0')) > 0,
    { timeout: 5_000 }
  );
  const { ballVy: startVy } = await readCanvasAttrs(page);
  const startSpeed = Math.abs(startVy);

  // Advance ramp, then drain all lives
  await setElapsedMs(page, 80_000);
  await waitForElapsedMs(page, 80_000);

  await drainBall(page, 3);
  await drainBall(page, 2);
  await drainBall(page, 1);
  await expect(page.locator('canvas').first()).toHaveAttribute('data-game-over', 'true', { timeout: 5_000 });

  // Click Play Again
  await playAgainLocator(page).click();
  await expect(page.locator('canvas').first()).toHaveAttribute('data-game-over', 'false', { timeout: 7_000 });

  await page.waitForFunction(
    () => Math.abs(Number((document.querySelector('canvas') as HTMLCanvasElement | null)
      ?.getAttribute('data-ball-vy') ?? '0')) > 0,
    { timeout: 5_000 }
  );

  const { ballVy: newGameVy } = await readCanvasAttrs(page);
  const newSpeed = Math.abs(newGameVy);

  await page.screenshot({ path: 'test-results/J-18-play-again-loss-speed.png' });

  expect(
    Math.abs(newSpeed - startSpeed) / startSpeed,
    `Play Again after loss: new speed=${newSpeed.toFixed(4)}, start speed=${startSpeed.toFixed(4)} — must match within 5% [J-18#16]`
  ).toBeLessThanOrEqual(0.05);
});

// ─── J-18#17: Play Again after win resets to starting speed ──────────────────

test('a game started with Play Again after a win begins with the ball at the vertical speed of the start of a game [J-18#17]', async ({ page }) => {
  await page.goto('/');
  await waitForCanvas(page);

  await page.waitForFunction(
    () => Math.abs(Number((document.querySelector('canvas') as HTMLCanvasElement | null)
      ?.getAttribute('data-ball-vy') ?? '0')) > 0,
    { timeout: 5_000 }
  );
  const { ballVy: startVy } = await readCanvasAttrs(page);
  const startSpeed = Math.abs(startVy);

  // Trigger win
  await setElapsedMs(page, 120_000);
  await expect(page.locator('canvas').first()).toHaveAttribute('data-game-over', 'true', { timeout: 10_000 });

  // Click Play Again
  await playAgainLocator(page).click();
  await expect(page.locator('canvas').first()).toHaveAttribute('data-game-over', 'false', { timeout: 7_000 });

  await page.waitForFunction(
    () => Math.abs(Number((document.querySelector('canvas') as HTMLCanvasElement | null)
      ?.getAttribute('data-ball-vy') ?? '0')) > 0,
    { timeout: 5_000 }
  );

  const { ballVy: newGameVy } = await readCanvasAttrs(page);
  const newSpeed = Math.abs(newGameVy);

  await page.screenshot({ path: 'test-results/J-18-play-again-win-speed.png' });

  expect(
    Math.abs(newSpeed - startSpeed) / startSpeed,
    `Play Again after win: new speed=${newSpeed.toFixed(4)}, start speed=${startSpeed.toFixed(4)} — must match within 5% [J-18#17]`
  ).toBeLessThanOrEqual(0.05);
});

// ─── J-18#18: Play Again after win with split resets to starting speed ────────

test('a game started with Play Again after a win with a split begins with ball at starting speed not the speed of either ball at game end [J-18#18]', async ({ page }) => {
  await page.goto('/');
  await waitForCanvas(page);

  await page.waitForFunction(
    () => Math.abs(Number((document.querySelector('canvas') as HTMLCanvasElement | null)
      ?.getAttribute('data-ball-vy') ?? '0')) > 0,
    { timeout: 5_000 }
  );
  const { ballVy: startVy, canvasH, canvasW } = await readCanvasAttrs(page);
  const startSpeed = Math.abs(startVy);

  // Activate second ball at a sped-up velocity (simulating multiple ramp steps)
  await setSecondBall(page, canvasW / 2 + 50, canvasH / 2, 0, startSpeed * 1.8);
  await expect(page.locator('canvas').first()).toHaveAttribute('data-ball2-active', 'true', { timeout: 5_000 });

  // Trigger win at 120 s with two balls in play
  await setElapsedMs(page, 120_000);
  await expect(page.locator('canvas').first()).toHaveAttribute('data-game-over', 'true', { timeout: 10_000 });

  // Click Play Again
  await playAgainLocator(page).click();
  await expect(page.locator('canvas').first()).toHaveAttribute('data-game-over', 'false', { timeout: 7_000 });

  await page.waitForFunction(
    () => Math.abs(Number((document.querySelector('canvas') as HTMLCanvasElement | null)
      ?.getAttribute('data-ball-vy') ?? '0')) > 0,
    { timeout: 5_000 }
  );

  const { ballVy: newGameVy, ball2Active } = await readCanvasAttrs(page);
  const newSpeed = Math.abs(newGameVy);

  await page.screenshot({ path: 'test-results/J-18-play-again-win-split-speed.png' });

  // Ball 2 must not be active in the new game
  expect(ball2Active, 'Ball 2 must not be active after Play Again [J-18#18]').toBe(false);

  // Ball speed must be the starting speed, not the elevated split speed (1.8×)
  expect(
    Math.abs(newSpeed - startSpeed) / startSpeed,
    `Play Again after win+split: new speed=${newSpeed.toFixed(4)}, start speed=${startSpeed.toFixed(4)} — must match within 5% (not the split speed ${(startSpeed * 1.8).toFixed(4)}) [J-18#18]`
  ).toBeLessThanOrEqual(0.05);
});

// ─── J-18#19: data-ball-vy is pixels per 1/60 s, independent of screen rate ──

test('the velocity the game reports for ball 1 (data-ball-vy) is the distance in pixels the ball moves in a sixtieth of a second on every screen [J-18#19]', async ({ page }) => {
  await page.goto('/');
  await waitForCanvas(page);

  // We drive the game at several Hz values and measure actual pixel movement
  // per 1/60 s and compare it to data-ball-vy.
  const cases: { hz: number; label: string }[] = [
    { hz: 60,  label: '60 Hz' },
    { hz: 90,  label: '90 Hz' },
    { hz: 120, label: '120 Hz' },
  ];

  for (const { hz, label } of cases) {
    await page.goto('/');
    await waitForCanvas(page);

    const result = await page.evaluate(
      ([frameHz]: number[]): Promise<{ reportedVy: number; measuredVyPer60th: number }> =>
        new Promise((resolve, reject) => {
          const c = document.querySelector('canvas') as HTMLCanvasElement | null;
          if (!c) return reject(new Error('no canvas'));

          const frameDt = 1000 / frameHz;
          const sixtieth = 1000 / 60; // ms per 1/60 s

          const setElapsed = (window as unknown as Record<string, unknown>)['__test_setElapsedMs'] as
            ((ms: number) => void) | undefined;
          if (setElapsed) setElapsed(0);

          const teleport = (window as unknown as Record<string, unknown>)['__test_teleportBall'] as
            ((x: number, y: number, vx: number, vy: number) => void) | undefined;
          if (!teleport) return reject(new Error('__test_teleportBall not found'));

          const realPerfNow = performance.now.bind(performance);
          let simNow = realPerfNow();
          (window.performance as unknown as Record<string, unknown>)['now'] = () => simNow;

          let pendingCallback: FrameRequestCallback | null = null;
          const realRaf = window.requestAnimationFrame.bind(window);
          (window as unknown as Record<string, unknown>)['requestAnimationFrame'] =
            (cb: FrameRequestCallback) => { pendingCallback = cb; return 0; };

          const canvasH = Number(c.getAttribute('data-canvas-h'));
          const canvasW = Number(c.getAttribute('data-canvas-w'));

          realRaf(() => {
            // Place ball going straight down in the middle of canvas
            teleport(canvasW / 2, canvasH / 2, 0, 0);

            // Run one frame to let ramp initialise
            simNow += frameDt;
            const initCb = pendingCallback;
            pendingCallback = null;
            if (initCb) initCb(simNow);

            const y0 = Number(c!.getAttribute('data-ball-y'));
            const vy0 = Number(c!.getAttribute('data-ball-vy'));

            if (Math.abs(vy0) === 0) {
              (window.performance as unknown as Record<string, unknown>)['now'] = realPerfNow;
              (window as unknown as Record<string, unknown>)['requestAnimationFrame'] = window.requestAnimationFrame.bind(window);
              return reject(new Error('vy is 0 after ramp init'));
            }

            // Run exactly 1/60 s worth of simulated time (which may be
            // multiple frames at 90/120 Hz)
            const targetSimElapsed = sixtieth;
            let simElapsed = 0;

            function runUntil60th() {
              const remaining = targetSimElapsed - simElapsed;
              if (remaining <= 0) {
                const y1 = Number(c!.getAttribute('data-ball-y'));
                const reportedVy = vy0; // what the game reported before moving
                const measuredVyPer60th = y1 - y0;
                (window.performance as unknown as Record<string, unknown>)['now'] = realPerfNow;
                (window as unknown as Record<string, unknown>)['requestAnimationFrame'] = window.requestAnimationFrame.bind(window);
                resolve({ reportedVy, measuredVyPer60th });
                return;
              }
              const stepDt = Math.min(frameDt, remaining);
              simNow += stepDt;
              simElapsed += stepDt;
              const cb = pendingCallback;
              pendingCallback = null;
              if (cb) cb(simNow);
              runUntil60th();
            }

            runUntil60th();
          });
        }),
      [hz] as number[]
    );

    await page.screenshot({ path: `test-results/J-18-ball-vy-${hz}hz.png` });

    const { reportedVy, measuredVyPer60th } = result;
    expect(Math.abs(reportedVy), `data-ball-vy at ${label} must be > 0 [J-18#19]`).toBeGreaterThan(0);

    // The measured movement in 1/60 s must equal data-ball-vy within 10%
    if (Math.abs(reportedVy) > 0.001) {
      const ratio = measuredVyPer60th / reportedVy;
      expect(
        ratio,
        `At ${label}: measured movement per 1/60 s = ${measuredVyPer60th.toFixed(4)}, data-ball-vy = ${reportedVy.toFixed(4)}, ratio=${ratio.toFixed(3)} must be in [0.85, 1.15] [J-18#19]`
      ).toBeGreaterThanOrEqual(0.85);
      expect(
        ratio,
        `At ${label}: measured movement per 1/60 s = ${measuredVyPer60th.toFixed(4)}, data-ball-vy = ${reportedVy.toFixed(4)}, ratio=${ratio.toFixed(3)} must be in [0.85, 1.15] [J-18#19]`
      ).toBeLessThanOrEqual(1.15);
    }
  }
});

// ─── J-18#20: data-ball2-vy is pixels per 1/60 s, independent of screen rate ─

test('the velocity the game reports for ball 2 (data-ball2-vy) is the distance in pixels that ball moves in a sixtieth of a second on every screen [J-18#20]', async ({ page }) => {
  await page.goto('/');
  await waitForCanvas(page);

  const cases: { hz: number; label: string }[] = [
    { hz: 60,  label: '60 Hz' },
    { hz: 90,  label: '90 Hz' },
    { hz: 120, label: '120 Hz' },
  ];

  for (const { hz, label } of cases) {
    await page.goto('/');
    await waitForCanvas(page);

    const result = await page.evaluate(
      ([frameHz]: number[]): Promise<{ reportedVy2: number; measuredVy2Per60th: number }> =>
        new Promise((resolve, reject) => {
          const c = document.querySelector('canvas') as HTMLCanvasElement | null;
          if (!c) return reject(new Error('no canvas'));

          const frameDt = 1000 / frameHz;
          const sixtieth = 1000 / 60;

          const setElapsed = (window as unknown as Record<string, unknown>)['__test_setElapsedMs'] as
            ((ms: number) => void) | undefined;
          if (setElapsed) setElapsed(0);

          const teleport = (window as unknown as Record<string, unknown>)['__test_teleportBall'] as
            ((x: number, y: number, vx: number, vy: number) => void) | undefined;
          const setSecond = (window as unknown as Record<string, unknown>)['__test_setSecondBall'] as
            ((x: number, y: number, vx: number, vy: number) => void) | undefined;
          if (!teleport || !setSecond) return reject(new Error('hooks not found'));

          const realPerfNow = performance.now.bind(performance);
          let simNow = realPerfNow();
          (window.performance as unknown as Record<string, unknown>)['now'] = () => simNow;

          let pendingCallback: FrameRequestCallback | null = null;
          const realRaf = window.requestAnimationFrame.bind(window);
          (window as unknown as Record<string, unknown>)['requestAnimationFrame'] =
            (cb: FrameRequestCallback) => { pendingCallback = cb; return 0; };

          const canvasH = Number(c.getAttribute('data-canvas-h'));
          const canvasW = Number(c.getAttribute('data-canvas-w'));

          realRaf(() => {
            // Initialise ball1 speed via ramp, then read its vy
            teleport(canvasW / 2, canvasH / 2, 0, 0);

            simNow += frameDt;
            const initCb = pendingCallback;
            pendingCallback = null;
            if (initCb) initCb(simNow);

            const baseVy = Math.abs(Number(c!.getAttribute('data-ball-vy')));
            if (baseVy === 0) {
              (window.performance as unknown as Record<string, unknown>)['now'] = realPerfNow;
              (window as unknown as Record<string, unknown>)['requestAnimationFrame'] = window.requestAnimationFrame.bind(window);
              return reject(new Error('baseVy is 0'));
            }

            // Place ball2 going straight down with same speed, in mid-canvas
            setSecond(canvasW / 2 + 20, canvasH / 2, 0, baseVy);

            // Drive one more frame to let ball2 activate
            simNow += frameDt;
            const activateCb = pendingCallback;
            pendingCallback = null;
            if (activateCb) activateCb(simNow);

            const y2_0 = Number(c!.getAttribute('data-ball2-y'));
            const vy2_0 = Number(c!.getAttribute('data-ball2-vy'));

            if (Math.abs(vy2_0) === 0) {
              (window.performance as unknown as Record<string, unknown>)['now'] = realPerfNow;
              (window as unknown as Record<string, unknown>)['requestAnimationFrame'] = window.requestAnimationFrame.bind(window);
              return reject(new Error('ball2 vy is 0'));
            }

            // Run exactly 1/60 s
            const targetSimElapsed = sixtieth;
            let simElapsed = 0;

            function runUntil60th() {
              const remaining = targetSimElapsed - simElapsed;
              if (remaining <= 0) {
                const y2_1 = Number(c!.getAttribute('data-ball2-y'));
                const measuredVy2Per60th = y2_1 - y2_0;
                (window.performance as unknown as Record<string, unknown>)['now'] = realPerfNow;
                (window as unknown as Record<string, unknown>)['requestAnimationFrame'] = window.requestAnimationFrame.bind(window);
                resolve({ reportedVy2: vy2_0, measuredVy2Per60th });
                return;
              }
              const stepDt = Math.min(frameDt, remaining);
              simNow += stepDt;
              simElapsed += stepDt;
              const cb = pendingCallback;
              pendingCallback = null;
              if (cb) cb(simNow);
              runUntil60th();
            }

            runUntil60th();
          });
        }),
      [hz] as number[]
    );

    await page.screenshot({ path: `test-results/J-18-ball2-vy-${hz}hz.png` });

    const { reportedVy2, measuredVy2Per60th } = result;
    expect(Math.abs(reportedVy2), `data-ball2-vy at ${label} must be > 0 [J-18#20]`).toBeGreaterThan(0);

    if (Math.abs(reportedVy2) > 0.001) {
      const ratio = measuredVy2Per60th / reportedVy2;
      expect(
        ratio,
        `At ${label}: ball2 measured per 1/60 s = ${measuredVy2Per60th.toFixed(4)}, data-ball2-vy = ${reportedVy2.toFixed(4)}, ratio=${ratio.toFixed(3)} must be in [0.85, 1.15] [J-18#20]`
      ).toBeGreaterThanOrEqual(0.85);
      expect(
        ratio,
        `At ${label}: ball2 measured per 1/60 s = ${measuredVy2Per60th.toFixed(4)}, data-ball2-vy = ${reportedVy2.toFixed(4)}, ratio=${ratio.toFixed(3)} must be in [0.85, 1.15] [J-18#20]`
      ).toBeLessThanOrEqual(1.15);
    }
  }
});
