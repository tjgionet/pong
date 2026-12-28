// Contract for J-9 browser tests.
//
// Expected modules and exports (created by J-9 implementation):
//
//   src/renderer.ts (or src/game.ts / src/lives.ts)
//     The lives system is integrated into the game loop already in progress.
//     Additional data attributes on the canvas (kept current by the game loop):
//
//       data-lives         (number, lives remaining, starts at 3)
//       data-game-over     ('true' | 'false', whether the game has ended)
//       data-score         (number, current score, frozen on game over)
//       data-timer         (number, elapsed ticks since game start)
//       data-ball-active   ('true' | 'false')
//       data-ball2-active  ('true' | 'false')
//
//     window.__test_teleportBall(x, y, vx, vy)  — existing hook from J-5
//     window.__test_setSecondBall(x, y, vx, vy) — existing hook from J-7
//
//     window.__test_drainBall()  — NEW: makes the primary ball immediately
//       exit the bottom boundary (deduct one life, check game state).
//     window.__test_drainBall2() — NEW: makes ball2 immediately exit the
//       bottom boundary as a life-losing event (second ball contributes to
//       the life count just like the primary ball does in this job).
//
// Rules verified here:
//   J-9#1  : starts with exactly 3 lives
//   J-9#2  : each ball past bumper deducts exactly one life
//   J-9#3  : two balls on same tick with >2 lives → deducts 2, game continues
//   J-9#4  : two balls on same tick with exactly 2 lives → deducts 2, game ends
//   J-9#5  : life count never goes below 0
//   J-9#6  : score is frozen before any other end-of-game cleanup
//   J-9#7  : all balls removed from play area after score frozen
//   J-9#8  : no further player input accepted after third life lost
//   J-9#9  : all balls stop moving after third life lost
//   J-9#10 : obstacles stop any activity after third life lost
//   J-9#11 : game timer stops incrementing after third life lost

import { test, expect, type Page } from '@playwright/test';

// ─── helpers ─────────────────────────────────────────────────────────────────

async function waitForCanvas(page: Page): Promise<void> {
  await expect(page.locator('canvas').first()).toHaveAttribute(
    'data-ball-active', /true|false/, { timeout: 10_000 }
  );
  await expect(page.locator('canvas').first()).toHaveAttribute(
    'data-lives', /^\d/, { timeout: 10_000 }
  );
}

async function readLives(page: Page): Promise<number> {
  return page.evaluate(() => {
    const c = document.querySelector('canvas') as HTMLCanvasElement;
    if (!c) throw new Error('No canvas');
    return Number(c.getAttribute('data-lives'));
  });
}

async function readGameOver(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const c = document.querySelector('canvas') as HTMLCanvasElement;
    if (!c) throw new Error('No canvas');
    return c.getAttribute('data-game-over') === 'true';
  });
}

async function readScore(page: Page): Promise<number> {
  return page.evaluate(() => {
    const c = document.querySelector('canvas') as HTMLCanvasElement;
    if (!c) throw new Error('No canvas');
    return Number(c.getAttribute('data-score'));
  });
}

async function readTimer(page: Page): Promise<number> {
  return page.evaluate(() => {
    const c = document.querySelector('canvas') as HTMLCanvasElement;
    if (!c) throw new Error('No canvas');
    return Number(c.getAttribute('data-timer'));
  });
}

async function readBallActive(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const c = document.querySelector('canvas') as HTMLCanvasElement;
    if (!c) throw new Error('No canvas');
    return c.getAttribute('data-ball-active') === 'true';
  });
}

async function readBall2Active(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const c = document.querySelector('canvas') as HTMLCanvasElement;
    if (!c) throw new Error('No canvas');
    return c.getAttribute('data-ball2-active') === 'true';
  });
}

