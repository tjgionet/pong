// Contract for J-12 browser tests.
//
// All implementation lives under src/ (anchors: src/).
// Requires J-9 (lives system, game loop, drain hooks).
//
// J-12 adds obstacles to the game. Expected additions to src/renderer.ts or
// new module(s) under src/ (e.g. src/obstacles.ts):
//
// canvas data attributes (kept current by game loop):
//   data-obstacles-active  — 'true' | 'false': true when >= 1 obstacle is visible
//   data-obstacle-count    — number of currently active obstacles (0, 1, 2, or 3)
//   data-obstacle-0-x      — x of first obstacle (canvas pixels)
//   data-obstacle-0-y      — y of first obstacle (canvas pixels)
//   data-obstacle-0-w      — width of first obstacle
//   data-obstacle-0-h      — height of first obstacle
//   data-obstacle-1-x, data-obstacle-1-y, data-obstacle-1-w, data-obstacle-1-h
//   data-obstacle-2-x, data-obstacle-2-y, data-obstacle-2-w, data-obstacle-2-h
//   data-timer             — elapsed ticks since game start (already exists)
//   data-game-over         — 'true' | 'false' (already exists)
//
// window.__test_setElapsedMs(ms)  — overrides elapsed time for scoring AND
//   obstacle-threshold detection (already exists from J-10)
// window.__test_drainBall()       — drain primary ball (already exists from J-9)
// window.__test_teleportBall(x,y,vx,vy) — teleport primary ball (already exists)
//
// Obstacle positions are pre-assigned at game start (not randomly chosen on the
// tick the obstacle appears). The three obstacle positions satisfy:
//   - No obstacle overlaps another obstacle.
//   - No obstacle overlaps the ball starting position.
//   - No obstacle overlaps any position the player bumper can reach.
//   - No obstacle overlaps any position the computer bumper can reach.
//
// Overlap check for two rectangles A and B:
//   A.x < B.x+B.w && A.x+A.w > B.x && A.y < B.y+B.h && A.y+A.h > B.y
//
// Bumper "reach" is the full horizontal sweep:
//   player bumper: y span = [playerBumperY, playerBumperY+playerBumperH],
//                  x span = [0, canvasWidth]  (can reach anywhere horizontally)
//   computer bumper: y span = [computerBumperY, computerBumperY+computerBumperH],
//                    x span = [0, canvasWidth]
//
// Ball starting position: circle centred at (canvasWidth/2, ballStartY) with
//   radius = ballRadius. Treated as a bounding box for overlap:
//   [cx-r, cy-r, 2r, 2r]

import { test, expect, type Page } from '@playwright/test';

// ─── helpers ──────────────────────────────────────────────────────────────────

async function waitForCanvas(page: Page): Promise<void> {
  await expect(page.locator('canvas').first()).toHaveAttribute(
    'data-lives', /^\d/, { timeout: 10_000 }
  );
  await expect(page.locator('canvas').first()).toHaveAttribute(
    'data-game-over', /true|false/, { timeout: 10_000 }
  );
}

async function readAttr(page: Page, attr: string): Promise<string> {
  return page.evaluate((a: string) => {
    const c = document.querySelector('canvas') as HTMLCanvasElement;
    return c?.getAttribute(a) ?? '';
  }, attr);
}

async function readNumAttr(page: Page, attr: string): Promise<number> {
  const v = await readAttr(page, attr);
  return Number(v);
}

/** Set elapsed ms override and wait for the game loop to process it. */
async function setElapsedMs(page: Page, ms: number): Promise<void> {
  await page.evaluate((elapsedMs: number) => {
    const w = window as unknown as Record<string, unknown>;
    const hook = w['__test_setElapsedMs'] as ((ms: number) => void) | undefined;
    if (!hook) throw new Error('__test_setElapsedMs not found');
    hook(elapsedMs);
  }, ms);
}

