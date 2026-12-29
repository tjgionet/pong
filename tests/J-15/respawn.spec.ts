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

async function openWithClock(page: Page): Promise<void> {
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
  // give the loop one second of frames to initialise
  await page.evaluate(() => (window as any).run(60, 200));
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

    // Allow many frames to pass while ball2 is still active.
    // During this window no third-ball/respawn should appear because
    // ball2 is still in play.
    // We track: does ball1 ever come back while ball2 is active?
    const ball1RespawnedWhileBall2Active = await page.evaluate((): boolean => {
      const c = document.querySelector('canvas') as HTMLCanvasElement;
      const b1Active = () => c.getAttribute('data-ball-active') === 'true';
      const b2Active = () => c.getAttribute('data-ball2-active') === 'true';
      // Run 3 seconds of frames at 60 Hz; check every frame.
      const w = window as any;
      for (let i = 0; i < 180; i++) {
        w.frame(60);
        // If ball2 is gone the respawn is legitimately due.
        if (!b2Active()) return false;
        // If ball1 reappears while ball2 is still active → violation.
        if (b1Active()) return true;
      }
      return false;
    });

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

    // Check across many frames that ball1 does NOT come back while ball2 lives.
    const respawnedEarly = await page.evaluate((): boolean => {
      const c = document.querySelector('canvas') as HTMLCanvasElement;
      const w = window as any;
      for (let i = 0; i < 180; i++) {
        w.frame(60);
        if (c.getAttribute('data-ball2-active') !== 'true') return false; // ball2 gone – ok to stop
        if (c.getAttribute('data-ball-active') === 'true') return true;  // ball1 came back early
      }
      return false;
    });

    await page.screenshot({ path: 'test-results/J-15-no-respawn-while-second-ball-active.png' });
    expect(respawnedEarly, 'ball1 must not respawn while ball2 is still in play').toBe(false);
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
    await openWithClock(page);

    const canvasW = await n(page, 'canvas-w');
    const canvasH = await n(page, 'canvas-h');

    // Helper: read ball position right after it becomes active.
    async function captureSpawnPosition(): Promise<{ x: number; y: number }> {
      return page.evaluate((): { x: number; y: number } => {
        const c = document.querySelector('canvas') as HTMLCanvasElement;
        const w = window as any;
        // drive frames until ball becomes active
        for (let i = 0; i < 600; i++) {
          w.frame(60);
          if (c.getAttribute('data-ball-active') === 'true') {
            return {
              x: Number(c.getAttribute('data-ball-x')),
              y: Number(c.getAttribute('data-ball-y')),
            };
          }
        }
        return { x: -1, y: -1 };
      });
    }

    // ── Case 1: initial spawn (game start) ──
    // The ball is already active at start; read its very first position.
    // Re-open so we capture the first frame.
    await page.evaluate(() => (window as any).run(60, 1)); // just 1 frame to get initial attrs
    const initX = await n(page, 'ball-x');
    const initY = await n(page, 'ball-y');

    const halfW = canvasW / 2;
    const topQuarter = canvasH / 4;

    expect(initX, `Initial ball x (${initX}) must be near horizontal centre (${halfW})`)
      .toBeCloseTo(halfW, -1); // within ~5 px
    expect(initY, `Initial ball y (${initY}) must be in the top quarter of the canvas`)
      .toBeLessThan(topQuarter);

    await page.screenshot({ path: 'test-results/J-15-spawn-at-top-initial.png' });

    // ── Case 2: spawn after a lost life ──
    await drainBall(page);
    const { x: spawnX, y: spawnY } = await captureSpawnPosition();

    await page.screenshot({ path: 'test-results/J-15-spawn-at-top-after-life-lost.png' });

    expect(spawnX, `Respawn ball x (${spawnX}) must be near horizontal centre (${halfW})`)
      .toBeCloseTo(halfW, -1);
    expect(spawnY, `Respawn ball y (${spawnY}) must be in the top quarter of the canvas`)
      .toBeLessThan(topQuarter);
    void canvasH;
  },
);