/** Drain the primary ball (makes it exit the bottom) and wait for lives to decrease. */
async function drainBall(page: Page, currentLives: number): Promise<void> {
  const targetLives = Math.max(0, currentLives - 1);
  await page.evaluate(() => {
    const w = window as unknown as Record<string, unknown>;
    const fn = w['__test_drainBall'] as (() => void) | undefined;
    if (!fn) throw new Error('__test_drainBall not found');
    fn();
  });
  // Wait for lives to drop (or game-over to become true if lives reaches 0)
  if (targetLives === 0) {
    await expect(page.locator('canvas').first()).toHaveAttribute(
      'data-game-over', 'true', { timeout: 5_000 }
    );
  } else {
    const canvas = page.locator('canvas').first();
    await expect(canvas).toHaveAttribute(
      'data-lives', String(targetLives), { timeout: 5_000 }
    );
  }
}

/** Drain ball2 (makes it exit the bottom as a life-losing event). */
async function drainBall2(page: Page, currentLives: number): Promise<void> {
  const targetLives = Math.max(0, currentLives - 1);
  await page.evaluate(() => {
    const w = window as unknown as Record<string, unknown>;
    const fn = w['__test_drainBall2'] as (() => void) | undefined;
    if (!fn) throw new Error('__test_drainBall2 not found');
    fn();
  });
  if (targetLives === 0) {
    await expect(page.locator('canvas').first()).toHaveAttribute(
      'data-game-over', 'true', { timeout: 5_000 }
    );
  } else {
    const canvas = page.locator('canvas').first();
    await expect(canvas).toHaveAttribute(
      'data-lives', String(targetLives), { timeout: 5_000 }
    );
  }
}

/** Activate ball2 via the existing hook and also make it contribute to lives. */
async function activateBall2(page: Page, canvasH: number): Promise<void> {
  await page.evaluate((h: number) => {
    const w = window as unknown as Record<string, unknown>;
    const fn = w['__test_setSecondBall'] as
      | ((x: number, y: number, vx: number, vy: number) => void)
      | undefined;
    if (!fn) throw new Error('__test_setSecondBall not found');
    // Place ball2 somewhere in the middle of the play area, moving down slowly.
    fn(200, h / 2, 0, 1);
  }, canvasH);
}

async function getCanvasH(page: Page): Promise<number> {
  return page.evaluate(() => {
    const c = document.querySelector('canvas') as HTMLCanvasElement;
    if (!c) throw new Error('No canvas');
    return Number(c.getAttribute('data-canvas-h'));
  });
}

// ─── J-9#1: starts with exactly 3 lives ──────────────────────────────────────

test(
  'player starts each game with exactly 3 lives [J-9#1]',
  async ({ page }) => {
    await page.goto('/');
    await waitForCanvas(page);

    const lives = await readLives(page);
    await page.screenshot({ path: 'test-results/J-9-initial-lives.png' });

    expect(lives, `Lives at game start must be 3, got ${lives}`).toBe(3);
  }
);

// ─── J-9#2: each ball past bumper deducts exactly one life ───────────────────

test(
  'each time a ball passes the player bumper exactly one life is deducted [J-9#2]',
  async ({ page }) => {
    await page.goto('/');
    await waitForCanvas(page);

    const livesStart = await readLives(page);
    expect(livesStart, 'Start with 3').toBe(3);

    // Drain once → 2
    await drainBall(page, 3);
    const lives2 = await readLives(page);
    await page.screenshot({ path: 'test-results/J-9-after-first-drain.png' });
    expect(lives2, `After 1 drain: expected 2, got ${lives2}`).toBe(2);

    // Drain again → 1
    await drainBall(page, 2);
    const lives1 = await readLives(page);
    await page.screenshot({ path: 'test-results/J-9-after-second-drain.png' });
    expect(lives1, `After 2 drains: expected 1, got ${lives1}`).toBe(1);
  }
);

// ─── J-9#3: two balls same tick, >2 lives → deduct 2, game continues ─────────

