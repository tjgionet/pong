// Contract for J-14 browser tests.
//
// These tests verify that the ball's position is updated each frame using
// delta-time (wall-clock milliseconds elapsed since the last frame), so that
// the distance the ball travels per second is independent of refresh rate.
//
// The game loop must expose on the canvas element:
//   data-ball-x           (number, ball centre x in canvas pixels)
//   data-ball-y           (number, ball centre y in canvas pixels)
//   data-ball-vx          (number, velocity component in px/ms)
//   data-ball-vy          (number, velocity component in px/ms)
//   data-ball-speed       (number, scalar speed = sqrt(vx²+vy²), in px/ms)
//   data-ball-active      ('true' | 'false')
//   data-canvas-h         (number, canvas height in pixels)
//   data-canvas-w         (number, canvas width in pixels)
//   data-game-elapsed-ms  (number, ms since game start)
//
// window.__test_setElapsedMs(ms: number) — override elapsed time used by game loop
// window.__test_teleportBall(x, y, vx, vy) — teleport ball to given position/velocity
//
// The implementation is expected to live under src/.

import { test, expect, type Page } from '@playwright/test';

// ─── helpers ──────────────────────────────────────────────────────────────────

async function waitForCanvas(page: Page): Promise<void> {
  await expect(page.locator('canvas').first()).toHaveAttribute(
    'data-ball-active', /true|false/, { timeout: 10_000 }
  );
  await expect(page.locator('canvas').first()).toHaveAttribute(
    'data-ball-speed', /^\d/, { timeout: 10_000 }
  );
}

interface BallState {
  x: number;
  y: number;
  vx: number;
  vy: number;
  speed: number;
  active: boolean;
  canvasH: number;
  canvasW: number;
  elapsedMs: number;
}

