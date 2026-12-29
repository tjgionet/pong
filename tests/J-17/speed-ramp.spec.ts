// Tests for J-17: Remove computer bumper speed ramp
// Contract:
//   src/renderer.ts exposes on the canvas element:
//     data-computer-speed  – the constant speed value used for the computer bumper
//     data-game-elapsed-ms – the elapsed ms as seen by the game loop
//   window.__test_setElapsedMs(ms: number) – override elapsed ms for testing
//   window.__test_teleportBall(x, y, vx, vy) – place ball at an arbitrary position
//
// J-17#1: data-computer-speed is constant across elapsed times 0,20,40,60,80,100,120 s
// J-17#2: computer bumper lines up with the ball and returns it throughout the game

import { test, expect, type Page } from '@playwright/test';

async function waitForCanvas(page: Page): Promise<void> {
  await expect(page.locator('canvas').first()).toHaveAttribute(
    'data-ball-active', /true|false/, { timeout: 10_000 }
  );
  await expect(page.locator('canvas').first()).toHaveAttribute(
    'data-computer-speed', /^-?\d/, { timeout: 10_000 }
  );
}

async function setElapsedMs(page: Page, ms: number): Promise<void> {
  await page.evaluate((ms: number) => {
    const fn = (window as unknown as Record<string, unknown>)['__test_setElapsedMs'] as
      ((ms: number) => void) | undefined;
    if (!fn) throw new Error('__test_setElapsedMs not found');
    fn(ms);
  }, ms);
}

async function readComputerSpeed(page: Page): Promise<number> {
  return page.evaluate(() => {
    const c = document.querySelector('canvas') as HTMLCanvasElement | null;
    if (!c) throw new Error('No canvas found');
    return Number(c.getAttribute('data-computer-speed'));
  });
}

async function waitForElapsedMs(page: Page, targetMs: number): Promise<void> {
  await page.waitForFunction(
    (expected: number) => {
      const c = document.querySelector('canvas') as HTMLCanvasElement | null;
      if (!c) return false;
      const reported = Number(c.getAttribute('data-game-elapsed-ms') ?? '-1');
      return Math.abs(reported - expected) <= 100;
    },
    targetMs,
    { timeout: 5_000 }
  );
}