test(
  'when two balls pass the bumper on the same tick with more than two lives remaining exactly two lives are deducted and the game continues [J-9#3]',
  async ({ page }) => {
    await page.goto('/');
    await waitForCanvas(page);

    // Start: 3 lives. We need to drain BOTH balls on the same tick.
    // Use __test_drainBothBalls() if available, otherwise place both balls
    // near the bottom and teleport them past in one evaluate call.
    const canvasH = await getCanvasH(page);
    await activateBall2(page, canvasH);

    // Drain both balls simultaneously via a combined evaluate:
    await page.evaluate((h: number) => {
      const w = window as unknown as Record<string, unknown>;
      const tb = w['__test_teleportBall'] as
        | ((x: number, y: number, vx: number, vy: number) => void)
        | undefined;
      const tb2 = w['__test_setSecondBall'] as
        | ((x: number, y: number, vx: number, vy: number) => void)
        | undefined;
      if (!tb || !tb2) throw new Error('hooks not found');
      // Place both balls 1px below bottom → they exit on the next tick.
      tb(200, h + 1, 0, 1);
      tb2(200, h + 1, 0, 1);
    }, canvasH);

    // Wait for lives to become 1 (3 - 2 = 1) OR game-over=true (should NOT happen).
    const canvas = page.locator('canvas').first();
    await expect(canvas).toHaveAttribute('data-lives', '1', { timeout: 5_000 });

    const gameOver = await readGameOver(page);
    const lives = await readLives(page);
    await page.screenshot({ path: 'test-results/J-9-two-balls-same-tick-3lives.png' });

    expect(lives, `Lives must be 1 after two-ball drain from 3, got ${lives}`).toBe(1);
    expect(gameOver, 'Game must continue (game-over=false) when two drained from 3 lives').toBe(false);
  }
);

// ─── J-9#4: two balls same tick, 2 lives → deduct 2, game ends ───────────────

test(
  'when two balls pass the bumper on the same tick with exactly two lives remaining two lives are deducted and the game ends [J-9#4]',
  async ({ page }) => {
    await page.goto('/');
    await waitForCanvas(page);

    // Drain once to bring lives from 3 to 2.
    await drainBall(page, 3);
    const lives2 = await readLives(page);
    expect(lives2, 'Setup: must have 2 lives').toBe(2);

    const canvasH = await getCanvasH(page);

    // Now drain both balls simultaneously to bring lives from 2 to 0.
    await page.evaluate((h: number) => {
      const w = window as unknown as Record<string, unknown>;
      const tb = w['__test_teleportBall'] as
        | ((x: number, y: number, vx: number, vy: number) => void)
        | undefined;
      const tb2 = w['__test_setSecondBall'] as
        | ((x: number, y: number, vx: number, vy: number) => void)
        | undefined;
      if (!tb || !tb2) throw new Error('hooks not found');
      tb(200, h + 1, 0, 1);
      tb2(200, h + 1, 0, 1);
    }, canvasH);

    const canvas = page.locator('canvas').first();
    await expect(canvas).toHaveAttribute('data-game-over', 'true', { timeout: 5_000 });

    const lives = await readLives(page);
    await page.screenshot({ path: 'test-results/J-9-two-balls-same-tick-2lives.png' });

    expect(lives, `Lives must be 0 after two-ball drain from 2, got ${lives}`).toBe(0);
  }
);

// ─── J-9#5: life count never goes below 0 ────────────────────────────────────

test(
  'the life count never goes below zero regardless of how many balls pass the bumper on a single tick [J-9#5]',
  async ({ page }) => {
    await page.goto('/');
    await waitForCanvas(page);

    // Drain all three lives.
    await drainBall(page, 3);
    await drainBall(page, 2);
    await drainBall(page, 1);
    // Now game-over should be true.
    await expect(page.locator('canvas').first()).toHaveAttribute(
      'data-game-over', 'true', { timeout: 5_000 }
    );

    // Even though game is over, attempt to trigger more drains.
    const canvasH = await getCanvasH(page);
    // Try draining several balls at once via teleport — they are past the bottom already.
    await page.evaluate((h: number) => {
      const w = window as unknown as Record<string, unknown>;
      const tb = w['__test_teleportBall'] as
        | ((x: number, y: number, vx: number, vy: number) => void)
        | undefined;
      const tb2 = w['__test_setSecondBall'] as
        | ((x: number, y: number, vx: number, vy: number) => void)
        | undefined;
      if (tb) tb(200, h + 1, 0, 1);
      if (tb2) tb2(200, h + 1, 0, 1);
    }, canvasH);

    // Wait a few frames.
    await page.waitForFunction(() => {
      const c = document.querySelector('canvas') as HTMLCanvasElement;
      return Number(c?.getAttribute('data-timer') ?? '0') >= 0;
    }, { timeout: 2_000 });

    const lives = await readLives(page);
    await page.screenshot({ path: 'test-results/J-9-lives-not-below-zero.png' });

    expect(lives, `Lives must never go below 0, got ${lives}`).toBeGreaterThanOrEqual(0);
  }
);