async function readBall(page: Page): Promise<BallState> {
  return page.evaluate(() => {
    const c = document.querySelector('canvas') as HTMLCanvasElement | null;
    if (!c) throw new Error('No canvas found');
    return {
      x:         Number(c.getAttribute('data-ball-x')),
      y:         Number(c.getAttribute('data-ball-y')),
      vx:        Number(c.getAttribute('data-ball-vx')),
      vy:        Number(c.getAttribute('data-ball-vy')),
      speed:     Number(c.getAttribute('data-ball-speed')),
      active:    c.getAttribute('data-ball-active') === 'true',
      canvasH:   Number(c.getAttribute('data-canvas-h')),
      canvasW:   Number(c.getAttribute('data-canvas-w')),
      elapsedMs: Number(c.getAttribute('data-game-elapsed-ms')),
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

async function waitForElapsed(page: Page, ms: number, timeout = 6_000): Promise<void> {
  await page.waitForFunction(
    (expected: number) => {
      const c = document.querySelector('canvas') as HTMLCanvasElement | null;
      return c !== null && Math.abs(Number(c.getAttribute('data-game-elapsed-ms') ?? '-1') - expected) <= 100;
    },
    ms,
    { timeout }
  );
}

// ─── J-14#1  Position updated each frame by velocity × elapsed ms ─────────────
//
// We instrument requestAnimationFrame inside the page to capture successive
// timestamps the game loop sees, then read ball position after two consecutive
// frames and verify: Δposition ≈ velocity × Δt_ms.

test(
  'ball position is updated each frame by multiplying its velocity by elapsed ms since the last frame [J-14#1]',
  async ({ page }) => {
    await page.goto('/');
    await waitForCanvas(page);

    // Place the ball going straight down with no horizontal component so the
    // maths is simple: dy = vy × dt.  We pick a mid-canvas location so
    // walls do not interfere during the two frames we sample.
    const { canvasH, canvasW, speed } = await readBall(page);
    const startSpeed = speed > 0 ? speed : 0.1;

    // Teleport the ball to the middle of the canvas, moving straight down.
    await page.evaluate(
      ([cx, cy, s]: number[]) => {
        const fn = (window as unknown as Record<string, unknown>)['__test_teleportBall'] as
          ((x: number, y: number, vx: number, vy: number) => void) | undefined;
        if (!fn) throw new Error('__test_teleportBall not found');
        fn(cx, cy, 0, s);
      },
      [canvasW / 2, canvasH / 2, startSpeed] as number[]
    );

    // Capture two consecutive animation frames from inside the page.
    // We record: the timestamp passed to rAF, and the ball-y after the callback.
    // delta_y / delta_t must equal vy (within floating-point tolerance).
    const { deltaY, deltaT, reportedVy } = await page.evaluate((): Promise<{
      deltaY: number;
      deltaT: number;
      reportedVy: number;
    }> =>
      new Promise((resolve, reject) => {
        const c = document.querySelector('canvas') as HTMLCanvasElement | null;
        if (!c) return reject(new Error('no canvas'));

        let frame1Y: number | null = null;
        let frame1T: number | null = null;
        let vy: number | null = null;

        // We wait until the ball is active and not near a boundary,
        // then capture two consecutive positions.
        let attempts = 0;
        const MAX_ATTEMPTS = 300;

        function tick(ts: number) {
          if (++attempts > MAX_ATTEMPTS) return reject(new Error('timeout in delta measurement'));

          const active = c!.getAttribute('data-ball-active') === 'true';
          const y = Number(c!.getAttribute('data-ball-y'));
          const h = Number(c!.getAttribute('data-canvas-h'));
          const curVy = Number(c!.getAttribute('data-ball-vy'));

          if (!active || y < 20 || y > h - 20) {
            // Near a boundary or inactive: reset and keep waiting
            frame1Y = null;
            frame1T = null;
            vy = null;
            requestAnimationFrame(tick);
            return;
          }

          if (frame1Y === null) {
            // Record first frame state right after the game loop painted it.
            frame1Y = y;
            frame1T = ts;
            vy = curVy;
            requestAnimationFrame(tick);
          } else {
            // Second frame.
            const frame2Y = y;
            const frame2T = ts;
            resolve({
              deltaY: frame2Y - frame1Y,
              deltaT: frame2T - frame1T!,
              reportedVy: vy!,
            });
          }
        }

        requestAnimationFrame(tick);
      })
    );

    await page.screenshot({ path: 'test-results/J-14-delta-time-movement.png' });

    // The ball should have moved roughly reportedVy × deltaT pixels.
    // Allow ±20% to account for sub-frame rounding and boundary corrections.
    const expected = reportedVy * deltaT;
    // We only test when deltaT is a reasonable single-frame gap (> 0 ms)
    expect(deltaT, 'deltaT between frames must be > 0').toBeGreaterThan(0);
    // If the ball moved at all, the displacement must be proportional to v×dt
    if (Math.abs(expected) > 0.01) {
      const ratio = deltaY / expected;
      expect(
        ratio,
        `Δy (${deltaY.toFixed(3)}) / (vy × Δt) (${expected.toFixed(3)}) = ${ratio.toFixed(3)}: must be in [0.5, 1.5], proving delta-time update`
      ).toBeGreaterThanOrEqual(0.5);
      expect(
        ratio,
        `Δy (${deltaY.toFixed(3)}) / (vy × Δt) (${expected.toFixed(3)}) = ${ratio.toFixed(3)}: must be in [0.5, 1.5], proving delta-time update`
      ).toBeLessThanOrEqual(1.5);
    }
  }
);

// ─── J-14#2  Straight-down ball crosses height in 2–4 s, same at 60/90/120 Hz ─
//
// We simulate three different refresh rates (60, 90, 120 Hz) by controlling
// the timestamps that requestAnimationFrame delivers to the game loop, and
// measure how many real milliseconds (or simulated ms) elapse while the ball
// crosses canvasHeight from just below the top to the bottom.

test(
  'ball going straight down takes between 2 and 4 seconds to cross the play area height, same at 60, 90, and 120 Hz [J-14#2]',
  async ({ page }) => {
    // We stub requestAnimationFrame so we control timing precisely.
    // For each simulated Hz we:
    //   1. Reset the page
    //   2. Override rAF to advance time by 1000/Hz ms per tick
    //   3. Teleport the ball to the top going straight down
    //   4. Run ticks until the ball crosses canvasHeight
    //   5. Record total simulated milliseconds taken
    // The result must be in [2000, 4000] ms for all three rates.

    const cases: { hz: number; label: string }[] = [
      { hz: 60, label: '60 Hz' },
      { hz: 90, label: '90 Hz' },
      { hz: 120, label: '120 Hz' },
    ];

    const results: { hz: number; ms: number }[] = [];

    for (const { hz, label } of cases) {
      await page.goto('/');
      await waitForCanvas(page);

      const { canvasH, canvasW } = await readBall(page);

      // Override performance.now and requestAnimationFrame so we can drive
      // the game loop at a fixed frame rate and count elapsed simulated ms.
      const crossingMs = await page.evaluate(
        ([h, w, frameHz]: number[]): Promise<number> =>
          new Promise((resolve, reject) => {
            const c = document.querySelector('canvas') as HTMLCanvasElement | null;
            if (!c) return reject(new Error('no canvas'));

            const frameDt = 1000 / frameHz;
            let simNow = performance.now();
            const realNow = performance.now;

            // Patch performance.now to return controlled time.
            (window as unknown as Record<string, unknown>)['__orig_perf_now'] = realNow;
            (window.performance as unknown as Record<string, unknown>)['now'] = () => simNow;

            // Teleport ball to just below top, moving straight down.
            const teleport = (window as unknown as Record<string, unknown>)['__test_teleportBall'] as
              ((x: number, y: number, vx: number, vy: number) => void) | undefined;
            const setElapsed = (window as unknown as Record<string, unknown>)['__test_setElapsedMs'] as
              ((ms: number) => void) | undefined;

            if (!teleport) return reject(new Error('__test_teleportBall not found'));

            // Reset elapsed to 0 so speed ramp is at its starting level.
            if (setElapsed) setElapsed(0);

            // Allow one real rAF to let the game loop pick up the state,
            // then place the ball and start driving synthetic frames.
            const startSimNow = simNow;

            // Drive the loop by collecting the rAF callback and calling it manually.
            const realRaf = window.requestAnimationFrame.bind(window);
            let pendingCallback: FrameRequestCallback | null = null;

            (window as unknown as Record<string, unknown>)['requestAnimationFrame'] =
              (cb: FrameRequestCallback) => {
                pendingCallback = cb;
                return 0;
              };

            // Let one real frame fire so the game loop registers itself.
            realRaf(() => {
              // Now teleport ball to top (radius + 1 to avoid immediate wall bounce).
              teleport(w / 2, 10, 0, 0); // vx=0, vy will be set by ramp on next tick
              // We'll detect actual vy from attributes after first synthetic tick.

              let totalFrames = 0;
              const MAX_FRAMES = 100_000;

              function driveFrame() {
                if (totalFrames++ > MAX_FRAMES) {
                  return reject(new Error(`Ball did not cross height within ${MAX_FRAMES} synthetic frames at ${frameHz} Hz`));
                }

                simNow += frameDt;
                const cb = pendingCallback;
                pendingCallback = null;

                if (cb) cb(simNow);

                const y = Number(c!.getAttribute('data-ball-y'));
                const active = c!.getAttribute('data-ball-active') === 'true';

                // Detect the ball crossing canvasHeight (bottom): y >= h - some_margin
                // or ball becoming inactive (fell off).
                if (!active || y >= h - 5) {
                  const elapsed = simNow - startSimNow;
                  // Restore performance.now
                  (window.performance as unknown as Record<string, unknown>)['now'] = realNow;
                  (window as unknown as Record<string, unknown>)['requestAnimationFrame'] =
                    window.requestAnimationFrame.bind(window);
                  resolve(elapsed);
                  return;
                }

                // Schedule next synthetic frame synchronously.
                driveFrame();
              }

              driveFrame();
            });
          }),
        [canvasH, canvasW, hz] as number[]
      );

      results.push({ hz, ms: crossingMs });
      await page.screenshot({ path: `test-results/J-14-crossing-time-${hz}hz.png` });

      expect(
        crossingMs,
        `At ${label}, ball crossing time (${crossingMs.toFixed(0)} ms) must be between 2000 ms and 4000 ms [J-14#2]`
      ).toBeGreaterThanOrEqual(2000);
      expect(
        crossingMs,
        `At ${label}, ball crossing time (${crossingMs.toFixed(0)} ms) must be between 2000 ms and 4000 ms [J-14#2]`
      ).toBeLessThanOrEqual(4000);
    }

    // All three Hz values must give the same crossing time (within ±10%).
    const times = results.map(r => r.ms);
    const minT = Math.min(...times);
    const maxT = Math.max(...times);
    expect(
      maxT / minT,
      `Crossing time must be the same regardless of refresh rate: 60 Hz=${times[0].toFixed(0)}ms, 90 Hz=${times[1].toFixed(0)}ms, 120 Hz=${times[2].toFixed(0)}ms — ratio max/min=${(maxT / minT).toFixed(3)} must be ≤ 1.15 [J-14#2]`
    ).toBeLessThanOrEqual(1.15);
  }
);

// ─── J-14#3  Speed steps up at exactly 20/40/60/80/100 s, not between ─────────

test(
  'ball speed goes up at 20, 40, 60, 80, and 100 seconds of elapsed time and does not change between those moments [J-14#3]',
  async ({ page }) => {
    await page.goto('/');
    await waitForCanvas(page);

    // Sample speed just before and just after each step threshold.
    // "Just before" = threshold - 500 ms; "just after" = threshold + 500 ms.
    const thresholdsMs = [20_000, 40_000, 60_000, 80_000, 100_000];

    // Build a list of sample points:
    // 0, 19500, 20500, 39500, 40500, 59500, 60500, 79500, 80500, 99500, 100500, 119000
    const sampleMs = [
      500,         // well before first threshold
      ...thresholdsMs.flatMap(t => [t - 500, t + 500]),
      119_000,     // near end, after last threshold
    ];

    const speedAt: Record<number, number> = {};

    for (const ms of sampleMs) {
      await setElapsedMs(page, ms);
      await waitForElapsed(page, ms);
      // Wait one additional rAF so the game loop processes the new elapsed value.
      await page.waitForFunction(
        (expected: number) => {
          const c = document.querySelector('canvas') as HTMLCanvasElement | null;
          return c !== null &&
            Math.abs(Number(c.getAttribute('data-game-elapsed-ms') ?? '-1') - expected) <= 100;
        },
        ms,
        { timeout: 5_000 }
      );
      const { speed } = await readBall(page);
      speedAt[ms] = speed;
    }

    await page.screenshot({ path: 'test-results/J-14-speed-step-samples.png' });

    // 1. At each threshold, speed after > speed before.
    for (const t of thresholdsMs) {
      const before = speedAt[t - 500];
      const after  = speedAt[t + 500];
      expect(
        after,
        `Speed just after ${t / 1000}s (${after.toFixed(4)}) must be greater than just before (${before.toFixed(4)}) [J-14#3]`
      ).toBeGreaterThan(before * 1.001); // strictly greater
    }

    // 2. Between thresholds, speed does not change.
    // "Between" intervals: [500ms, 19500ms], [20500ms, 39500ms], etc.
    const betweenPairs: [number, number][] = [
      [500,    thresholdsMs[0] - 500],
      [thresholdsMs[0] + 500, thresholdsMs[1] - 500],
      [thresholdsMs[1] + 500, thresholdsMs[2] - 500],
      [thresholdsMs[2] + 500, thresholdsMs[3] - 500],
      [thresholdsMs[3] + 500, thresholdsMs[4] - 500],
      [thresholdsMs[4] + 500, 119_000],
    ];
    for (const [t1, t2] of betweenPairs) {
      const s1 = speedAt[t1];
      const s2 = speedAt[t2];
      if (s1 === undefined || s2 === undefined) continue;
      expect(
        Math.abs(s2 - s1),
        `Speed must not change between ${t1 / 1000}s (${s1.toFixed(4)}) and ${t2 / 1000}s (${s2.toFixed(4)}) — difference is ${Math.abs(s2 - s1).toFixed(4)} [J-14#3]`
      ).toBeLessThanOrEqual(s1 * 0.01 + 0.0001); // within 1%
    }
  }
);

// ─── J-14#4  Each speed step is the same increment ────────────────────────────

test(
  'each time the ball speed goes up with time it goes up by the same amount [J-14#4]',
  async ({ page }) => {
    await page.goto('/');
    await waitForCanvas(page);

    // Read speed just after each of the 5 step thresholds (20/40/60/80/100 s)
    // and also just before the first one (baseline).
    const thresholdsMs = [20_000, 40_000, 60_000, 80_000, 100_000];
    const samplePointsMs = [500, ...thresholdsMs.map(t => t + 500)];

    const speeds: number[] = [];

    for (const ms of samplePointsMs) {
      await setElapsedMs(page, ms);
      await waitForElapsed(page, ms);
      await page.waitForFunction(
        (expected: number) => {
          const c = document.querySelector('canvas') as HTMLCanvasElement | null;
          return c !== null &&
            Math.abs(Number(c.getAttribute('data-game-elapsed-ms') ?? '-1') - expected) <= 100;
        },
        ms,
        { timeout: 5_000 }
      );
      const { speed } = await readBall(page);
      speeds.push(speed);
    }

    await page.screenshot({ path: 'test-results/J-14-equal-speed-steps.png' });

    // speeds[0] = baseline (before first step)
    // speeds[1..5] = after each step
    // The increment at each step: speeds[i+1] - speeds[i], for i in 0..4
    const increments: number[] = [];
    for (let i = 0; i < 5; i++) {
      increments.push(speeds[i + 1] - speeds[i]);
    }

    // Every increment must be positive.
    for (let i = 0; i < 5; i++) {
      expect(
        increments[i],
        `Step ${i + 1} increment (${increments[i].toFixed(4)}) must be positive [J-14#4]`
      ).toBeGreaterThan(0);
    }

    // All increments must be equal (within 1% relative tolerance).
    const avgIncrement = increments.reduce((a, b) => a + b, 0) / increments.length;
    for (let i = 0; i < 5; i++) {
      const relErr = Math.abs(increments[i] - avgIncrement) / avgIncrement;
      expect(
        relErr,
        `Step ${i + 1} increment (${increments[i].toFixed(4)}) must equal the average increment (${avgIncrement.toFixed(4)}) within 1% — relative error=${(relErr * 100).toFixed(2)}% [J-14#4]`
      ).toBeLessThanOrEqual(0.01);
    }
  }
);
