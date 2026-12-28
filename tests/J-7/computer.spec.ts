// Contract for J-7 tests.
//
// Expected modules and exports (created by the J-7 implementation):
//
//   src/computer.ts  (or augmented src/renderer.ts / src/game.ts)
//     - moveComputerBumper(state: GameState): void
//         Mutates state.computerBumper.x so that the bumper's centre aligns
//         with the tracked ball's x-coordinate, clamped so the bumper never
//         extends past the left or right edge of the play area.
//       Rules:
//         - One active ball   → track that ball.
//         - Two active balls  → track the one whose y is smallest (closest to
//           the top / computer's bumper).
//         - Equidistant       → track either (implementation's choice).
//         - Ball moving away  → still track the ball's current x every tick.
//         - Clamp left edge   → computerBumper.x >= 0.
//         - Clamp right edge  → computerBumper.x + width <= canvasWidth.
//
// The canvas element exposes the computer bumper's position via:
//   data-computer-bumper-x  (number, left edge x in canvas pixels)
//   data-computer-bumper-y  (number, top edge y in canvas pixels)
//   data-computer-bumper-h  (number, height in canvas pixels)
//   data-computer-bumper-w  (number, width in canvas pixels)
//
// In the browser the game loop calls moveComputerBumper on every tick.
//
// window.__test_teleportBall(x, y, vx, vy) is available from J-5.
// window.__test_setSecondBall(x, y, vx, vy) activates a second ball at (x,y)
//   with velocity (vx,vy) – added by J-7 implementation.
//
// The computer bumper NEVER lets a tracked ball pass the top boundary.
// (Verified by watching data-ball-y: once the ball is heading upward the
//  computer bumper must reflect it before it reaches y < 0.)

import { test, expect, type Page } from '@playwright/test';

// ─── helpers ─────────────────────────────────────────────────────────────────

interface BallAttrs {
  x: number;
  y: number;
  vx: number;
  vy: number;
  speed: number;
  active: boolean;
  lives: number;
  canvasW: number;
  canvasH: number;
}

async function readBallAttrs(page: Page): Promise<BallAttrs> {
  return page.evaluate(() => {
    const c = document.querySelector('canvas') as HTMLCanvasElement | null;
    if (!c) throw new Error('No canvas found');
    return {
      x:       Number(c.getAttribute('data-ball-x')),
      y:       Number(c.getAttribute('data-ball-y')),
      vx:      Number(c.getAttribute('data-ball-vx')),
      vy:      Number(c.getAttribute('data-ball-vy')),
      speed:   Number(c.getAttribute('data-ball-speed')),
      active:  c.getAttribute('data-ball-active') === 'true',
      lives:   Number(c.getAttribute('data-lives')),
      canvasW: Number(c.getAttribute('data-canvas-w')),
      canvasH: Number(c.getAttribute('data-canvas-h')),
    };
  });
}

interface ComputerBumperAttrs {
  x: number;
  y: number;
  w: number;
  h: number;
}

async function readComputerBumper(page: Page): Promise<ComputerBumperAttrs> {
  return page.evaluate(() => {
    const c = document.querySelector('canvas') as HTMLCanvasElement | null;
    if (!c) throw new Error('No canvas found');
    return {
      x: Number(c.getAttribute('data-computer-bumper-x')),
      y: Number(c.getAttribute('data-computer-bumper-y')),
      w: Number(c.getAttribute('data-computer-bumper-w')),
      h: Number(c.getAttribute('data-computer-bumper-h')),
    };
  });
}

async function waitForCanvas(page: Page): Promise<void> {
  await expect(page.locator('canvas').first()).toHaveAttribute(
    'data-ball-active', /true|false/, { timeout: 10_000 }
  );
  await expect(page.locator('canvas').first()).toHaveAttribute(
    'data-computer-bumper-x', /^-?\d/, { timeout: 10_000 }
  );
}