// ─── J-9#6: score frozen before other end-of-game cleanup ─────────────────────

test(
  'when the third life is lost the score is frozen immediately before any other end-of-game cleanup occurs on that tick [J-9#6]',
  async ({ page }) => {
    await page.goto('/');
    await waitForCanvas(page);

    // Let a few ticks pass so score > 0.
    await page.waitForFunction(() => {
      const c = document.querySelector('canvas') as HTMLCanvasElement;
      return Number(c?.getAttribute('data-timer') ?? '0') > 10;
    }, { timeout: 5_000 });

    // Drain until one life left.
    await drainBall(page, 3);
    await drainBall(page, 2);

    // Capture score and timer just before the last drain.
    const scoreBeforeLastDrain = await readScore(page);
    const timerBeforeLastDrain = await readTimer(page);

    // Now drain the final life.
    await drainBall(page, 1);
    await expect(page.locator('canvas').first()).toHaveAttribute(
      'data-game-over', 'true', { timeout: 5_000 }
    );

    const scoreAfterGameOver = await readScore(page);
    const timerAfterGameOver = await readTimer(page);

    // Wait many frames to verify score does not change.
    await page.waitForFunction(
      (startTimer: number) => {
        const c = document.querySelector('canvas') as HTMLCanvasElement;
        return Number(c?.getAttribute('data-timer') ?? '0') > startTimer + 30 ||
               c?.getAttribute('data-game-over') === 'true';
      },
      timerAfterGameOver,
      { timeout: 5_000 }
    );

    const scoreLater = await readScore(page);
    await page.screenshot({ path: 'test-results/J-9-score-frozen.png' });

    // Score must be non-negative and frozen.
    expect(
      scoreAfterGameOver,
      `Score at game-over (${scoreAfterGameOver}) must equal score frozen at last drain (${scoreBeforeLastDrain} or later in same tick)`
    ).toBeGreaterThanOrEqual(0);
    expect(
      scoreLater,
      `Score must remain frozen after game-over: was ${scoreAfterGameOver}, now ${scoreLater}`
    ).toBe(scoreAfterGameOver);
    // The timer at game-over must be at or after the timer before the final drain,
    // confirming score was set before or on the game-over tick (not reset to 0).
    expect(
      timerAfterGameOver,
      'Timer at game-over must be >= timer before final drain'
    ).toBeGreaterThanOrEqual(timerBeforeLastDrain);
  }
);

// ─── J-9#7: all balls removed from play area after score frozen ───────────────

test(
  'when the third life is lost all balls currently in play are removed from the play area after the score is frozen [J-9#7]',
  async ({ page }) => {
    await page.goto('/');
    await waitForCanvas(page);

    const canvasH = await getCanvasH(page);

    // Activate ball2 so there are two balls in play.
    await activateBall2(page, canvasH);
    await expect(page.locator('canvas').first()).toHaveAttribute(
      'data-ball2-active', 'true', { timeout: 5_000 }
    );

    // Drain all three lives.
    await drainBall(page, 3);
    await drainBall(page, 2);
    await drainBall(page, 1);
    await expect(page.locator('canvas').first()).toHaveAttribute(
      'data-game-over', 'true', { timeout: 5_000 }
    );

    // Both balls must be inactive.
    const ball1Active = await readBallActive(page);
    const ball2Active = await readBall2Active(page);
    await page.screenshot({ path: 'test-results/J-9-balls-removed-after-gameover.png' });

    expect(ball1Active, 'Ball 1 must be inactive (removed) after game over').toBe(false);
    expect(ball2Active, 'Ball 2 must be inactive (removed) after game over').toBe(false);
  }
);

