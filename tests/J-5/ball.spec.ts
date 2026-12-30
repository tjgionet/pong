// Contract for J-5 browser tests.
//
// Expected modules and exports (created by the J-5 implementation):
//
//   src/game.ts
//     - GameState (extended to include ball and game-loop state)
//     - createInitialState(width, height): GameState
//         Ball at top of play area, horizontally centred, vx=0, vy>0
//
// The canvas element must expose ball state via data attributes on the canvas,
// kept up to date by the game loop:
//   data-ball-x       (number, ball centre x in canvas pixels)
//   data-ball-y       (number, ball centre y in canvas pixels)
//   data-ball-vx      (number, horizontal velocity in pixels per frame or per ms)
//   data-ball-vy      (number, vertical velocity — positive = downward)
//   data-ball-speed   (number, scalar speed, sqrt(vx²+vy²))
//   data-ball-active  ('true' | 'false', whether a ball is currently in play)
//   data-lives        (number, lives remaining)
//   data-canvas-w     (number, canvas width in canvas pixels)
//   data-canvas-h     (number, canvas height in canvas pixels)
//
// At game start:
//   data-ball-x ≈ canvasWidth/2
//   data-ball-y < canvasHeight/2   (near the top)
//   data-ball-vx = 0
//   data-ball-vy > 0               (moving downward)
//
// After a life is lost (ball exits bottom):
//   data-ball-active becomes 'false' until a new ball spawns
//   new ball starts at top (y ≈ 0 side), centred, vx=0, vy>0
//   new ball's speed equals the speed the previous ball had when lost
//
// Side-wall bounce:
//   data-ball-vx reverses sign
//   |data-ball-vy| unchanged
//   |data-ball-speed| unchanged
//
// The page must call initRenderer (or equivalent) automatically; no user
// interaction is needed to reach the ball's initial state.

import { test, expect, type Page } from '@playwright/test';

// ─────────────────────────────────────────────────────────────────────────────
// Helper: read all ball/canvas data attributes in one evaluate
// ─────────────────────────────────────────────────────────────────────────────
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

// Wait until canvas has the data-ball-x attribute populated
async function waitForBall(page: Page): Promise<void> {
  await expect(page.locator('canvas').first()).toHaveAttribute('data-ball-x', /^-?\d/, { timeout: 10_000 });
  await expect(page.locator('canvas').first()).toHaveAttribute('data-ball-active', /true|false/, { timeout: 10_000 });
}

// ─────────────────────────────────────────────────────────────────────────────
// J-5#3: Side-wall bounce reverses vx, preserves |vy| and speed
// ─────────────────────────────────────────────────────────────────────────────
test(
  'ball bounces off side walls: vx reverses, vy and speed unchanged [J-5#3]',
  async ({ page }) => {
    await page.goto('/');
    await waitForBall(page);

    const initial = await readBallAttrs(page);

    // We need to get the ball to a side wall with a non-zero vx.
    // Teleport the ball near the right wall with vx>0 (moving right).
    const teleported = await page.evaluate(async (canvasW: number) => {
      const w = window as unknown as Record<string, unknown>;
      if (typeof w['__test_teleportBall'] === 'function') {
        const fn = w['__test_teleportBall'] as (x: number, y: number, vx: number, vy: number) => void;
        // Place near right wall, moving right at speed 5, down at speed 5
        fn(canvasW - 2, 100, 5, 5);
        // The canvas tells of the ball as last drawn: until a frame is drawn, that is the ball before the teleport, which
        // since J-15 may already be moving left.
        for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame);
        return true;
      }
      return false;
    }, initial.canvasW);

    if (!teleported) {
      // Without teleport hook: place the ball at right edge via left-wall approach.
      // Teleport to left wall with vx<0 (moving left)
      await page.evaluate(() => {
        const w = window as unknown as Record<string, unknown>;
        if (typeof w['__test_teleportBall'] === 'function') {
          const fn = w['__test_teleportBall'] as (x: number, y: number, vx: number, vy: number) => void;
          fn(2, 100, -5, 5);
        }
      });
    }

    // Wait for a bounce: vx should become non-zero (or change sign).
    // We capture the state just after the teleport to get the pre-bounce velocity,
    // then wait for vx to change sign.
    const canvas = page.locator('canvas').first();

    // The teleport sets vx to ±5; after a bounce vx sign reverses.
    // Poll until vx has the opposite sign from what we set.
    const bounceSign = teleported ? -1 : 1; // after right-wall bounce vx becomes negative; left-wall -> positive

    const deadline = Date.now() + 5_000;
    let postBounce: BallAttrs | null = null;
    while (Date.now() < deadline) {
      const attrs = await readBallAttrs(page);
      // Look for vx having the expected sign after bounce
      if (bounceSign < 0 && attrs.vx < 0) { postBounce = attrs; break; }
      if (bounceSign > 0 && attrs.vx > 0) { postBounce = attrs; break; }
      await page.waitForTimeout(16);
    }

    expect(postBounce, 'Ball should have bounced off the wall within 5s').not.toBeNull();
    if (!postBounce) return;

    await page.screenshot({ path: 'test-results/J-5-after-side-bounce.png' });

    // vx must have reversed (non-zero, correct sign)
    if (bounceSign < 0) {
      expect(postBounce.vx, 'After right-wall bounce, vx must be negative').toBeLessThan(0);
    } else {
      expect(postBounce.vx, 'After left-wall bounce, vx must be positive').toBeGreaterThan(0);
    }

    // |vy| must be unchanged from what we set (5)
    expect(
      Math.abs(postBounce.vy),
      `|vy| after bounce (${Math.abs(postBounce.vy)}) must equal pre-bounce |vy| (5)`
    ).toBeCloseTo(5, 1);

    // speed must be unchanged from what we set (sqrt(5²+5²) ≈ 7.071)
    const expectedSpeed = Math.sqrt(5 * 5 + 5 * 5);
    expect(
      postBounce.speed,
      `Speed after bounce (${postBounce.speed}) must equal pre-bounce speed (${expectedSpeed.toFixed(3)})`
    ).toBeCloseTo(expectedSpeed, 1);
  }
);