async function teleportBall(
  page: Page, x: number, y: number, vx: number, vy: number
): Promise<void> {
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

// J-17#1: data-computer-speed holds the same constant value at every elapsed
// time sample from 0 to 120 seconds.
test(
  'data-computer-speed attribute holds the same constant value at elapsed times 0,20,40,60,80,100,120 seconds [J-17#1]',
  async ({ page }) => {
    await page.goto('/');
    await waitForCanvas(page);

    const samples = [0, 20_000, 40_000, 60_000, 80_000, 100_000, 120_000];
    const speeds: number[] = [];

    for (const ms of samples) {
      await setElapsedMs(page, ms);
      await waitForElapsedMs(page, ms);
      const speed = await readComputerSpeed(page);
      speeds.push(speed);
      await page.screenshot({ path: `test-results/J-17-speed-at-${ms}ms.png` });
    }

    // Every speed reading must be a positive finite number.
    for (let i = 0; i < samples.length; i++) {
      expect(
        isFinite(speeds[i]) && speeds[i] > 0,
        `data-computer-speed at ${samples[i]}ms must be a positive finite number, got ${speeds[i]} [J-17#1]`
      ).toBe(true);
    }

    // All readings must equal the first reading (constant – no ramp).
    const baseline = speeds[0];
    for (let i = 1; i < samples.length; i++) {
      expect(
        speeds[i],
        `data-computer-speed at ${samples[i]}ms (${speeds[i]}) must equal the value at 0ms (${baseline}) – speed must not grow over time [J-17#1]`
      ).toBe(baseline);
    }
  }
);

// J-17#2: The computer bumper tracks and returns the ball from game start to end,
// and the speed value never grows over time (confirmed by observing actual bumper
// alignment and ball reflection, not just the attribute).
test(
  'computer bumper lines up with the ball it tracks from start to end, returning it, with no growing speed [J-17#2]',
  async ({ page }) => {
    await page.goto('/');
    await waitForCanvas(page);

    // We test at several elapsed-time checkpoints spanning the full game.
    // At each checkpoint we place the ball heading toward the computer bumper
    // and confirm: (a) the bumper aligns, (b) the ball is reflected, (c)
    // data-computer-speed has not grown compared to the value at 0 s.

    const speedAt0 = await readComputerSpeed(page);

    const checkpoints = [
      { ms: 0,       label: 'start (0s)' },
      { ms: 30_000,  label: '30s' },
      { ms: 60_000,  label: '60s' },
      { ms: 90_000,  label: '90s' },
      { ms: 119_000, label: 'near-end (119s)' },
    ];

    for (const cp of checkpoints) {
      // Set elapsed time for this checkpoint.
      await setElapsedMs(page, cp.ms);
      await waitForElapsedMs(page, cp.ms);

      // Confirm speed has not grown.
      const speedNow = await readComputerSpeed(page);
      expect(
        speedNow,
        `data-computer-speed at ${cp.label} (${speedNow}) must equal the constant value at 0s (${speedAt0}) – speed must not grow [J-17#2]`
      ).toBe(speedAt0);

      // Place the ball heading upward toward the computer bumper.
      const attrs = await page.evaluate(() => {
        const c = document.querySelector('canvas') as HTMLCanvasElement | null;
        if (!c) throw new Error('no canvas');
        return {
          canvasW: Number(c.getAttribute('data-canvas-w')),
          bumperX: Number(c.getAttribute('data-computer-bumper-x')),
          bumperY: Number(c.getAttribute('data-computer-bumper-y')),
          bumperW: Number(c.getAttribute('data-computer-bumper-w')),
          bumperH: Number(c.getAttribute('data-computer-bumper-h')),
        };
      });

      // Target a ball x that is clearly not at the bumper's current centre,
      // so that alignment is observable.
      const targetBallX = Math.round(attrs.canvasW * 0.35);
      const startBallY = attrs.bumperY + attrs.bumperH + 60;

      await teleportBall(page, targetBallX, startBallY, 0, -4);

      // Wait for the bumper centre to align with the ball's x.
      const bumperAligned = await page.waitForFunction(
        ([bx, bw]: number[]) => {
          const c = document.querySelector('canvas') as HTMLCanvasElement | null;
          if (!c) return false;
          const cx = Number(c.getAttribute('data-computer-bumper-x'));
          const centre = cx + bw / 2;
          return Math.abs(centre - bx) <= bw / 2 + 2;
        },
        [targetBallX, attrs.bumperW] as number[],
        { timeout: 3_000 }
      ).then(() => true).catch(() => false);

      expect(
        bumperAligned,
        `Computer bumper must align with ball at x=${targetBallX} at ${cp.label} [J-17#2]`
      ).toBe(true);

      // Now wait for the ball to be reflected (vy > 0 means bounced downward).
      // Also check it did not escape through the top (y < 0).
      const reflectionResult = await page.waitForFunction(
        () => {
          const c = document.querySelector('canvas') as HTMLCanvasElement | null;
          if (!c) return null;
          const vy = Number(c.getAttribute('data-ball-vy'));
          const y  = Number(c.getAttribute('data-ball-y'));
          if (y < 0) return 'escaped';
          if (vy > 0) return 'reflected';
          return null; // keep waiting
        },
        undefined,
        { timeout: 3_000 }
      ).then(h => h.jsonValue()).catch(() => 'timeout');

      await page.screenshot({ path: `test-results/J-17-align-${cp.label.replace(/[^a-z0-9]/gi, '-')}.png` });

      expect(
        reflectionResult,
        `Ball must be reflected (not escape or timeout) by computer bumper at ${cp.label} [J-17#2]`
      ).toBe('reflected');
    }
  }
);