/** Teleport the primary ball via the exposed hook. */
async function teleportBall(
  page: Page,
  x: number, y: number, vx: number, vy: number
): Promise<void> {
  await page.evaluate(
    ([bx, by, bvx, bvy]: number[]) => {
      const w = window as unknown as Record<string, unknown>;
      const fn = w['__test_teleportBall'] as
        | ((a: number, b: number, c: number, d: number) => void)
        | undefined;
      if (!fn) throw new Error('__test_teleportBall not found');
      fn(bx, by, bvx, bvy);
    },
    [x, y, vx, vy] as number[]
  );
}

/** Activate a second ball via the exposed hook. */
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

/**
 * Wait until the computer bumper's x has settled near a target ballX
 * (bumper centre ≈ ballX), with a timeout.
 */
async function waitForBumperAlignment(
  page: Page,
  targetBallX: number,
  bumperW: number,
  tolerancePx: number,
  timeoutMs: number
): Promise<{ aligned: boolean; finalX: number }> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const cb = await readComputerBumper(page);
    const bumperCentreX = cb.x + bumperW / 2;
    if (Math.abs(bumperCentreX - targetBallX) <= tolerancePx) {
      return { aligned: true, finalX: cb.x };
    }
    await page.waitForTimeout(16);
  }
  const cb = await readComputerBumper(page);
  return { aligned: false, finalX: cb.x };
}