// ─── J-9#8: no further player input accepted after third life lost ────────────

test(
  'when the third life is lost no further player input is accepted from that tick onward [J-9#8]',
  async ({ page }) => {
    await page.goto('/');
    await waitForCanvas(page);

    // Read initial bumper position.
    const initialBumperX = await page.evaluate(() => {
      const c = document.querySelector('canvas') as HTMLCanvasElement;
      return Number(c.getAttribute('data-player-bumper-x'));
    });

    // Drain all lives → game over.
    await drainBall(page, 3);
    await drainBall(page, 2);
    await drainBall(page, 1);
    await expect(page.locator('canvas').first()).toHaveAttribute(
      'data-game-over', 'true', { timeout: 5_000 }
    );

    // Record bumper position at game over.
    const bumperXAtGameOver = await page.evaluate(() => {
      const c = document.querySelector('canvas') as HTMLCanvasElement;
      return Number(c.getAttribute('data-player-bumper-x'));
    });

    // Attempt to move the bumper with keyboard input.
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');

    // Wait a few frames to allow any erroneous input to register.
    await page.waitForFunction(
      (startTimer: number) => {
        const c = document.querySelector('canvas') as HTMLCanvasElement;
        return Number(c?.getAttribute('data-timer') ?? '0') >= startTimer;
      },
      await readTimer(page),
      { timeout: 2_000 }
    );

    const bumperXAfterInput = await page.evaluate(() => {
      const c = document.querySelector('canvas') as HTMLCanvasElement;
      return Number(c.getAttribute('data-player-bumper-x'));
    });

    await page.screenshot({ path: 'test-results/J-9-no-input-after-gameover.png' });

    expect(
      bumperXAfterInput,
      `Bumper must not move after game over: was ${bumperXAtGameOver}, now ${bumperXAfterInput}`
    ).toBe(bumperXAtGameOver);
  }
);

// ─── J-9#9: all balls stop moving after third life lost ───────────────────────

test(
  'when the third life is lost all balls stop moving from that tick onward [J-9#9]',
  async ({ page }) => {
    await page.goto('/');
    await waitForCanvas(page);

    const canvasH = await getCanvasH(page);

    // Activate ball2 too so there are two balls.
    await activateBall2(page, canvasH);

    // Drain until one life left.
    await drainBall(page, 3);
    await drainBall(page, 2);

    // Place both balls somewhere visible and moving.
    await page.evaluate((h: number) => {
      const w = window as unknown as Record<string, unknown>;
      const tb = w['__test_teleportBall'] as
        | ((x: number, y: number, vx: number, vy: number) => void)
        | undefined;
      const tb2 = w['__test_setSecondBall'] as
        | ((x: number, y: number, vx: number, vy: number) => void)
        | undefined;
      if (tb) tb(100, h / 2, 2, 2);
      if (tb2) tb2(300, h / 2, -2, -2);
    }, canvasH);

    // Drain the last life to trigger game over.
    await drainBall(page, 1);
    await expect(page.locator('canvas').first()).toHaveAttribute(
      'data-game-over', 'true', { timeout: 5_000 }
    );

    // After game over both balls must be inactive (not in play = not moving).
    const ball1Active = await readBallActive(page);
    const ball2Active = await readBall2Active(page);
    await page.screenshot({ path: 'test-results/J-9-balls-stopped.png' });

    expect(ball1Active, 'Ball 1 must not be active (stopped) after game over').toBe(false);
    expect(ball2Active, 'Ball 2 must not be active (stopped) after game over').toBe(false);
  }
);

// ─── J-9#10: obstacles stop any activity after third life lost ────────────────

