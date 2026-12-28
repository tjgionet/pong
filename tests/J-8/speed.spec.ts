// Contract for J-8 browser tests.
//
// Expected modules and exports (created by the J-8 implementation):
//
//   src/renderer.ts (or src/game.ts / src/speed.ts)
//     The game loop must expose the following on the canvas element:
//
//   data-ball-speed         (number, sqrt(vx²+vy²) of ball 1)
//   data-ball2-speed        (number, sqrt(vx²+vy²) of ball 2 — 0 if not active)
//   data-computer-speed     (number, the computer bumper's current movement speed cap per tick)
//   data-game-elapsed-ms    (number, milliseconds since game start used by the speed ramp)
//
// The speed ramp is controlled by elapsed time from game start (not by ticks).
//
// window.__test_setElapsedMs(ms: number) overrides the elapsed time used by the
// speed/score computation (already present in renderer.ts from J-10 requirement;
// J-8 extends it to also override the speed-ramp elapsed time).
//
// window.__test_setSecondBall(x, y, vx, vy) activates ball2 (from J-7).
//
// Speed invariants:
//   - At elapsed=0:   ball speed ≈ startingSpeed  (≈3 px/frame)
//   - At elapsed=0:   ball takes ~3 seconds to cross canvasHeight
//     i.e. startingSpeed ≈ canvasHeight / (3 * 60) for 60 fps, or the
//     data-ball-speed value at start satisfies: canvasH / speed ≈ 180 frames
//   - At elapsed=120000ms: ball speed ≈ 2 × startingSpeed
//   - Speed is monotonically non-decreasing between 0 and 120 000 ms.
//   - Computer speed ramp mirrors the ball speed ramp (same ratio).
//
// The two balls (after a split) share the same speed ramp; neither resets
// the ramp to its own baseline at the moment of split.

import { test, expect, type Page } from '@playwright/test';

// ─── helpers ──────────────────────────────────────────────────────────────────

interface SpeedAttrs {
  ballSpeed: number;
  ball2Speed: number;
  computerSpeed: number;
  elapsedMs: number;
  canvasH: number;
}

async function readSpeedAttrs(page: Page): Promise<SpeedAttrs> {
  return page.evaluate(() => {
    const c = document.querySelector('canvas') as HTMLCanvasElement | null;
    if (!c) throw new Error('No canvas found');
    return {
      ballSpeed:     Number(c.getAttribute('data-ball-speed')),
      ball2Speed:    Number(c.getAttribute('data-ball2-speed') ?? '0'),
      computerSpeed: Number(c.getAttribute('data-computer-speed') ?? '0'),
      elapsedMs:     Number(c.getAttribute('data-game-elapsed-ms') ?? '0'),
      canvasH:       Number(c.getAttribute('data-canvas-h')),
    };
  });
}

/**
 * How far a ball really moves in one frame, from where it is drawn: the middle of ten frames, so that a bounce does not
 * count. The reported speed must be this, not a number of its own.
 */
async function movedPerFrame(page: Page, ball: 'ball' | 'ball2'): Promise<number> {
  return page.evaluate(
    (name: string) =>
      new Promise<number>((resolve, reject) => {
        const c = document.querySelector('canvas') as HTMLCanvasElement;
        const at = (k: string) => Number(c.getAttribute(`data-${name}-${k}`));
        const moves: number[] = [];
        let last: [number, number] | null = null;
        let frames = 0;
        const frame = () => {
          if (++frames > 600) return reject(new Error(`${name} did not move for ten frames in a row`));
          if (c.getAttribute(`data-${name}-active`) !== 'true') {
            last = null;
            moves.length = 0;
          } else {
            const now: [number, number] = [at('x'), at('y')];
            if (last !== null) moves.push(Math.hypot(now[0] - last[0], now[1] - last[1]));
            last = now;
            if (moves.length === 10) return resolve(moves.sort((a, b) => a - b)[5]);
          }
          requestAnimationFrame(frame);
        };
        requestAnimationFrame(frame);
      }),
    ball
  );
}

async function waitForCanvas(page: Page): Promise<void> {
  await expect(page.locator('canvas').first()).toHaveAttribute(
    'data-ball-active', /true|false/, { timeout: 10_000 }
  );
  await expect(page.locator('canvas').first()).toHaveAttribute(
    'data-ball-speed', /^\d/, { timeout: 10_000 }
  );
}