/** Drain the primary ball and wait for lives to decrease (or game-over). */
async function drainBall(page: Page, currentLives: number): Promise<void> {
  const targetLives = Math.max(0, currentLives - 1);
  await page.evaluate(() => {
    const w = window as unknown as Record<string, unknown>;
    const fn = w['__test_drainBall'] as (() => void) | undefined;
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

interface ObstacleRect { x: number; y: number; w: number; h: number; }

async function readObstacles(page: Page): Promise<ObstacleRect[]> {
  return page.evaluate(() => {
    const c = document.querySelector('canvas') as HTMLCanvasElement;
    const count = Number(c.getAttribute('data-obstacle-count') ?? '0');
    const obs: Array<{ x: number; y: number; w: number; h: number }> = [];
    for (let i = 0; i < count; i++) {
      obs.push({
        x: Number(c.getAttribute(`data-obstacle-${i}-x`) ?? '0'),
        y: Number(c.getAttribute(`data-obstacle-${i}-y`) ?? '0'),
        w: Number(c.getAttribute(`data-obstacle-${i}-w`) ?? '0'),
        h: Number(c.getAttribute(`data-obstacle-${i}-h`) ?? '0'),
      });
    }
    return obs;
  });
}

function rectsOverlap(a: ObstacleRect, b: ObstacleRect): boolean {
  return (
    a.x < b.x + b.w &&
    a.x + a.w > b.x &&
    a.y < b.y + b.h &&
    a.y + a.h > b.y
  );
}

// ─── J-12#1: obstacles appear at 30s, 60s, 90s on the crossing tick ──────────

test(
  'an obstacle appears at the moment the game timer first reaches 30s, 60s, and 90s [J-12#1]',
  async ({ page }) => {
    await page.goto('/');
    await waitForCanvas(page);

    const canvas = page.locator('canvas').first();

    // Thresholds and expected obstacle counts at each crossing.
    const thresholds: Array<{ ms: number; label: string; expectedCount: number }> = [
      { ms: 29_999, label: 'just before 30s', expectedCount: 0 },
      { ms: 30_000, label: 'exactly 30s',     expectedCount: 1 },
      { ms: 59_999, label: 'just before 60s', expectedCount: 1 },
      { ms: 60_000, label: 'exactly 60s',     expectedCount: 2 },
      { ms: 89_999, label: 'just before 90s', expectedCount: 2 },
      { ms: 90_000, label: 'exactly 90s',     expectedCount: 3 },
    ];

    for (const { ms, label, expectedCount } of thresholds) {
      await setElapsedMs(page, ms);

      // Wait for the game loop to process this elapsed time.
      // The loop runs every rAF (~16ms). We wait until data-obstacle-count
      // is at the expected value OR until a small timeout.
      await page.waitForFunction(
        ({ count }: { count: number }) => {
          const c = document.querySelector('canvas') as HTMLCanvasElement;
          return Number(c?.getAttribute('data-obstacle-count') ?? '0') >= count;
        },
        { count: expectedCount },
        { timeout: 3_000 }
      ).catch(() => { /* will be caught by assertion below */ });

      const obstacleCount = await readNumAttr(page, 'data-obstacle-count');

      await page.screenshot({ path: `test-results/J-12-obstacle-count-at-${ms}ms.png` });

      expect(
        obstacleCount,
        `[J-12#1] At ${label} (${ms}ms): expected ${expectedCount} obstacle(s), got ${obstacleCount}`
      ).toBe(expectedCount);
    }
  }
);

// ─── J-12#2: obstacles remain visible and active until game ends ──────────────

test(
  'each obstacle remains visible and active from the moment it appears until the game ends [J-12#2]',
  async ({ page }) => {
    await page.goto('/');
    await waitForCanvas(page);

    const canvas = page.locator('canvas').first();

    // Advance to 90s so all 3 obstacles are present.
    await setElapsedMs(page, 90_000);
    await page.waitForFunction(
      () => Number((document.querySelector('canvas') as HTMLCanvasElement)
        ?.getAttribute('data-obstacle-count') ?? '0') >= 3,
      { timeout: 5_000 }
    );

    // Record obstacle positions.
    const obstaclesAtAppearance = await readObstacles(page);
    expect(
      obstaclesAtAppearance.length,
      'All 3 obstacles must be present at 90s'
    ).toBe(3);

    await page.screenshot({ path: 'test-results/J-12-obstacles-all-present.png' });

    // Advance more time (but < 120s to avoid survival win).
    await setElapsedMs(page, 100_000);

    // Wait a few frames.
    await page.waitForFunction(
      () => {
        const c = document.querySelector('canvas') as HTMLCanvasElement;
        return Number(c?.getAttribute('data-timer') ?? '0') > 0;
      },
      { timeout: 2_000 }
    );

    // All 3 obstacles must still be present and at the same positions.
    const obstaclesAfterWait = await readObstacles(page);
    expect(
      obstaclesAfterWait.length,
      'All 3 obstacles must still be present after more time elapses'
    ).toBe(3);

    for (let i = 0; i < 3; i++) {
      expect(
        obstaclesAfterWait[i].x,
        `Obstacle ${i} x must not change while game is active`
      ).toBe(obstaclesAtAppearance[i].x);
      expect(
        obstaclesAfterWait[i].y,
        `Obstacle ${i} y must not change while game is active`
      ).toBe(obstaclesAtAppearance[i].y);
    }

    // Now end the game by draining all lives.
    await drainBall(page, 3);
    await drainBall(page, 2);
    await drainBall(page, 1);
    await expect(canvas).toHaveAttribute('data-game-over', 'true', { timeout: 5_000 });

    await page.screenshot({ path: 'test-results/J-12-obstacles-after-game-over.png' });

    // After game over, data-obstacles-active must be 'false'.
    const obstaclesActive = await readAttr(page, 'data-obstacles-active');
    expect(
      obstaclesActive,
      'data-obstacles-active must be false after game ends'
    ).toBe('false');
  }
);

// ─── J-12#3: no obstacle overlaps another obstacle, the ball, or any bumper ──

test(
  'no obstacle overlaps another obstacle, the ball starting position, or any bumper reach position [J-12#3]',
  async ({ page }) => {
    await page.goto('/');
    await waitForCanvas(page);

    // Advance to 90s to get all 3 obstacles.
    await setElapsedMs(page, 90_000);
    await page.waitForFunction(
      () => Number((document.querySelector('canvas') as HTMLCanvasElement)
        ?.getAttribute('data-obstacle-count') ?? '0') >= 3,
      { timeout: 5_000 }
    );

    const obstacles = await readObstacles(page);
    expect(obstacles.length, 'Must have 3 obstacles at 90s').toBe(3);

    // Read canvas geometry and bumper positions.
    const geo = await page.evaluate(() => {
      const c = document.querySelector('canvas') as HTMLCanvasElement;
      return {
        canvasW:        Number(c.getAttribute('data-canvas-w') ?? c.width),
        canvasH:        Number(c.getAttribute('data-canvas-h') ?? c.height),
        playerBumperX:  Number(c.getAttribute('data-player-bumper-x') ?? '0'),
        playerBumperY:  Number(c.getAttribute('data-player-bumper-y') ?? '0'),
        playerBumperW:  Number(c.getAttribute('data-player-bumper-w') ?? '0'),
        playerBumperH:  Number(c.getAttribute('data-player-bumper-h') ?? '0'),
        computerBumperX: Number(c.getAttribute('data-computer-bumper-x') ?? '0'),
        computerBumperY: Number(c.getAttribute('data-computer-bumper-y') ?? '0'),
        computerBumperW: Number(c.getAttribute('data-computer-bumper-w') ?? '0'),
        computerBumperH: Number(c.getAttribute('data-computer-bumper-h') ?? '0'),
        ballX:          Number(c.getAttribute('data-ball-x') ?? '0'),
        // Ball start y: read from data-ball-y at start (we're early in game, ball near top)
        // We use canvasH and canvasW to reconstruct the starting position.
        ballRadius:     8, // from createInitialState: BALL_RADIUS = 8
      };
    });

    await page.screenshot({ path: 'test-results/J-12-obstacle-no-overlap.png' });

    // Ball starting bounding box:
    // Centred at (canvasW/2, ballStartY); ballStartY ~ BALL_RADIUS + 30 = 38
    const ballStartY = geo.ballRadius + 30; // 38 from createInitialState
    const ballBox: ObstacleRect = {
      x: geo.canvasW / 2 - geo.ballRadius,
      y: ballStartY - geo.ballRadius,
      w: geo.ballRadius * 2,
      h: geo.ballRadius * 2,
    };

    // Player bumper reach: full horizontal sweep at player bumper's y span.
    const playerReach: ObstacleRect = {
      x: 0,
      y: geo.playerBumperY,
      w: geo.canvasW,
      h: geo.playerBumperH,
    };

    // Computer bumper reach: full horizontal sweep at computer bumper's y span.
    const computerReach: ObstacleRect = {
      x: 0,
      y: geo.computerBumperY,
      w: geo.canvasW,
      h: geo.computerBumperH,
    };

    // Check: no obstacle overlaps another obstacle.
    for (let i = 0; i < obstacles.length; i++) {
      for (let j = i + 1; j < obstacles.length; j++) {
        expect(
          rectsOverlap(obstacles[i], obstacles[j]),
          `[J-12#3] Obstacle ${i} must not overlap obstacle ${j}: ` +
          `obs${i}=(${obstacles[i].x},${obstacles[i].y},${obstacles[i].w},${obstacles[i].h}) ` +
          `obs${j}=(${obstacles[j].x},${obstacles[j].y},${obstacles[j].w},${obstacles[j].h})`
        ).toBe(false);
      }
    }

    // Check: no obstacle overlaps the ball starting position.
    for (let i = 0; i < obstacles.length; i++) {
      expect(
        rectsOverlap(obstacles[i], ballBox),
        `[J-12#3] Obstacle ${i} must not overlap ball starting position ` +
        `(x=${ballBox.x},y=${ballBox.y},w=${ballBox.w},h=${ballBox.h})`
      ).toBe(false);
    }

    // Check: no obstacle overlaps any position the player bumper can reach.
    for (let i = 0; i < obstacles.length; i++) {
      expect(
        rectsOverlap(obstacles[i], playerReach),
        `[J-12#3] Obstacle ${i} must not overlap player bumper reach ` +
        `(y=${playerReach.y}, h=${playerReach.h})`
      ).toBe(false);
    }

    // Check: no obstacle overlaps any position the computer bumper can reach.
    for (let i = 0; i < obstacles.length; i++) {
      expect(
        rectsOverlap(obstacles[i], computerReach),
        `[J-12#3] Obstacle ${i} must not overlap computer bumper reach ` +
        `(y=${computerReach.y}, h=${computerReach.h})`
      ).toBe(false);
    }
  }
);

// ─── J-12#4: obstacle positions are pre-assigned before game starts ───────────

test(
  'the three obstacle positions are pre-assigned so a valid non-overlapping placement is always available [J-12#4]',
  async ({ page }) => {
    // We verify pre-assignment by checking that the positions are identical
    // across multiple fresh loads and that they are ready (non-zero dimensions)
    // even at t=0 (before any obstacle is revealed at 30s).
    //
    // A pre-assigned placement means the obstacle geometry is determined at
    // game init, not on the tick they appear. We verify:
    //   1. At time < 30s, data-obstacle-count = 0 (not yet shown) but the
    //      game-ready flag exposes the pre-assigned positions via
    //      data-obstacle-N-x/y/w/h attributes (they exist and have valid values
    //      even when the obstacle is not yet active).
    //   2. When each obstacle does appear (at 30s, 60s, 90s), it appears at
    //      a position that satisfies the no-overlap contract (tested in J-12#3).
    //   3. Across two separate page loads the positions are the same (they come
    //      from a fixed pre-assigned list, not from Math.random at appear-time).

    // Load 1: read pre-assigned positions at t=0.
    await page.goto('/');
    await waitForCanvas(page);

    // Before any obstacle appears, the positions should be pre-assigned.
    // We read them without advancing time.
    const preAssignedLoad1 = await page.evaluate(() => {
      const c = document.querySelector('canvas') as HTMLCanvasElement;
      const positions: Array<{ x: string; y: string; w: string; h: string }> = [];
      for (let i = 0; i < 3; i++) {
        positions.push({
          x: c.getAttribute(`data-obstacle-${i}-x`) ?? '',
          y: c.getAttribute(`data-obstacle-${i}-y`) ?? '',
          w: c.getAttribute(`data-obstacle-${i}-w`) ?? '',
          h: c.getAttribute(`data-obstacle-${i}-h`) ?? '',
        });
      }
      return positions;
    });

    // All three pre-assigned positions must have valid (non-empty, numeric) values
    // for width and height (meaning the placement was computed at init).
    for (let i = 0; i < 3; i++) {
      const { w, h } = preAssignedLoad1[i];
      const wNum = Number(w);
      const hNum = Number(h);
      expect(
        wNum > 0,
        `[J-12#4] Pre-assigned obstacle ${i} width must be > 0 at game init (got '${w}')`
      ).toBe(true);
      expect(
        hNum > 0,
        `[J-12#4] Pre-assigned obstacle ${i} height must be > 0 at game init (got '${h}')`
      ).toBe(true);
    }

    // Advance to 90s and verify that the positions at appearance match
    // the pre-assigned positions.
    await setElapsedMs(page, 90_000);
    await page.waitForFunction(
      () => Number((document.querySelector('canvas') as HTMLCanvasElement)
        ?.getAttribute('data-obstacle-count') ?? '0') >= 3,
      { timeout: 5_000 }
    );

    const positionsAtAppearance = await page.evaluate(() => {
      const c = document.querySelector('canvas') as HTMLCanvasElement;
      const positions: Array<{ x: string; y: string }> = [];
      for (let i = 0; i < 3; i++) {
        positions.push({
          x: c.getAttribute(`data-obstacle-${i}-x`) ?? '',
          y: c.getAttribute(`data-obstacle-${i}-y`) ?? '',
        });
      }
      return positions;
    });

    await page.screenshot({ path: 'test-results/J-12-pre-assigned-positions.png' });

    // The x,y at appearance must match the pre-assigned x,y.
    for (let i = 0; i < 3; i++) {
      expect(
        positionsAtAppearance[i].x,
        `[J-12#4] Obstacle ${i} x at appearance must match pre-assigned x`
      ).toBe(preAssignedLoad1[i].x);
      expect(
        positionsAtAppearance[i].y,
        `[J-12#4] Obstacle ${i} y at appearance must match pre-assigned y`
      ).toBe(preAssignedLoad1[i].y);
    }

    // Load 2: verify the positions are fixed (not randomly regenerated on each load).
    await page.goto('/');
    await waitForCanvas(page);

    const preAssignedLoad2 = await page.evaluate(() => {
      const c = document.querySelector('canvas') as HTMLCanvasElement;
      const positions: Array<{ x: string; y: string }> = [];
      for (let i = 0; i < 3; i++) {
        positions.push({
          x: c.getAttribute(`data-obstacle-${i}-x`) ?? '',
          y: c.getAttribute(`data-obstacle-${i}-y`) ?? '',
        });
      }
      return positions;
    });

    await page.screenshot({ path: 'test-results/J-12-pre-assigned-positions-load2.png' });

    for (let i = 0; i < 3; i++) {
      expect(
        preAssignedLoad2[i].x,
        `[J-12#4] Obstacle ${i} x must be the same on reload (pre-assigned, not random): ` +
        `load1=${preAssignedLoad1[i].x}, load2=${preAssignedLoad2[i].x}`
      ).toBe(preAssignedLoad1[i].x);
      expect(
        preAssignedLoad2[i].y,
        `[J-12#4] Obstacle ${i} y must be the same on reload (pre-assigned, not random): ` +
        `load1=${preAssignedLoad1[i].y}, load2=${preAssignedLoad2[i].y}`
      ).toBe(preAssignedLoad1[i].y);
    }
  }
);