// ─────────────────────────────────────────────────────────────────────────────
// J-7#1: One ball in play → computer bumper aligns and reflects the ball
// ─────────────────────────────────────────────────────────────────────────────
test(
  'with one ball the computer bumper aligns with it and returns it [J-7#1]',
  async ({ page }) => {
    await page.goto('/');
    await waitForCanvas(page);

    const initial = await readBallAttrs(page);
    const cb = await readComputerBumper(page);
    const canvasW = initial.canvasW;

    // Place ball at a known x (25% from left), moving upward toward computer bumper.
    const targetX = Math.round(canvasW * 0.25);
    const bumperTopY = cb.y + cb.h;
    // Start the ball below the computer bumper, moving upward at speed 4.
    const startY = bumperTopY + 50;
    await teleportBall(page, targetX, startY, 0, -4);

    await page.screenshot({ path: 'test-results/J-7-one-ball-before-align.png' });

    // Wait for bumper to align: centre should approach targetX.
    const { aligned } = await waitForBumperAlignment(page, targetX, cb.w, cb.w / 2 + 1, 3_000);
    expect(aligned, `Computer bumper should align its centre with ball at x=${targetX}`).toBe(true);

    // Ball should be reflected (vy > 0 again) without passing the top boundary (y < 0).
    // Poll until vy becomes positive (ball reflected) or ball.y < 0 (ball escaped).
    const canvas = page.locator('canvas').first();
    const deadline = Date.now() + 5_000;
    let reflected = false;
    let escaped = false;
    while (Date.now() < deadline) {
      const attrs = await readBallAttrs(page);
      if (attrs.y < 0) { escaped = true; break; }
      if (attrs.vy > 0) { reflected = true; break; }
      await page.waitForTimeout(16);
    }

    await page.screenshot({ path: 'test-results/J-7-one-ball-after-reflect.png' });

    expect(escaped, 'Ball must not pass the top boundary (y < 0)').toBe(false);
    expect(reflected, 'Ball must be reflected upward by the computer bumper').toBe(true);
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// J-7#2: Two balls in play → track ball closest to top; neither passes boundary
// ─────────────────────────────────────────────────────────────────────────────
test(
  'with two balls the computer bumper tracks the one closest to the top and returns both [J-7#2]',
  async ({ page }) => {
    await page.goto('/');
    await waitForCanvas(page);

    const initial = await readBallAttrs(page);
    const cb = await readComputerBumper(page);
    const canvasW = initial.canvasW;
    const bumperTopY = cb.y + cb.h;

    // Ball 1: close to top (small y), at 30% x, moving upward.
    const ball1X = Math.round(canvasW * 0.30);
    const ball1Y = bumperTopY + 20; // very close to computer bumper
    await teleportBall(page, ball1X, ball1Y, 0, -3);

    // Ball 2: farther from top (larger y), at 70% x, also moving upward.
    const ball2X = Math.round(canvasW * 0.70);
    const ball2Y = bumperTopY + 120; // farther away
    await setSecondBall(page, ball2X, ball2Y, 0, -3);

    await page.screenshot({ path: 'test-results/J-7-two-balls-before-align.png' });

    // The bumper should align with ball1 (closest to top = smallest y).
    const { aligned } = await waitForBumperAlignment(page, ball1X, cb.w, cb.w / 2 + 1, 3_000);
    expect(
      aligned,
      `Computer bumper should track ball1 (closer to top, x=${ball1X}) not ball2 (x=${ball2X})`
    ).toBe(true);

    // Neither ball should exit through the top (y < 0) while balls are active.
    // Monitor for 2 seconds: check that no ball has y < 0.
    const ballEscapedTop = await page.evaluate((): Promise<boolean> => {
      return new Promise(resolve => {
        const start = Date.now();
        function check() {
          const c = document.querySelector('canvas') as HTMLCanvasElement;
          const ball1y = Number(c.getAttribute('data-ball-y'));
          const ball2y = Number(c.getAttribute('data-ball2-y') ?? '999');
          if (ball1y < 0 || ball2y < 0) { resolve(true); return; }
          if (Date.now() - start > 2000) { resolve(false); return; }
          requestAnimationFrame(check);
        }
        check();
      });
    });

    await page.screenshot({ path: 'test-results/J-7-two-balls-after.png' });
    expect(ballEscapedTop, 'No ball should pass the top boundary (y < 0)').toBe(false);
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// J-7#3: Equidistant two balls → bumper tracks one and returns both
// ─────────────────────────────────────────────────────────────────────────────
test(
  'when two balls are equidistant from the top the bumper tracks one and returns both [J-7#3]',
  async ({ page }) => {
    await page.goto('/');
    await waitForCanvas(page);

    const initial = await readBallAttrs(page);
    const cb = await readComputerBumper(page);
    const canvasW = initial.canvasW;
    const bumperTopY = cb.y + cb.h;

    // Both balls at the same y, different x, both heading upward at the same speed.
    const sameY = bumperTopY + 60;
    const ball1X = Math.round(canvasW * 0.25);
    const ball2X = Math.round(canvasW * 0.75);
    await teleportBall(page, ball1X, sameY, 0, -3);
    await setSecondBall(page, ball2X, sameY, 0, -3);

    await page.screenshot({ path: 'test-results/J-7-equidistant-before.png' });

    // The bumper should align with EITHER ball1X or ball2X (not stuck in the middle).
    const deadline = Date.now() + 3_000;
    let tracked: 'ball1' | 'ball2' | 'neither' = 'neither';
    while (Date.now() < deadline) {
      const c = await readComputerBumper(page);
      const centre = c.x + c.w / 2;
      const tolerance = c.w / 2 + 1;
      if (Math.abs(centre - ball1X) <= tolerance) { tracked = 'ball1'; break; }
      if (Math.abs(centre - ball2X) <= tolerance) { tracked = 'ball2'; break; }
      await page.waitForTimeout(16);
    }

    expect(
      tracked === 'ball1' || tracked === 'ball2',
      'Bumper must track one of the two equidistant balls'
    ).toBe(true);

    // Neither ball should exit through the top.
    const ballEscapedTop = await page.evaluate((): Promise<boolean> => {
      return new Promise(resolve => {
        const start = Date.now();
        function check() {
          const c = document.querySelector('canvas') as HTMLCanvasElement;
          const ball1y = Number(c.getAttribute('data-ball-y'));
          const ball2y = Number(c.getAttribute('data-ball2-y') ?? '999');
          if (ball1y < 0 || ball2y < 0) { resolve(true); return; }
          if (Date.now() - start > 2000) { resolve(false); return; }
          requestAnimationFrame(check);
        }
        check();
      });
    });

    await page.screenshot({ path: 'test-results/J-7-equidistant-after.png' });
    expect(ballEscapedTop, 'No ball should pass the top boundary (y < 0) even when equidistant').toBe(false);
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// J-7#4: Ball moving away (downward) → bumper still tracks that ball's x
// ─────────────────────────────────────────────────────────────────────────────
test(
  'when ball moves away downward the computer bumper continues to track its x [J-7#4]',
  async ({ page }) => {
    await page.goto('/');
    await waitForCanvas(page);

    const initial = await readBallAttrs(page);
    const cb = await readComputerBumper(page);
    const canvasW = initial.canvasW;

    // Place ball moving downward (away from computer bumper) at 70% x.
    const ballX = Math.round(canvasW * 0.70);
    const ballY = cb.y + cb.h + 80; // below the computer bumper, heading down
    await teleportBall(page, ballX, ballY, 0, 4);

    await page.screenshot({ path: 'test-results/J-7-ball-moving-away-before.png' });

    // Wait a few ticks for the bumper to react.
    // The bumper must align even though ball is moving away.
    const { aligned } = await waitForBumperAlignment(page, ballX, cb.w, cb.w / 2 + 1, 3_000);

    await page.screenshot({ path: 'test-results/J-7-ball-moving-away-after.png' });

    expect(
      aligned,
      `Computer bumper should track ball moving away downward at x=${ballX}`
    ).toBe(true);

    // Now move ball to a new x (also moving downward) and confirm bumper follows.
    const newBallX = Math.round(canvasW * 0.20);
    await teleportBall(page, newBallX, ballY, 0, 4);

    const { aligned: alignedAfterMove } = await waitForBumperAlignment(
      page, newBallX, cb.w, cb.w / 2 + 1, 3_000
    );

    await page.screenshot({ path: 'test-results/J-7-ball-moving-away-new-x.png' });

    expect(
      alignedAfterMove,
      `Computer bumper must follow ball's new x=${newBallX} even when moving downward`
    ).toBe(true);
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// J-7#5: Computer bumper never extends past left or right edge
// ─────────────────────────────────────────────────────────────────────────────
test(
  'the computer bumper never extends past the left or right edge of the play area [J-7#5]',
  async ({ page }) => {
    await page.goto('/');
    await waitForCanvas(page);

    const initial = await readBallAttrs(page);
    const canvasW = initial.canvasW;

    // Test cases: ball at extreme left edge and extreme right edge,
    // both moving upward (toward the computer bumper).
    const cases = [
      { label: 'ball at left edge (x=0)',         ballX: 0 },
      { label: 'ball at right edge (x=canvasW)',   ballX: canvasW },
    ];

    for (const c of cases) {
      await page.goto('/');
      await waitForCanvas(page);

      const cb = await readComputerBumper(page);
      const bumperTopY = cb.y + cb.h;

      // Place ball at the extreme edge, heading upward.
      await teleportBall(page, c.ballX, bumperTopY + 30, 0, -3);

      // Wait for bumper to respond (a few animation frames).
      const deadline = Date.now() + 2_000;
      while (Date.now() < deadline) {
        const updated = await readComputerBumper(page);
        // Check clamping is maintained.
        expect(
          updated.x,
          `[${c.label}] Computer bumper left edge (x=${updated.x}) must be >= 0`
        ).toBeGreaterThanOrEqual(0);
        expect(
          updated.x + updated.w,
          `[${c.label}] Computer bumper right edge (x=${updated.x}+w=${updated.w}) must be <= canvasW=${canvasW}`
        ).toBeLessThanOrEqual(canvasW);
        await page.waitForTimeout(32);
      }

      await page.screenshot({
        path: `test-results/J-7-clamp-${c.label.replace(/[^a-z0-9]/gi, '-')}.png`,
      });
    }
  }
);