async function setElapsedMs(page: Page, ms: number): Promise<void> {
  await page.evaluate((ms: number) => {
    const w = window as unknown as Record<string, unknown>;
    const fn = w['__test_setElapsedMs'] as ((ms: number) => void) | undefined;
    if (!fn) throw new Error('__test_setElapsedMs not found');
    fn(ms);
  }, ms);
}

async function setSecondBall(
  page: Page,
  x: number, y: number, vx: number, vy: number
): Promise<void> {
  await page.evaluate(
    ([bx, by, bvx, bvy]: number[]) => {
      const w = window as unknown as Record<string, unknown>;
      const fn = w['__test_setSecondBall'] as
        | ((a: number, b: number, c: number, d: number) => void)
        | undefined;
      if (!fn) throw new Error('__test_setSecondBall not found');
      fn(bx, by, bvx, bvy);
    },
    [x, y, vx, vy] as number[]
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// J-8#1: Ball speed increases continuously and monotonically from 0 to 2 min
// ─────────────────────────────────────────────────────────────────────────────
test(
  'ball speed increases continuously and monotonically from game start to 2 minutes [J-8#1]',
  async ({ page }) => {
    await page.goto('/');
    await waitForCanvas(page);

    // Sample speed at several elapsed-time points from 0 to 120 000 ms.
    const samplePointsMs = [0, 15_000, 30_000, 60_000, 90_000, 120_000];
    const speeds: number[] = [];

    for (const ms of samplePointsMs) {
      await setElapsedMs(page, ms);
      // Wait one rAF cycle so the game loop picks up the new elapsed value.
      await page.waitForFunction(() => {
        const c = document.querySelector('canvas') as HTMLCanvasElement | null;
        return c !== null && c.getAttribute('data-game-elapsed-ms') !== null;
      }, undefined, { timeout: 5_000 });
      // Allow a couple of frames for the speed attribute to update.
      await page.waitForFunction(
        (expectedMs: number) => {
          const c = document.querySelector('canvas') as HTMLCanvasElement | null;
          if (!c) return false;
          const reported = Number(c.getAttribute('data-game-elapsed-ms') ?? '-1');
          // Accept within 1 tick (16 ms) of the value we set.
          return Math.abs(reported - expectedMs) <= 50;
        },
        ms,
        { timeout: 5_000 }
      );
      const attrs = await readSpeedAttrs(page);
      speeds.push(attrs.ballSpeed);
    }

    await page.screenshot({ path: 'test-results/J-8-speed-ramp.png' });

    // Verify monotonically non-decreasing.
    for (let i = 1; i < speeds.length; i++) {
      expect(
        speeds[i],
        `Ball speed at ${samplePointsMs[i]}ms (${speeds[i].toFixed(3)}) must be >= speed at ${samplePointsMs[i - 1]}ms (${speeds[i - 1].toFixed(3)}) [J-8#1]`
      ).toBeGreaterThanOrEqual(speeds[i - 1] - 0.001);
    }

    // Verify there is actual increase from start to end.
    expect(
      speeds[speeds.length - 1],
      `Ball speed at 2 min (${speeds[speeds.length - 1].toFixed(3)}) must be greater than speed at start (${speeds[0].toFixed(3)}) [J-8#1]`
    ).toBeGreaterThan(speeds[0]);
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// J-8#2: Starting speed slow enough (~3 s to cross height); 2× at 2 minutes
// ─────────────────────────────────────────────────────────────────────────────
test(
  'ball starts slow enough for a 5-year-old (~3 s to cross height) and reaches ~2× by 2 minutes [J-8#2]',
  async ({ page }) => {
    await page.goto('/');
    await waitForCanvas(page);

    // Read starting speed at elapsed=0.
    await setElapsedMs(page, 0);
    await page.waitForFunction(
      () => {
        const c = document.querySelector('canvas') as HTMLCanvasElement | null;
        return c !== null && Number(c.getAttribute('data-ball-speed') ?? '-1') > 0;
      },
      undefined,
      { timeout: 5_000 }
    );
    const start = await readSpeedAttrs(page);
    const startSpeed = start.ballSpeed;
    const canvasH = start.canvasH;

    await page.screenshot({ path: 'test-results/J-8-start-speed.png' });

    // The ball must take approximately 3 seconds to cross canvasHeight.
    // At 60 fps, 3 s = 180 frames.  startSpeed ≈ canvasH / 180.
    // We allow ±50% tolerance to account for varying frame rates and
    // non-zero vx at some moments, but the speed must not be so fast
    // that crossing takes < 1.5 s (90 frames) or so slow it takes > 6 s (360 frames).
    const framesPerSecond = 60;
    const targetSeconds = 3;
    const targetFrames = targetSeconds * framesPerSecond;
    const expectedSpeed = canvasH / targetFrames; // ≈ 600/180 = 3.33 px/frame
    const lowerBound = expectedSpeed * 0.5;  // 1.67 px/frame → 6 s to cross
    const upperBound = expectedSpeed * 2.0;  // 6.67 px/frame → 1.5 s to cross

    expect(
      startSpeed,
      `Starting ball speed (${startSpeed.toFixed(3)}) must be in [${lowerBound.toFixed(3)}, ${upperBound.toFixed(3)}] for a child to react (canvas height=${canvasH}) [J-8#2]`
    ).toBeGreaterThanOrEqual(lowerBound);
    expect(
      startSpeed,
      `Starting ball speed (${startSpeed.toFixed(3)}) must be in [${lowerBound.toFixed(3)}, ${upperBound.toFixed(3)}] for a child to react (canvas height=${canvasH}) [J-8#2]`
    ).toBeLessThanOrEqual(upperBound);

    // The ball itself must move at that speed, and just before the 2 minutes (when the game ends and the ball stops)
    // move about twice as fast.
    const startMove = await movedPerFrame(page, 'ball');
    expect(
      Math.abs(startMove - startSpeed),
      `At the start the ball moves ${startMove.toFixed(3)} px a frame, but its reported speed is ${startSpeed.toFixed(3)} [J-8#2]`
    ).toBeLessThanOrEqual(startSpeed * 0.1);
    await setElapsedMs(page, 119_000);
    await page.waitForFunction(
      () => Math.abs(Number(document.querySelector('canvas')?.getAttribute('data-game-elapsed-ms') ?? '-1') - 119_000) <= 50,
      undefined,
      { timeout: 5_000 }
    );
    const endMove = await movedPerFrame(page, 'ball');
    expect(
      endMove / startMove,
      `Just before 2 min the ball moves ${endMove.toFixed(3)} px a frame, against ${startMove.toFixed(3)} at the start; it must really move about twice as fast (within ±25%) [J-8#2]`
    ).toBeGreaterThanOrEqual(1.5);
    expect(
      endMove / startMove,
      `Just before 2 min the ball moves ${endMove.toFixed(3)} px a frame, against ${startMove.toFixed(3)} at the start; it must really move about twice as fast (within ±25%) [J-8#2]`
    ).toBeLessThanOrEqual(2.5);

    // Read speed at elapsed=120 000 ms (2 minutes).
    await setElapsedMs(page, 120_000);
    await page.waitForFunction(
      (expectedElapsed: number) => {
        const c = document.querySelector('canvas') as HTMLCanvasElement | null;
        if (!c) return false;
        const reported = Number(c.getAttribute('data-game-elapsed-ms') ?? '-1');
        return Math.abs(reported - expectedElapsed) <= 50;
      },
      120_000,
      { timeout: 5_000 }
    );
    const end = await readSpeedAttrs(page);
    const endSpeed = end.ballSpeed;

    await page.screenshot({ path: 'test-results/J-8-end-speed.png' });

    // End speed must be approximately twice the starting speed (within ±25%).
    const ratio = endSpeed / startSpeed;
    expect(
      ratio,
      `Ball speed ratio at 2 min (${ratio.toFixed(3)}) must be approximately 2 (within ±25%) [J-8#2]`
    ).toBeGreaterThanOrEqual(1.5);
    expect(
      ratio,
      `Ball speed ratio at 2 min (${ratio.toFixed(3)}) must be approximately 2 (within ±25%) [J-8#2]`
    ).toBeLessThanOrEqual(2.5);
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// J-8#3: Computer bumper speed increases monotonically from 0 to 2 minutes
// ─────────────────────────────────────────────────────────────────────────────
test(
  'computer bumper movement speed increases monotonically from game start to 2 minutes [J-8#3]',
  async ({ page }) => {
    await page.goto('/');
    await waitForCanvas(page);

    const samplePointsMs = [0, 20_000, 40_000, 60_000, 90_000, 120_000];
    const computerSpeeds: number[] = [];

    for (const ms of samplePointsMs) {
      await setElapsedMs(page, ms);
      await page.waitForFunction(
        (expectedMs: number) => {
          const c = document.querySelector('canvas') as HTMLCanvasElement | null;
          if (!c) return false;
          const reported = Number(c.getAttribute('data-game-elapsed-ms') ?? '-1');
          return Math.abs(reported - expectedMs) <= 50;
        },
        ms,
        { timeout: 5_000 }
      );
      const attrs = await readSpeedAttrs(page);
      computerSpeeds.push(attrs.computerSpeed);
    }

    await page.screenshot({ path: 'test-results/J-8-computer-speed-ramp.png' });

    // Verify monotonically non-decreasing.
    for (let i = 1; i < computerSpeeds.length; i++) {
      expect(
        computerSpeeds[i],
        `Computer speed at ${samplePointsMs[i]}ms (${computerSpeeds[i].toFixed(3)}) must be >= speed at ${samplePointsMs[i - 1]}ms (${computerSpeeds[i - 1].toFixed(3)}) [J-8#3]`
      ).toBeGreaterThanOrEqual(computerSpeeds[i - 1] - 0.001);
    }

    // Verify there is actual increase.
    expect(
      computerSpeeds[computerSpeeds.length - 1],
      `Computer speed at 2 min must be greater than at start [J-8#3]`
    ).toBeGreaterThan(computerSpeeds[0]);
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// J-8#4: Computer bumper speed at 2 minutes is approximately twice starting
// ─────────────────────────────────────────────────────────────────────────────
test(
  'computer bumper speed at 2 minutes is approximately twice its starting speed [J-8#4]',
  async ({ page }) => {
    await page.goto('/');
    await waitForCanvas(page);

    // Read computer speed at elapsed=0.
    await setElapsedMs(page, 0);
    await page.waitForFunction(
      () => {
        const c = document.querySelector('canvas') as HTMLCanvasElement | null;
        return c !== null && c.getAttribute('data-computer-speed') !== null;
      },
      undefined,
      { timeout: 5_000 }
    );
    const startAttrs = await readSpeedAttrs(page);
    const startComputerSpeed = startAttrs.computerSpeed;

    await page.screenshot({ path: 'test-results/J-8-computer-start-speed.png' });

    expect(
      startComputerSpeed,
      `Starting computer speed (${startComputerSpeed.toFixed(3)}) must be > 0 [J-8#4]`
    ).toBeGreaterThan(0);

    // Read computer speed at elapsed=120 000 ms.
    await setElapsedMs(page, 120_000);
    await page.waitForFunction(
      (expectedMs: number) => {
        const c = document.querySelector('canvas') as HTMLCanvasElement | null;
        if (!c) return false;
        const reported = Number(c.getAttribute('data-game-elapsed-ms') ?? '-1');
        return Math.abs(reported - expectedMs) <= 50;
      },
      120_000,
      { timeout: 5_000 }
    );
    const endAttrs = await readSpeedAttrs(page);
    const endComputerSpeed = endAttrs.computerSpeed;

    await page.screenshot({ path: 'test-results/J-8-computer-end-speed.png' });

    const ratio = endComputerSpeed / startComputerSpeed;
    expect(
      ratio,
      `Computer speed ratio at 2 min (${ratio.toFixed(3)}) must be approximately 2 (within ±25%) [J-8#4]`
    ).toBeGreaterThanOrEqual(1.5);
    expect(
      ratio,
      `Computer speed ratio at 2 min (${ratio.toFixed(3)}) must be approximately 2 (within ±25%) [J-8#4]`
    ).toBeLessThanOrEqual(2.5);
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// J-8#5: After a ball split both balls follow the shared speed ramp
// ─────────────────────────────────────────────────────────────────────────────
test(
  'after a ball split both balls continue on the shared speed ramp, neither resets its baseline [J-8#5]',
  async ({ page }) => {
    await page.goto('/');
    await waitForCanvas(page);

    // Set elapsed to 60 000 ms (half-time) so the ramp has advanced.
    await setElapsedMs(page, 60_000);
    await page.waitForFunction(
      (expectedMs: number) => {
        const c = document.querySelector('canvas') as HTMLCanvasElement | null;
        if (!c) return false;
        const reported = Number(c.getAttribute('data-game-elapsed-ms') ?? '-1');
        return Math.abs(reported - expectedMs) <= 50;
      },
      60_000,
      { timeout: 5_000 }
    );

    // Read ball1 speed before split.
    const beforeSplit = await readSpeedAttrs(page);
    const speedAt60s = beforeSplit.ballSpeed;
    expect(speedAt60s, 'ball speed at 60 s must be > 0 before split [J-8#5]').toBeGreaterThan(0);

    // Activate ball2 at same elapsed time (simulating a split).
    // Place it in the play area heading upward at the same speed as ball1.
    const canvasH = beforeSplit.canvasH;
    const canvas = page.locator('canvas').first();
    const canvasW = await page.evaluate(() => {
      const c = document.querySelector('canvas') as HTMLCanvasElement | null;
      return c ? Number(c.getAttribute('data-canvas-w')) : 400;
    });

    // Activate ball2 with the speed the ramp currently dictates.
    await setSecondBall(page, Math.round(canvasW * 0.6), Math.round(canvasH * 0.5), 0, speedAt60s);

    await page.screenshot({ path: 'test-results/J-8-split-at-60s.png' });

    // Check that ball2 speed equals ball1 speed (both follow the same ramp).
    const afterSplit = await readSpeedAttrs(page);
    // Both speeds should be close to the ramp speed at 60 s.
    // Allow ±10% tolerance for floating point and ramp interpolation.
    const tolerance = speedAt60s * 0.1 + 0.01;
    expect(
      afterSplit.ball2Speed,
      `After split, ball2 speed (${afterSplit.ball2Speed.toFixed(3)}) should match the ramp speed at 60 s (${speedAt60s.toFixed(3)}) [J-8#5]`
    ).toBeGreaterThanOrEqual(speedAt60s - tolerance);
    expect(
      afterSplit.ball2Speed,
      `After split, ball2 speed (${afterSplit.ball2Speed.toFixed(3)}) should match the ramp speed at 60 s (${speedAt60s.toFixed(3)}) [J-8#5]`
    ).toBeLessThanOrEqual(speedAt60s + tolerance);

    // Now advance to 90 000 ms and check both balls have increased together.
    await setElapsedMs(page, 90_000);
    await page.waitForFunction(
      (expectedMs: number) => {
        const c = document.querySelector('canvas') as HTMLCanvasElement | null;
        if (!c) return false;
        const reported = Number(c.getAttribute('data-game-elapsed-ms') ?? '-1');
        return Math.abs(reported - expectedMs) <= 50;
      },
      90_000,
      { timeout: 5_000 }
    );

    const at90s = await readSpeedAttrs(page);
    const moved2 = await movedPerFrame(page, 'ball2');
    expect(
      Math.abs(moved2 - at90s.ball2Speed),
      `At 90 s ball2 moves ${moved2.toFixed(3)} px a frame, but its reported speed is ${at90s.ball2Speed.toFixed(3)} [J-8#5]`
    ).toBeLessThanOrEqual(at90s.ball2Speed * 0.1);

    await page.screenshot({ path: 'test-results/J-8-split-at-90s.png' });

    // ball1 speed at 90 s must be greater than at 60 s.
    expect(
      at90s.ballSpeed,
      `Ball1 speed at 90 s (${at90s.ballSpeed.toFixed(3)}) must exceed speed at 60 s (${speedAt60s.toFixed(3)}) — it must follow the shared ramp [J-8#5]`
    ).toBeGreaterThan(speedAt60s - 0.001);

    // ball2 speed at 90 s must also be on the same ramp as ball1
    // (both should equal each other within tolerance).
    const rampTolerance = at90s.ballSpeed * 0.15;
    expect(
      at90s.ball2Speed,
      `Ball2 speed at 90 s (${at90s.ball2Speed.toFixed(3)}) must be close to ball1 speed (${at90s.ballSpeed.toFixed(3)}) — both follow the shared ramp [J-8#5]`
    ).toBeGreaterThanOrEqual(at90s.ballSpeed - rampTolerance);
    expect(
      at90s.ball2Speed,
      `Ball2 speed at 90 s (${at90s.ball2Speed.toFixed(3)}) must be close to ball1 speed (${at90s.ballSpeed.toFixed(3)}) — both follow the shared ramp [J-8#5]`
    ).toBeLessThanOrEqual(at90s.ballSpeed + rampTolerance);

    // Neither ball's speed at 90 s should be less than its speed at 60 s
    // (no reset to a lower baseline at the moment of split).
    expect(
      at90s.ball2Speed,
      `Ball2 speed at 90 s (${at90s.ball2Speed.toFixed(3)}) must not have reset below the 60 s speed (${speedAt60s.toFixed(3)}) [J-8#5]`
    ).toBeGreaterThan(speedAt60s * 0.85);

    void canvas; // used above
  }
);
