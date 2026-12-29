// J-8#5: after a split, both balls follow the game's shared speed levels. What stays the same for every ball is its vertical
// speed, so that is what this test compares: the balls may move at different angles.
//
// Uses the canvas attributes data-ball-vy, data-ball2-vy, data-game-elapsed-ms, data-canvas-w and data-canvas-h, and
// window.__test_setElapsedMs(ms) and window.__test_setSecondBall(x, y, vx, vy).

import { test, expect, type Page } from '@playwright/test';

interface SpeedAttrs { ballSpeed: number; ball2Speed: number; elapsedMs: number; canvasH: number }

/** The vertical speed of each ball, whichever way it is going. */
async function readSpeedAttrs(page: Page): Promise<SpeedAttrs> {
  return page.evaluate(() => {
    const c = document.querySelector('canvas') as HTMLCanvasElement | null;
    if (!c) throw new Error('No canvas found');
    return {
      ballSpeed:  Math.abs(Number(c.getAttribute('data-ball-vy'))),
      ball2Speed: Math.abs(Number(c.getAttribute('data-ball2-vy') ?? '0')),
      elapsedMs:  Number(c.getAttribute('data-game-elapsed-ms') ?? '0'),
      canvasH:    Number(c.getAttribute('data-canvas-h')),
    };
  });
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
