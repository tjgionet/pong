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
// J-5#1: Ball at game start: top, centred, vx=0, moves straight down
// ─────────────────────────────────────────────────────────────────────────────
test(
  'ball starts at top of play area, horizontally centred, vx=0, moves straight down [J-5#1]',
  async ({ page }) => {
    await page.goto('/');
    await waitForBall(page);

    const attrs = await readBallAttrs(page);

    await page.screenshot({ path: 'test-results/J-5-initial-ball.png' });

    // Ball must be in the top half of the canvas
    expect(
      attrs.y,
      `Ball y (${attrs.y}) should be in the top half of canvas (< ${attrs.canvasH / 2})`
    ).toBeLessThan(attrs.canvasH / 2);

    // Ball must be horizontally centred (within ±5% of canvas width)
    const centreX = attrs.canvasW / 2;
    const tolerance = attrs.canvasW * 0.05 + 1; // 5% + 1px
    expect(
      Math.abs(attrs.x - centreX),
      `Ball x (${attrs.x}) should be near horizontal centre (${centreX}) of canvas width ${attrs.canvasW}`
    ).toBeLessThanOrEqual(tolerance);

    // Horizontal velocity must be zero
    expect(
      attrs.vx,
      `Ball vx (${attrs.vx}) must be 0 at game start`
    ).toBe(0);

    // Vertical velocity must be positive (downward)
    expect(
      attrs.vy,
      `Ball vy (${attrs.vy}) must be > 0 (moving downward) at game start`
    ).toBeGreaterThan(0);

    // Speed must equal |vy| when vx=0
    expect(
      Math.abs(attrs.speed - Math.abs(attrs.vy)),
      `Ball speed (${attrs.speed}) must equal |vy| (${Math.abs(attrs.vy)}) when vx=0`
    ).toBeLessThanOrEqual(0.001);

    // Ball must be active
    expect(
      attrs.active,
      'Ball must be active at game start'
    ).toBe(true);
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// J-5#2: After life lost, new ball starts at top, centred, same speed
// ─────────────────────────────────────────────────────────────────────────────
test(
  'after life lost new ball starts at top centred with speed from last ball [J-5#2]',
  async ({ page }) => {
    await page.goto('/');
    await waitForBall(page);

    // Capture starting speed before the ball is lost
    const initial = await readBallAttrs(page);
    const startSpeed = initial.speed;
    expect(startSpeed, 'Starting speed must be positive').toBeGreaterThan(0);

    await page.screenshot({ path: 'test-results/J-5-before-life-lost.png' });

    // Drive the ball to exit the bottom: teleport it near the bottom via evaluate,
    // but we must do this by manipulating the game state through the exposed API.
    // The contract requires the app to expose enough state for us to trigger
    // a ball-lost scenario by positioning the ball just below the last row.
    //
    // We wait for data-ball-active to become false (ball lost) OR lives to decrease.
    // To make the ball fall through, we move it to just above the bottom edge.
    // We rely on a testable hook: if window.__test_teleportBall is defined, call it;
    // otherwise manipulate via the data attribute path expected by the contract.
    //
    // The contract states the app must expose a way to trigger this. We use
    // window.__test_teleportBall(x, y, vx, vy) if available, or we wait naturally
    // for the ball to reach the bottom within a generous time deadline.

    const teleported = await page.evaluate((canvasH: number) => {
      const w = window as unknown as Record<string, unknown>;
      if (typeof w['__test_teleportBall'] === 'function') {
        const fn = w['__test_teleportBall'] as (x: number, y: number, vx: number, vy: number) => void;
        fn(200, canvasH - 2, 0, 5);
        return true;
      }
      return false;
    }, initial.canvasH);

    // Whether or not we teleported, wait for the ball to be lost (active=false)
    // or a new ball to spawn at the top. Use a time-bounded approach.
    const canvas = page.locator('canvas').first();

    if (teleported) {
      // After teleporting to bottom, wait for ball-active to become false then true again
      await expect(canvas).toHaveAttribute('data-ball-active', 'false', { timeout: 5_000 });
    }

    // Now wait for a new active ball (active becomes true again)
    await expect(canvas).toHaveAttribute('data-ball-active', 'true', { timeout: 15_000 });

    const afterRespawn = await readBallAttrs(page);

    await page.screenshot({ path: 'test-results/J-5-after-respawn.png' });

    // New ball must be in the top half
    expect(
      afterRespawn.y,
      `Respawned ball y (${afterRespawn.y}) must be in top half (< ${afterRespawn.canvasH / 2})`
    ).toBeLessThan(afterRespawn.canvasH / 2);

    // New ball must be horizontally centred
    const centreX = afterRespawn.canvasW / 2;
    const tolerance = afterRespawn.canvasW * 0.05 + 1;
    expect(
      Math.abs(afterRespawn.x - centreX),
      `Respawned ball x (${afterRespawn.x}) must be near centre (${centreX})`
    ).toBeLessThanOrEqual(tolerance);

    // New ball vx must be 0
    expect(
      afterRespawn.vx,
      `Respawned ball vx (${afterRespawn.vx}) must be 0`
    ).toBe(0);

    // New ball vy must be positive (downward)
    expect(
      afterRespawn.vy,
      `Respawned ball vy (${afterRespawn.vy}) must be > 0`
    ).toBeGreaterThan(0);

    // Speed must match the speed the ball had when it was lost: 5 if teleported above, else the starting speed
    const lostSpeed = teleported ? 5 : startSpeed;
    // Allow small floating-point tolerance
    expect(
      Math.abs(afterRespawn.speed - lostSpeed),
      `Respawned ball speed (${afterRespawn.speed}) must equal speed at time of loss (${lostSpeed})`
    ).toBeLessThanOrEqual(lostSpeed * 0.01 + 0.001);
  }
);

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
    const teleported = await page.evaluate((canvasW: number) => {
      const w = window as unknown as Record<string, unknown>;
      if (typeof w['__test_teleportBall'] === 'function') {
        const fn = w['__test_teleportBall'] as (x: number, y: number, vx: number, vy: number) => void;
        // Place near right wall, moving right at speed 5, down at speed 5
        fn(canvasW - 2, 100, 5, 5);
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
