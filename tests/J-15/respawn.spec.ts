// Contract for J-15 browser tests.
//
// All game state is exposed via data attributes on the canvas element and
// window test hooks already established by J-5, J-7, J-9 and J-18:
//
//   canvas:
//     data-ball-active        ('true' | 'false')
//     data-ball-x             (number)
//     data-ball-y             (number)
//     data-ball-vx            (number, px per 1/60 s)
//     data-ball-vy            (number, px per 1/60 s)
//     data-ball2-active       ('true' | 'false')
//     data-ball2-x            (number)
//     data-ball2-y            (number)
//     data-ball2-vy           (number, px per 1/60 s)
//     data-lives              (number)
//     data-game-over          ('true' | 'false')
//     data-canvas-w           (number)
//     data-canvas-h           (number)
//     data-computer-bumper-y  (number)
//     data-computer-bumper-h  (number)
//
//   window hooks:
//     __test_teleportBall(x, y, vx, vy)      – from J-5
//     __test_setSecondBall(x, y, vx, vy)     – from J-7
//     __test_drainBall()                     – from J-9
//     __test_drainBall2()                    – from J-9
//     __test_setElapsedMs(ms)                – from J-14/J-18
//
// The game's internal controlled-time helpers used by J-18 are also available
// for precise frame driving:
//   window.frame(hz)   – advance one frame at the given screen Hz
//   window.run(hz, ms) – advance multiple frames covering `ms` milliseconds
//
// The respawn logic (J-15) lives in src/renderer.ts (the game loop).
// No new module is required; the criteria are verified in the running game.

import { test, expect, type Page } from '@playwright/test';

// ─── clock / frame helpers ───────────────────────────────────────────────────

async function openWithClock(page: Page, startMs = 200): Promise<void> {
  await page.addInitScript(() => {
    let now = 1000;
    let waiting: { id: number; cb: FrameRequestCallback }[] = [];
    let ids = 0;
    const day = Date.now();
    const w = window as any;
    w.requestAnimationFrame = (cb: FrameRequestCallback) => {
      waiting.push({ id: ++ids, cb });
      return ids;
    };
    w.cancelAnimationFrame = (id: number) => {
      waiting = waiting.filter((f) => f.id !== id);
    };
    performance.now = () => now;
    Date.now = () => day + now;
    w.frame = (hz: number) => {
      now += 1000 / hz;
      const due = waiting;
      waiting = [];
      for (const f of due) f.cb(now);
    };
    w.run = (hz: number, ms: number) => {
      for (let i = Math.round((ms * hz) / 1000); i > 0; i--) w.frame(hz);
    };
  });
  await page.goto('/');
  const canvas = page.locator('canvas').first();
  await expect(canvas).toHaveAttribute('data-ball-active', /true|false/, { timeout: 10_000 });
  await expect(canvas).toHaveAttribute('data-lives', /^\d/, { timeout: 10_000 });
  // give the loop some frames to initialise; 0 leaves the first ball where it starts
  await page.evaluate((ms: number) => (window as any).run(60, ms), startMs);
}

const cv = (page: Page) => page.locator('canvas').first();

async function attr(page: Page, name: string): Promise<string> {
  return (await cv(page).getAttribute(`data-${name}`)) ?? '';
}
async function n(page: Page, name: string): Promise<number> {
  return Number(await attr(page, name));
}
async function is(page: Page, name: string): Promise<boolean> {
  return (await attr(page, name)) === 'true';
}

/** Drive frames until `predicate` holds, or deadline (ms wall time) is reached. */
async function runUntil(
  page: Page,
  predicate: () => Promise<boolean>,
  deadlineMs: number,
  frameHz = 60,
): Promise<boolean> {
  const end = Date.now() + deadlineMs;
  while (Date.now() < end) {
    if (await predicate()) return true;
    await page.evaluate((hz: number) => (window as any).run(hz, 50), frameHz);
  }
  return false;
}

/** Drain the primary ball (places it below the bottom boundary). */
async function drainBall(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as any;
    w.__test_drainBall();
    w.run(60, 50);
  });
}

interface NewBall { x: number; y: number; vx: number; vy: number }

/**
 * Steps the game one frame at a time until a new ball is in play, and gives that ball as the first frame shows it, so
 * it has flown for one frame at most. `after` is 'lost' when the ball in play is drained first. The page is given real
 * time between frames, so a new ball may be started by a frame or by a timer.
 */
