// Contract for J-6 tests.
//
// Expected modules and exports (created by J-6 implementation):
//
//   src/physics.ts (or augmented src/game.ts / src/renderer.ts)
//     - computeBounceAngle(offsetFraction: number): number
//         offsetFraction: signed fraction of half-width, range [-1, +1]
//           -1 = leftmost edge, 0 = centre, +1 = rightmost edge
//         returns angle in degrees:
//           0° at centre (straight back / upward),
//           +70° at right edge (to the right of straight back),
//           -70° at left edge (to the left of straight back),
//           linear interpolation between.
//
//   The canvas element exposes the following data attributes (kept current by
//   the game loop, also updated after every bumper collision):
//     data-ball-vx  (pixels/frame, positive = rightward)
//     data-ball-vy  (pixels/frame, positive = downward)
//
//   window.__test_teleportBall(x, y, vx, vy) is available (from J-5) so the
//   ball can be placed just above the bumper, moving downward, at any x.
//
//   After the ball collides with the player bumper, data-ball-vy becomes
//   negative (upward), and data-ball-vx corresponds to the bounce angle
//   computed from the hit position on the bumper.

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

async function waitForCanvas(page: Page): Promise<void> {
  await expect(page.locator('canvas').first()).toHaveAttribute(
    'data-ball-active', /true|false/, { timeout: 10_000 }
  );
  await expect(page.locator('canvas').first()).toHaveAttribute(
    'data-player-bumper-x', /^-?\d/, { timeout: 10_000 }
  );
}

// Read player bumper geometry from the canvas data attributes.
interface BumperGeom {
  x: number;
  y: number;
  w: number;
  h: number;
}
async function readBumperGeom(page: Page): Promise<BumperGeom> {
  return page.evaluate(() => {
    const c = document.querySelector('canvas') as HTMLCanvasElement | null;
    if (!c) throw new Error('No canvas found');
    return {
      x: Number(c.getAttribute('data-player-bumper-x')),
      y: Number(c.getAttribute('data-player-bumper-y')),
      w: Number(c.getAttribute('data-player-bumper-w') ?? c.getAttribute('data-player-bumper-width') ?? '80'),
      h: Number(c.getAttribute('data-player-bumper-h')),
    };
  });
}

/**
 * Teleport the ball to just above the player bumper at a given x position,
 * moving straight down, then wait for vy to become negative (bounce happened).
 * Returns the post-bounce BallAttrs.
 */
async function hitBumperAt(
  page: Page,
  ballX: number,
  bumperY: number,
  radius: number,
  speed: number,
): Promise<BallAttrs> {
  // Place ball one pixel above the bumper top face, moving straight down.
  await page.evaluate(
    ([x, y, s]: number[]) => {
      const w = window as unknown as Record<string, unknown>;
      const fn = w['__test_teleportBall'] as
        | ((bx: number, by: number, bvx: number, bvy: number) => void)
        | undefined;
      if (!fn) throw new Error('__test_teleportBall not found');
      fn(x, y, 0, s);
    },
    [ballX, bumperY - radius - 1, speed] as number[]
  );

  // Wait for vy to flip to negative (ball bounced upward).
  const canvas = page.locator('canvas').first();
  await expect(canvas).toHaveAttribute('data-ball-vy', /^-/, { timeout: 5_000 });

  return readBallAttrs(page);
}

/**
 * Convert vx/vy to angle in degrees from straight-up (negative vy direction).
 * Returns positive for rightward, negative for leftward.
 */
function velocityAngleDeg(vx: number, vy: number): number {
  // After bounce, vy < 0 (upward). Angle from straight up = atan2(vx, -vy).
  return (Math.atan2(vx, -vy) * 180) / Math.PI;
}

// ─── tests ───────────────────────────────────────────────────────────────────

test(
  'ball hit at bumper centre returns straight back at 0° [J-6#1]',
  async ({ page }) => {
    await page.goto('/');
    await waitForCanvas(page);

    const geom = await readBumperGeom(page);
    const centreX = geom.x + geom.w / 2;
    const radius = 8; // matches BALL_RADIUS in game.ts
    const speed = 5;

    const attrs = await hitBumperAt(page, centreX, geom.y, radius, speed);
    await page.screenshot({ path: 'test-results/J-6-centre-hit.png' });

    const angleDeg = velocityAngleDeg(attrs.vx, attrs.vy);
    expect(
      Math.abs(angleDeg),
      `Centre hit: expected 0° but got ${angleDeg.toFixed(2)}°`
    ).toBeLessThanOrEqual(1);
  }
);