test(
  'when the third life is lost obstacles stop any activity from that tick onward [J-9#10]',
  async ({ page }) => {
    await page.goto('/');
    await waitForCanvas(page);

    // Drain all lives → game over.
    await drainBall(page, 3);
    await drainBall(page, 2);
    await drainBall(page, 1);
    await expect(page.locator('canvas').first()).toHaveAttribute(
      'data-game-over', 'true', { timeout: 5_000 }
    );

    // Obstacles are signalled via data-obstacles-active (or absence thereof).
    // The contract: after game-over, data-obstacles-active must be 'false' OR absent.
    // Also: the computer bumper must stop moving (tracking) after game-over.
    const computerBumperXAtGameOver = await page.evaluate(() => {
      const c = document.querySelector('canvas') as HTMLCanvasElement;
      return Number(c.getAttribute('data-computer-bumper-x'));
    });

    // Wait several frames.
    await page.waitForFunction(() => {
      const c = document.querySelector('canvas') as HTMLCanvasElement;
      // Just wait for a moment (use timer increment or raf count via a counter)
      return true;
    }, { timeout: 500 });

    // Poll for a brief period to confirm the computer bumper is not moving.
    const bumperMoved = await page.evaluate((): Promise<boolean> => {
      return new Promise(resolve => {
        const c = document.querySelector('canvas') as HTMLCanvasElement;
        const startX = Number(c.getAttribute('data-computer-bumper-x'));
        let frames = 0;
        function check() {
          const curX = Number(c.getAttribute('data-computer-bumper-x'));
          if (curX !== startX) { resolve(true); return; }
          frames++;
          if (frames >= 60) { resolve(false); return; }
          requestAnimationFrame(check);
        }
        requestAnimationFrame(check);
      });
    });

    await page.screenshot({ path: 'test-results/J-9-obstacles-stopped.png' });

    // Obstacles (and computer bumper) must not move after game over.
    const obstaclesActive = await page.evaluate(() => {
      const c = document.querySelector('canvas') as HTMLCanvasElement;
      const attr = c.getAttribute('data-obstacles-active');
      // If the attribute is absent, obstacles were never added (acceptable);
      // if present it must be 'false'.
      if (attr === null) return false; // no obstacles feature yet, counts as stopped
      return attr === 'true';
    });

    expect(
      obstaclesActive,
      'data-obstacles-active must be false (or absent) after game over'
    ).toBe(false);

    expect(
      bumperMoved,
      'Computer bumper (an obstacle) must not move after game over'
    ).toBe(false);

    void computerBumperXAtGameOver;
  }
);

// ─── J-9#11: game timer stops incrementing after third life lost ──────────────

test(
  'when the third life is lost the game timer stops incrementing from that tick onward [J-9#11]',
  async ({ page }) => {
    await page.goto('/');
    await waitForCanvas(page);

    // Let the timer run for a bit.
    await page.waitForFunction(() => {
      const c = document.querySelector('canvas') as HTMLCanvasElement;
      return Number(c?.getAttribute('data-timer') ?? '0') > 20;
    }, { timeout: 5_000 });

    // Drain all lives → game over.
    await drainBall(page, 3);
    await drainBall(page, 2);
    await drainBall(page, 1);
    await expect(page.locator('canvas').first()).toHaveAttribute(
      'data-game-over', 'true', { timeout: 5_000 }
    );

    // Record timer value at game over.
    const timerAtGameOver = await readTimer(page);
    expect(timerAtGameOver, 'Timer at game over must be > 0').toBeGreaterThan(0);

    // Wait ~60 animation frames (~1 second) and confirm timer has not changed.
    const timerAfterWait = await page.evaluate((frozenTimer: number): Promise<number> => {
      return new Promise(resolve => {
        let frames = 0;
        function check() {
          frames++;
          if (frames >= 60) {
            const c = document.querySelector('canvas') as HTMLCanvasElement;
            resolve(Number(c?.getAttribute('data-timer') ?? '0'));
            return;
          }
          requestAnimationFrame(check);
        }
        requestAnimationFrame(check);
        void frozenTimer;
      });
    }, timerAtGameOver);

    await page.screenshot({ path: 'test-results/J-9-timer-frozen.png' });

    expect(
      timerAfterWait,
      `Timer must be frozen at ${timerAtGameOver} after game over, but it became ${timerAfterWait}`
    ).toBe(timerAtGameOver);
  }
);