async function newBall(page: Page, after: 'start' | 'lost'): Promise<NewBall | null> {
  return page.evaluate(async (lost: boolean) => {
    const c = document.querySelector('canvas') as HTMLCanvasElement;
    const w = window as any;
    const num = (name: string) => Number(c.getAttribute(`data-ball-${name}`));
    const active = () => c.getAttribute('data-ball-active') === 'true';
    const step = async () => { w.frame(60); await new Promise((r) => setTimeout(r, 0)); };
    if (lost) {
      w.__test_drainBall();
      for (let i = 0; i < 60; i++) { await step(); if (!active()) break; }
      if (active()) return null;
    }
    for (let i = 0; i < 1500; i++) {
      await step();
      if (active()) return { x: num('x'), y: num('y'), vx: num('vx'), vy: num('vy') };
    }
    return null;
  }, after === 'lost');
}

/**
 * Keeps the second ball in play, at mid-court, for 3 seconds of the game's clock and 1.5 of real time, more than a new ball
 * waits by either, and says whether the first ball came back in that time.
 */
async function firstBallComesBackEarly(page: Page): Promise<boolean> {
  return page.evaluate(async () => {
    const c = document.querySelector('canvas') as HTMLCanvasElement;
    const w = window as any;
    const [x, y] = [Number(c.getAttribute('data-canvas-w')) / 2, Number(c.getAttribute('data-canvas-h')) / 2];
    let waited = false;
    setTimeout(() => { waited = true; }, 1500);
    for (let i = 0; i < 180 || !waited; i++) {
      w.__test_setSecondBall(x, y, 0, 3);
      w.frame(60);
      if (c.getAttribute('data-ball-active') === 'true') return true;
      await new Promise((r) => setTimeout(r, 0));
    }
    return false;
  });
}

/** The angle from straight down, in degrees; below 0 is to the left. */
const angleOf = (b: NewBall) => (Math.atan2(b.vx, b.vy) * 180) / Math.PI;

/** Holds Math.random near `value` (0 to 1) from here on, so that a game that draws its angle draws a known one. */
async function holdRandom(page: Page, value: number): Promise<void> {
  const hold = (v: number) => {
    const w = window as any;
    w.__realRandom ??= Math.random;
    Math.random = () => Math.min(0.999, Math.max(0, v + (w.__realRandom() - 0.5) * 0.02));
  };
  await page.addInitScript(hold, value);
  await page.evaluate(hold, value);
}

/** Angles drawn from low to high: each at most 45°, to both sides, and not all alike. */
function expectRandomAngles(angles: readonly number[]): void {
  const seen = angles.map((a) => a.toFixed(1)).join(', ');
  for (const a of angles) expect(Math.abs(a), `every angle (${seen}) is at most 45° from straight down`).toBeLessThanOrEqual(45.5);
  expect(Math.min(...angles), `some angle (${seen}) is to the left`).toBeLessThan(0);
  expect(Math.max(...angles), `some angle (${seen}) is to the right`).toBeGreaterThan(0);
  expect(Math.max(...angles) - Math.min(...angles), `the angles (${seen}) differ`).toBeGreaterThan(10);
}

