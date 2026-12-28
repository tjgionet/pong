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
 * Compute expected angle (degrees) from an offset fraction in [-1, +1].
 * Positive = right, negative = left.
 */
function expectedAngle(offsetFraction: number): number {
  return offsetFraction * 70;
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

test(
  'ball hit at leftmost edge of bumper returns at 70° to the left [J-6#2]',
  async ({ page }) => {
    await page.goto('/');
    await waitForCanvas(page);

    const geom = await readBumperGeom(page);
    const leftEdgeX = geom.x; // leftmost edge x
    const radius = 8;
    const speed = 5;

    const attrs = await hitBumperAt(page, leftEdgeX, geom.y, radius, speed);
    await page.screenshot({ path: 'test-results/J-6-left-edge-hit.png' });

    const angleDeg = velocityAngleDeg(attrs.vx, attrs.vy);
    expect(
      Math.abs(angleDeg - (-70)),
      `Left edge hit: expected -70° but got ${angleDeg.toFixed(2)}°`
    ).toBeLessThanOrEqual(2);
  }
);

test(
  'ball hit at rightmost edge of bumper returns at 70° to the right [J-6#3]',
  async ({ page }) => {
    await page.goto('/');
    await waitForCanvas(page);

    const geom = await readBumperGeom(page);
    const rightEdgeX = geom.x + geom.w; // rightmost edge x
    const radius = 8;
    const speed = 5;

    const attrs = await hitBumperAt(page, rightEdgeX, geom.y, radius, speed);
    await page.screenshot({ path: 'test-results/J-6-right-edge-hit.png' });

    const angleDeg = velocityAngleDeg(attrs.vx, attrs.vy);
    expect(
      Math.abs(angleDeg - 70),
      `Right edge hit: expected +70° but got ${angleDeg.toFixed(2)}°`
    ).toBeLessThanOrEqual(2);
  }
);

test(
  'ball hit halfway between centre and left edge (25% offset) returns at 35° left [J-6#4]',
  async ({ page }) => {
    await page.goto('/');
    await waitForCanvas(page);

    const geom = await readBumperGeom(page);
    // 25% left of centre = centre - 25% of half-width
    const quarterLeftX = geom.x + geom.w / 2 - geom.w / 4;
    const radius = 8;
    const speed = 5;

    const attrs = await hitBumperAt(page, quarterLeftX, geom.y, radius, speed);
    await page.screenshot({ path: 'test-results/J-6-quarter-left-hit.png' });

    const angleDeg = velocityAngleDeg(attrs.vx, attrs.vy);
    expect(
      Math.abs(angleDeg - (-35)),
      `25% left hit: expected -35° but got ${angleDeg.toFixed(2)}°`
    ).toBeLessThanOrEqual(2);
  }
);

test(
  'ball hit halfway between centre and right edge (25% offset) returns at 35° right [J-6#5]',
  async ({ page }) => {
    await page.goto('/');
    await waitForCanvas(page);

    const geom = await readBumperGeom(page);
    const quarterRightX = geom.x + geom.w / 2 + geom.w / 4;
    const radius = 8;
    const speed = 5;

    const attrs = await hitBumperAt(page, quarterRightX, geom.y, radius, speed);
    await page.screenshot({ path: 'test-results/J-6-quarter-right-hit.png' });

    const angleDeg = velocityAngleDeg(attrs.vx, attrs.vy);
    expect(
      Math.abs(angleDeg - 35),
      `25% right hit: expected +35° but got ${angleDeg.toFixed(2)}°`
    ).toBeLessThanOrEqual(2);
  }
);

test(
  'bounce angle is linear with hit position: 10% offset returns 7° [J-6#6]',
  async ({ page }) => {
    await page.goto('/');
    await waitForCanvas(page);

    const geom = await readBumperGeom(page);
    const halfWidth = geom.w / 2;
    const centreX = geom.x + halfWidth;
    const radius = 8;
    const speed = 5;

    // Test 10% left and 10% right.
    const cases: Array<{ label: string; ballX: number; wantAngle: number }> = [
      {
        label: '10% left',
        ballX: centreX - 0.1 * halfWidth,
        wantAngle: -7,
      },
      {
        label: '10% right',
        ballX: centreX + 0.1 * halfWidth,
        wantAngle: 7,
      },
    ];

    for (const c of cases) {
      // Navigate fresh each time so bumper position is known and stable.
      await page.goto('/');
      await waitForCanvas(page);
      const g = await readBumperGeom(page);
      const attrs = await hitBumperAt(page, c.ballX, g.y, radius, speed);
      await page.screenshot({ path: `test-results/J-6-10pct-${c.label.replace(' ', '-')}.png` });

      const angleDeg = velocityAngleDeg(attrs.vx, attrs.vy);
      expect(
        Math.abs(angleDeg - c.wantAngle),
        `Linearity (${c.label}): expected ${c.wantAngle}° but got ${angleDeg.toFixed(2)}°`
      ).toBeLessThanOrEqual(2);
    }
  }
);

test(
  'ball grazing only the side of the bumper is treated as a full edge hit at 70° [J-6#7]',
  async ({ page }) => {
    await page.goto('/');
    await waitForCanvas(page);

    const geom = await readBumperGeom(page);
    const radius = 8;
    const speed = 5;

    // A clip/graze: ball centre is OUTSIDE the bumper top face but within the
    // side face. Place the ball so its centre is 1px outside the right edge of
    // the bumper's top face, but the ball's radius reaches into the bumper's
    // side. The ball travels straight down and clips the right side.
    // Ball centre x = bumper right edge + 1 (outside top face), y = bumper top - 1 (approaching from above).
    // For the side-clip we bring the ball at a height where it touches only the side, not the top:
    // bumper top y = geom.y; bumper bottom y = geom.y + geom.h
    // Place ball at geom.y + geom.h/2 (middle of the side) to ensure only-side contact.
    const clipCases: Array<{ label: string; ballX: number; wantAngle: number; ballY: number }> = [
      {
        label: 'right-side clip',
        ballX: geom.x + geom.w + 1,   // 1px right of the right edge top face
        ballY: geom.y + geom.h / 2,   // mid-side
        wantAngle: 70,
      },
      {
        label: 'left-side clip',
        ballX: geom.x - 1,            // 1px left of the left edge top face
        ballY: geom.y + geom.h / 2,
        wantAngle: -70,
      },
    ];

    for (const c of clipCases) {
      await page.goto('/');
      await waitForCanvas(page);
      const g = await readBumperGeom(page);

      // Teleport ball to side-clip position moving straight down.
      await page.evaluate(
        ([x, y, s]: number[]) => {
          const w = window as unknown as Record<string, unknown>;
          const fn = w['__test_teleportBall'] as
            | ((bx: number, by: number, bvx: number, bvy: number) => void)
            | undefined;
          if (!fn) throw new Error('__test_teleportBall not found');
          fn(x, y, 0, s);
        },
        [
          c.label === 'right-side clip' ? g.x + g.w + 1 : g.x - 1,
          g.y + g.h / 2,
          speed,
        ] as number[]
      );

      // Wait for vy to flip (bounce).
      const canvas = page.locator('canvas').first();
      await expect(canvas).toHaveAttribute('data-ball-vy', /^-/, { timeout: 5_000 });

      const attrs = await readBallAttrs(page);
      await page.screenshot({ path: `test-results/J-6-clip-${c.label.replace(' ', '-')}.png` });

      const angleDeg = velocityAngleDeg(attrs.vx, attrs.vy);
      expect(
        Math.abs(angleDeg - c.wantAngle),
        `Clip (${c.label}): expected ${c.wantAngle}° but got ${angleDeg.toFixed(2)}°`
      ).toBeLessThanOrEqual(2);
    }
  }
);