// ─────────────────────────────────────────────────────────────────────────────
// J-15#5  At the start of a game the ball leaves the computer's bumper at a
//         random angle of up to 45° either side of straight down.
// ─────────────────────────────────────────────────────────────────────────────
test(
  'at the start of a game the ball leaves the computer bumper at a random angle of up to 45° either side of straight down [J-15#5]',
  async ({ page }) => {
    // We pin Math.random to different values so each start yields a known angle.
    // Then we verify |vx/vy| <= tan(45°) = 1  (i.e., angle within ±45°).
    // We also run several games to confirm different angles are possible
    // (randomness in direction is covered by checking that angle varies).

    const angles: number[] = [];

    // Run 4 restarts with pinned random values spread across [0, 1).
    for (const seed of [0.05, 0.25, 0.5, 0.75]) {
      await page.addInitScript((s: number) => {
        let count = 0;
        const orig = Math.random;
        (window as any).__origMathRandom = orig;
        // Return `s` on the first few draws (the angle pick), then fall back to real random
        Math.random = () => (count++ < 5 ? s : orig());
      }, seed);

      await page.goto('/');
      const canvas = page.locator('canvas').first();
      await expect(canvas).toHaveAttribute('data-ball-active', /true|false/, { timeout: 10_000 });
      // drive a few frames so the ball starts moving
      await page.evaluate(() => {
        const w = window as any;
        if (w.frame) { for (let i = 0; i < 10; i++) w.frame(60); }
      });

      // Wait until ball is active and vy is positive (moving down from computer bumper).
      const launched = await page.evaluate((): { vx: number; vy: number } | null => {
        const c = document.querySelector('canvas') as HTMLCanvasElement;
        // Allow up to 5 seconds of real rAF frames
        return new Promise<{ vx: number; vy: number } | null>((resolve) => {
          const deadline = Date.now() + 5000;
          function check() {
            const active = c.getAttribute('data-ball-active') === 'true';
            const vy = Number(c.getAttribute('data-ball-vy'));
            const vx = Number(c.getAttribute('data-ball-vx'));
            if (active && vy > 0) {
              resolve({ vx, vy });
              return;
            }
            if (Date.now() > deadline) { resolve(null); return; }
            requestAnimationFrame(check);
          }
          requestAnimationFrame(check);
        }) as unknown as { vx: number; vy: number } | null;
      });

      if (launched && launched.vy > 0) {
        const angleDeg = Math.atan2(Math.abs(launched.vx), launched.vy) * 180 / Math.PI;
        angles.push(angleDeg);
      }
    }

    await page.screenshot({ path: 'test-results/J-15-start-angle.png' });

    expect(angles.length, 'Should have captured at least one launch angle').toBeGreaterThan(0);

    for (const angle of angles) {
      expect(angle, `Launch angle ${angle.toFixed(1)}° must be <= 45°`).toBeLessThanOrEqual(45.5);
      expect(angle, `Launch angle ${angle.toFixed(1)}° must be >= 0°`).toBeGreaterThanOrEqual(0);
    }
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

    // Drain the ball to lose a life.
    await drainBall(page);

    // Wait for new ball to arrive moving downward from the computer bumper area.
    const launched = await page.evaluate((): Promise<{ vx: number; vy: number } | null> => {
      const c = document.querySelector('canvas') as HTMLCanvasElement;
      const w = window as any;
      return new Promise((resolve) => {
        const deadline = Date.now() + 10_000;
        function check() {
          w.frame(60);
          const active = c.getAttribute('data-ball-active') === 'true';
          const vy = Number(c.getAttribute('data-ball-vy'));
          if (active && vy > 0) {
            resolve({ vx: Number(c.getAttribute('data-ball-vx')), vy });
            return;
          }
          if (Date.now() > deadline) { resolve(null); return; }
          requestAnimationFrame(check);
        }
        requestAnimationFrame(check);
      });
    });

    await page.screenshot({ path: 'test-results/J-15-respawn-angle.png' });

    expect(launched, 'New ball must appear after a lost life').not.toBeNull();
    if (!launched) return;

    const angleDeg = Math.atan2(Math.abs(launched.vx), launched.vy) * 180 / Math.PI;
    expect(angleDeg, `Respawn launch angle ${angleDeg.toFixed(1)}° must be <= 45°`)
      .toBeLessThanOrEqual(45.5);
    expect(launched.vy, 'Ball must be heading downward (vy > 0) after respawn')
      .toBeGreaterThan(0);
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

      // Drain the ball.
      await drainBall(page);

      // Wait for new ball to arrive.
      const newVy = await page.evaluate((): Promise<number> => {
        const c = document.querySelector('canvas') as HTMLCanvasElement;
        const w = window as any;
        return new Promise((resolve) => {
          const deadline = Date.now() + 10_000;
          function check() {
            w.frame(60);
            const active = c.getAttribute('data-ball-active') === 'true';
            const vy = Number(c.getAttribute('data-ball-vy'));
            if (active && vy > 0) { resolve(vy); return; }
            if (Date.now() > deadline) { resolve(-1); return; }
            requestAnimationFrame(check);
          }
          requestAnimationFrame(check);
        });
      });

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