/** Drain ball2 (places it below the bottom boundary). */
async function drainBall2(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as any;
    w.__test_drainBall2();
    w.run(60, 50);
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// J-15#1  While at least one ball is still in play, no new ball is introduced;
//         a new ball starts only after the count of balls in play reaches zero.
// ─────────────────────────────────────────────────────────────────────────────
test(
  'while at least one ball is still in play no new ball is introduced; a new ball starts only after the count reaches zero [J-15#1]',
  async ({ page }) => {
    await openWithClock(page);

    // Start: one ball active.  Wait until ball is in play.
    await expect(cv(page)).toHaveAttribute('data-ball-active', 'true', { timeout: 5_000 });

    // Activate a second ball so there are two in play.
    const canvasH = await n(page, 'canvas-h');
    const canvasW = await n(page, 'canvas-w');
    await page.evaluate(([w, h]: number[]) => {
      (window as any).__test_setSecondBall(w / 2, h / 2, 0, 3);
      (window as any).run(60, 50);
    }, [canvasW, canvasH]);

    await expect(cv(page)).toHaveAttribute('data-ball2-active', 'true', { timeout: 3_000 });

    // Record the number of balls currently in play (should be 2).
    const ball1Before = await is(page, 'ball-active');
    const ball2Before = await is(page, 'ball2-active');
    expect(ball1Before, 'ball should be active').toBe(true);
    expect(ball2Before, 'ball2 should be active').toBe(true);

    // Drain ball1 only – ball2 stays in play.
    await drainBall(page);

    const ball1RespawnedWhileBall2Active = await firstBallComesBackEarly(page);

    await page.screenshot({ path: 'test-results/J-15-no-respawn-while-ball-in-play.png' });
    expect(
      ball1RespawnedWhileBall2Active,
      'A new ball must NOT start while ball2 is still in play',
    ).toBe(false);
  },
);

// ─────────────────────────────────────────────────────────────────────────────
// J-15#2  When two balls are in play and one exits while the other remains,
//         no new ball starts until the second ball also exits.
// ─────────────────────────────────────────────────────────────────────────────
test(
  'when two balls are in play and one exits while the other remains no new ball starts until the second ball also exits [J-15#2]',
  async ({ page }) => {
    await openWithClock(page);

    const canvasH = await n(page, 'canvas-h');
    const canvasW = await n(page, 'canvas-w');

    // Two balls in play.
    await page.evaluate(([w, h]: number[]) => {
      (window as any).__test_setSecondBall(w / 2, h / 2, 0, 3);
      (window as any).run(60, 50);
    }, [canvasW, canvasH]);

    await expect(cv(page)).toHaveAttribute('data-ball-active', 'true', { timeout: 3_000 });
    await expect(cv(page)).toHaveAttribute('data-ball2-active', 'true', { timeout: 3_000 });

    // Drain ball1 (the primary ball); ball2 remains.
    await drainBall(page);

    // Now confirm ball2 is still active and ball1 is gone.
    await expect(cv(page)).toHaveAttribute('data-ball-active', 'false', { timeout: 3_000 });
    const b2StillActive = await is(page, 'ball2-active');
    expect(b2StillActive, 'ball2 should still be active after ball1 exits').toBe(true);

    const respawnedEarly = await firstBallComesBackEarly(page);

    await page.screenshot({ path: 'test-results/J-15-no-respawn-while-second-ball-active.png' });
    expect(respawnedEarly, 'ball1 must not respawn while ball2 is still in play').toBe(false);

    // Once the second ball has left too, a new one starts.
    await drainBall2(page);
    expect(await runUntil(page, () => is(page, 'ball-active'), 10_000), 'a new ball starts once both have left').toBe(true);
  },
);

// ─────────────────────────────────────────────────────────────────────────────
// J-15#3  After all balls have left play and the player has at least one life
//         remaining, exactly one new ball starts.
// ─────────────────────────────────────────────────────────────────────────────
test(
  'after all balls have left play and the player has at least one life remaining exactly one new ball starts [J-15#3]',
  async ({ page }) => {
    await openWithClock(page);

    // Confirm starting with 3 lives.
    await expect(cv(page)).toHaveAttribute('data-lives', '3', { timeout: 5_000 });

    // Ball1 is the only ball in play.  Drain it.
    await drainBall(page);

    // Lives must drop to 2.
    await expect(cv(page)).toHaveAttribute('data-lives', '2', { timeout: 5_000 });

    // Now wait for the new ball to arrive (the game spawns it after a brief delay).
    const arrived = await runUntil(
      page,
      () => is(page, 'ball-active'),
      10_000,
    );
    await page.screenshot({ path: 'test-results/J-15-one-new-ball-after-all-gone.png' });

    expect(arrived, 'exactly one new ball must start after all balls left and lives remain').toBe(true);

    // ball2 must NOT be active – only one ball starts.
    const b2Active = await is(page, 'ball2-active');
    expect(b2Active, 'ball2 must not be active after a normal respawn').toBe(false);
  },
);

// ─────────────────────────────────────────────────────────────────────────────
// J-15#4  Every new ball starts at the top of the play area, horizontally centred.
// ─────────────────────────────────────────────────────────────────────────────
test(
  'every new ball starts at the top of the play area horizontally centred [J-15#4]',
  async ({ page }) => {
    // A new ball has flown for one frame at most when it is seen, so it is off the centre by one frame's travel at most.
    const check = async (ball: NewBall | null, what: string) => {
      expect(ball, `${what}: a ball must start`).not.toBeNull();
      if (ball === null) return;
      const [canvasW, canvasH] = [await n(page, 'canvas-w'), await n(page, 'canvas-h')];
      expect(Math.abs(ball.x - canvasW / 2), `${what}: ball x (${ball.x}) must be at the centre (${canvasW / 2})`)
        .toBeLessThanOrEqual(Math.abs(ball.vx) + 2);
      expect(ball.y, `${what}: ball y (${ball.y}) must be in the top quarter of the play area`).toBeLessThan(canvasH / 4);
    };

    await openWithClock(page, 0);
    await check(await newBall(page, 'start'), 'at the start of a game');
    await page.screenshot({ path: 'test-results/J-15-spawn-at-top-initial.png' });

    await check(await newBall(page, 'lost'), 'after a lost life');
    await page.screenshot({ path: 'test-results/J-15-spawn-at-top-after-life-lost.png' });
  },
);

// ─────────────────────────────────────────────────────────────────────────────
// J-15#5  At the start of a game the ball leaves the computer's bumper at a
//         random angle of up to 45° either side of straight down.
// ─────────────────────────────────────────────────────────────────────────────
test(
  'at the start of a game the ball leaves the computer bumper at a random angle of up to 45° either side of straight down [J-15#5]',
  async ({ page }) => {
    const angles: number[] = [];
    for (const value of [0.02, 0.3, 0.7, 0.98]) {
      const game = await page.context().newPage();
      await holdRandom(game, value);
      await openWithClock(game, 0);
      const ball = await newBall(game, 'start');
      expect(ball, 'a ball must start').not.toBeNull();
      expect(ball!.vy, 'the ball moves down').toBeGreaterThan(0);
      angles.push(angleOf(ball!));
      if (value === 0.98) await game.screenshot({ path: 'test-results/J-15-start-angle.png' });
      await game.close();
    }
    expectRandomAngles(angles);
  },
);

// ─────────────────────────────────────────────────────────────────────────────
// J-15#6  After a lost life the new ball leaves the computer's bumper at a
//         random angle of up to 45° either side of straight down.
// ─────────────────────────────────────────────────────────────────────────────
test(
  'after a lost life the new ball leaves the computer bumper at a random angle of up to 45° either side of straight down [J-15#6]',
  async ({ page }) => {
    await openWithClock(page);

    // Two of the three lives are lost, so two new balls start.
    const angles: number[] = [];
    for (const value of [0.02, 0.98]) {
      await holdRandom(page, value);
      const ball = await newBall(page, 'lost');
      expect(ball, 'a new ball must start after a lost life').not.toBeNull();
      expect(ball!.vy, 'the ball moves down').toBeGreaterThan(0);
      angles.push(angleOf(ball!));
    }
    await page.screenshot({ path: 'test-results/J-15-respawn-angle.png' });
    expectRandomAngles(angles);
  },
);

// ─────────────────────────────────────────────────────────────────────────────
// J-15#7  Every new ball starts with the vertical speed the ball has at that
//         moment of the game, whatever its angle.
// ─────────────────────────────────────────────────────────────────────────────
test(
  'every new ball starts with the vertical speed the ball has at that moment of the game whatever its angle [J-15#7]',
  async ({ page }) => {
    await openWithClock(page);

    // We test at two elapsed-time levels: at game start (level 0)
    // and after a speed ramp step (level 1, at ~25 seconds).
    // For each, we capture |vy| of the current ball, drain it,
    // let the new ball spawn, and verify the new ball's |vy| matches.

    const cases = [
      { label: 'level-0 (start)', elapsedMs: 500 },
      { label: 'level-1 (25 s)',  elapsedMs: 25_000 },
    ];

    for (const { label, elapsedMs } of cases) {
      // Reset by reloading.
      await openWithClock(page);

      // Set the game's elapsed time override so the speed ramp is at the desired level.
      await page.evaluate((ms: number) => {
        (window as any).__test_setElapsedMs(ms);
        (window as any).run(60, 200);
      }, elapsedMs);

      // Teleport the ball to an angled trajectory so we confirm that
      // "whatever its angle" the |vy| is preserved on respawn.
      const vy0 = await n(page, 'ball-vy');
      const speedNow = Math.abs(vy0) > 0 ? Math.abs(vy0) : await n(page, 'ball-speed');

      // Give the ball a 30° angle (vx = vy * tan(30°)).
      const angledVy = speedNow;
      const angledVx = speedNow * Math.tan(30 * Math.PI / 180);
      await page.evaluate(([vx, vy]: number[]) => {
        (window as any).__test_teleportBall(200, 300, vx, vy);
        (window as any).run(60, 50);
      }, [angledVx, angledVy]);

      // Capture |vy| just before draining.
      const vyBefore = Math.abs(await n(page, 'ball-vy'));

      // Drain the ball, and read the new one as it starts.
      const newVy = (await newBall(page, 'lost'))?.vy ?? -1;

      await page.screenshot({ path: `test-results/J-15-spawn-vy-${label.replace(/[^a-z0-9]/gi, '-')}.png` });

      expect(newVy, `[${label}] New ball vy (${newVy.toFixed(3)}) must match the speed at the moment of loss (${vyBefore.toFixed(3)})`)
        .toBeGreaterThan(0);

      const relErr = Math.abs(newVy - vyBefore) / (vyBefore || 1);
      expect(
        relErr,
        `[${label}] New ball |vy| (${newVy.toFixed(3)}) must equal the |vy| at moment of loss (${vyBefore.toFixed(3)}); relative error=${(relErr * 100).toFixed(1)}%`,
      ).toBeLessThanOrEqual(0.05); // within 5%
    }
  },
);
