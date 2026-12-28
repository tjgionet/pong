// Contract for J-11 browser tests.
//
// All implementation lives under src/ (anchor: src/).
// Requires J-9 (lives system, drain hooks) and J-10 (scoring, elapsed-ms override).
//
// J-11 adds:
//   • When game timer reaches exactly 120 s AND the player has not lost all lives
//     on that same tick → game ends, fireworks animation is displayed.
//   • If the last life is lost on the same tick the timer reaches 120 s →
//     outcome is a LOSS (game ends, no fireworks).
//   • Game does not end before 120 s while player still has at least one life.
//   • No fireworks when the game ends due to losing all 3 lives.
//   • End screen shows a Play Again button after both a loss and a win;
//     activating it starts a new game.
//   • Play Again resets: 3 lives, score 0, timer 0, ball speed to starting
//     speed, computer bumper speed to starting speed, no obstacles, exactly
//     one ball in play.
//
// Canvas data attributes already defined by earlier jobs:
//   data-lives           — remaining lives
//   data-game-over       — 'true' | 'false'
//   data-score           — current score
//   data-timer           — elapsed ticks
//   data-ball-active     — 'true' | 'false'
//   data-ball2-active    — 'true' | 'false'
//   data-ball-speed      — sqrt(vx²+vy²) of ball 1
//   data-computer-speed  — computer bumper's current speed cap
//   data-obstacle-count  — number of active obstacles
//   data-game-elapsed-ms — elapsed ms used by speed ramp
//
// J-11 adds:
//   data-fireworks       — 'true' when a fireworks animation is active,
//                          'false' or absent otherwise
//   data-win             — 'true' when the game ended as a win (survived 2 min),
//                          'false' or absent otherwise
//
// window.__test_setElapsedMs(ms)  — overrides elapsed time (from J-10)
// window.__test_drainBall()       — drain primary ball (from J-9)
//
// Play Again button: a button (or element with role="button") whose visible
//   text or accessible name contains "Play Again" (case-insensitive).

import { test, expect, type Page } from '@playwright/test';

// ─── helpers ─────────────────────────────────────────────────────────────────

async function waitForCanvas(page: Page): Promise<void> {
  await expect(page.locator('canvas').first()).toHaveAttribute(
    'data-lives', /^\d/, { timeout: 10_000 }
  );
  await expect(page.locator('canvas').first()).toHaveAttribute(
    'data-game-over', /true|false/, { timeout: 10_000 }
  );
}

async function setElapsedMs(page: Page, ms: number): Promise<void> {
  await page.evaluate((elapsedMs: number) => {
    const w = window as unknown as Record<string, unknown>;
    const hook = w['__test_setElapsedMs'] as ((ms: number) => void) | undefined;
    if (!hook) throw new Error('__test_setElapsedMs not found');
    hook(elapsedMs);
  }, ms);
}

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

async function readAttr(page: Page, attr: string): Promise<string> {
  return page.evaluate((a: string) => {
    const c = document.querySelector('canvas') as HTMLCanvasElement;
    return c?.getAttribute(a) ?? '';
  }, attr);
}

async function readNumAttr(page: Page, attr: string): Promise<number> {
  return Number(await readAttr(page, attr));
}

/** Locate the Play Again button (visible, any type) */
function playAgainLocator(page: Page) {
  return page.getByRole('button', { name: /play again/i }).first();
}

/** Wait until the game-over state is true (win or loss). */
async function waitForGameOver(page: Page): Promise<void> {
  await expect(page.locator('canvas').first()).toHaveAttribute(
    'data-game-over', 'true', { timeout: 10_000 }
  );
}

/** Drain all 3 lives → loss screen. */
async function drainAllLives(page: Page): Promise<void> {
  await drainBall(page, 3);
  await drainBall(page, 2);
  await drainBall(page, 1);
  await waitForGameOver(page);
}

// ─── J-11#1: reaching 120 s with lives remaining ends game with fireworks ─────

test(
  'when the game timer reaches exactly 120 seconds and the player has not lost all lives on that same tick the game ends and a fireworks animation is displayed [J-11#1]',
  async ({ page }) => {
    await page.goto('/');
    await waitForCanvas(page);

    // Set elapsed time to exactly 120 000 ms — the win threshold.
    await setElapsedMs(page, 120_000);

    // Wait for the game to end.
    await waitForGameOver(page);

    await page.screenshot({ path: 'test-results/J-11-win-fireworks.png' });

    // The game must register as a WIN.
    const isWin = await readAttr(page, 'data-win');
    expect(isWin, 'data-win must be "true" when surviving 120 s with lives remaining').toBe('true');

    // A fireworks animation must be active.
    const fireworks = await readAttr(page, 'data-fireworks');
    expect(
      fireworks,
      'data-fireworks must be "true" when the game ends as a win at 120 s'
    ).toBe('true');
  }
);

// ─── J-11#2: last life lost on same tick as 120 s → outcome is a loss ────────

test(
  'if the player\'s last life is lost on the same tick that the game timer reaches 120 seconds the outcome is a loss with no fireworks [J-11#2]',
  async ({ page }) => {
    await page.goto('/');
    await waitForCanvas(page);

    // Bring lives down to 1.
    await drainBall(page, 3);
    await drainBall(page, 2);

    const canvas = page.locator('canvas').first();
    await expect(canvas).toHaveAttribute('data-lives', '1', { timeout: 5_000 });

    // Set elapsed to 120 000 ms AND drain the last life on the same tick.
    // We do both in a single evaluate so they land on the same game-loop tick.
    await page.evaluate(() => {
      const w = window as unknown as Record<string, unknown>;
      const setMs = w['__test_setElapsedMs'] as ((ms: number) => void) | undefined;
      const drain = w['__test_drainBall'] as (() => void) | undefined;
      if (!setMs || !drain) throw new Error('hooks not found');
      setMs(120_000);
      drain();
    });

    await waitForGameOver(page);

    await page.screenshot({ path: 'test-results/J-11-last-life-at-120s.png' });

    // Must be a LOSS (data-win = 'false' or absent, NOT 'true').
    const isWin = await readAttr(page, 'data-win');
    expect(
      isWin,
      'data-win must NOT be "true" when last life is lost on the same tick as 120 s'
    ).not.toBe('true');

    // No fireworks for a loss.
    const fireworks = await readAttr(page, 'data-fireworks');
    expect(
      fireworks,
      'data-fireworks must NOT be "true" when last life is lost on the 120 s tick'
    ).not.toBe('true');
  }
);

// ─── J-11#3: game does not end before 120 s with lives remaining ──────────────

test(
  'the game does not end due to the timer before 120 seconds have elapsed when the player still has at least one life remaining [J-11#3]',
  async ({ page }) => {
    await page.goto('/');
    await waitForCanvas(page);

    // Check several elapsed times just before 120 s.
    const cases = [
      { ms: 0,       label: '0 ms (start)' },
      { ms: 60_000,  label: '60 000 ms (1 min)' },
      { ms: 119_999, label: '119 999 ms (just before 120 s)' },
    ];

    for (const { ms, label } of cases) {
      await setElapsedMs(page, ms);

      // Wait one game loop tick.
      await page.waitForFunction(
        (expectedMs: number) => {
          const c = document.querySelector('canvas') as HTMLCanvasElement | null;
          if (!c) return false;
          const reported = Number(c.getAttribute('data-game-elapsed-ms') ?? '-1');
          return Math.abs(reported - expectedMs) <= 100;
        },
        ms,
        { timeout: 5_000 }
      );

      const gameOver = await readAttr(page, 'data-game-over');
      await page.screenshot({ path: `test-results/J-11-no-early-end-${ms}ms.png` });

      expect(
        gameOver,
        `[J-11#3] Game must NOT be over at ${label} while player has lives`
      ).toBe('false');
    }
  }
);

// ─── J-11#4: no fireworks when all 3 lives are lost ──────────────────────────

test(
  'no fireworks animation is shown when the game ends due to the player losing all 3 lives [J-11#4]',
  async ({ page }) => {
    await page.goto('/');
    await waitForCanvas(page);

    // Drain all three lives (never reach 120 s).
    await drainAllLives(page);

    await page.screenshot({ path: 'test-results/J-11-no-fireworks-on-loss.png' });

    // No fireworks must be shown.
    const fireworks = await readAttr(page, 'data-fireworks');
    expect(
      fireworks,
      'data-fireworks must NOT be "true" when game ends by losing all 3 lives'
    ).not.toBe('true');

    // Additionally: win flag must not be set.
    const isWin = await readAttr(page, 'data-win');
    expect(
      isWin,
      'data-win must NOT be "true" when game ends by losing all 3 lives'
    ).not.toBe('true');
  }
);

// ─── J-11#5: Play Again button appears after both a loss and a win ────────────

test(
  'the end screen displays a Play Again button after a loss and after a win, and activating it starts a new game [J-11#5]',
  async ({ page }) => {
    // ── LOSS case ──
    await page.goto('/');
    await waitForCanvas(page);

    await drainAllLives(page);

    const btnLoss = playAgainLocator(page);
    await expect(btnLoss).toBeVisible({ timeout: 5_000 });
    await page.screenshot({ path: 'test-results/J-11-play-again-after-loss.png' });

    // Click Play Again → new game must start (game-over becomes false).
    await btnLoss.click();
    await expect(page.locator('canvas').first()).toHaveAttribute(
      'data-game-over', 'false', { timeout: 7_000 }
    );
    await page.screenshot({ path: 'test-results/J-11-new-game-after-loss.png' });

    // ── WIN case ──
    await page.goto('/');
    await waitForCanvas(page);

    await setElapsedMs(page, 120_000);
    await waitForGameOver(page);

    const btnWin = playAgainLocator(page);
    await expect(btnWin).toBeVisible({ timeout: 5_000 });
    await page.screenshot({ path: 'test-results/J-11-play-again-after-win.png' });

    // Click Play Again → new game must start.
    await btnWin.click();
    await expect(page.locator('canvas').first()).toHaveAttribute(
      'data-game-over', 'false', { timeout: 7_000 }
    );
    await page.screenshot({ path: 'test-results/J-11-new-game-after-win.png' });
  }
);

// ─── J-11#6: Play Again begins with 3 lives ──────────────────────────────────

test(
  'a game started with Play Again begins with 3 lives [J-11#6]',
  async ({ page }) => {
    await page.goto('/');
    await waitForCanvas(page);

    // Lose a life before restarting so the reset is meaningful.
    await drainBall(page, 3);
    await expect(page.locator('canvas').first()).toHaveAttribute('data-lives', '2', { timeout: 5_000 });

    // Drain remaining two lives to reach end screen.
    await drainBall(page, 2);
    await drainBall(page, 1);
    await waitForGameOver(page);

    // Click Play Again.
    await playAgainLocator(page).click();
    await expect(page.locator('canvas').first()).toHaveAttribute(
      'data-game-over', 'false', { timeout: 7_000 }
    );

    const lives = await readNumAttr(page, 'data-lives');
    await page.screenshot({ path: 'test-results/J-11-play-again-lives.png' });

    expect(lives, 'Play Again must reset lives to 3').toBe(3);
  }
);

// ─── J-11#7: Play Again begins with score 0 ──────────────────────────────────

test(
  'a game started with Play Again begins with a score of 0 whatever the last game\'s score was [J-11#7]',
  async ({ page }) => {
    await page.goto('/');
    await waitForCanvas(page);

    // Accumulate a score before the game ends.
    await setElapsedMs(page, 55_000); // score = 55

    // End the game via lives lost.
    await drainAllLives(page);

    // Confirm score > 0 before restarting.
    const scoreBeforeRestart = await readNumAttr(page, 'data-score');
    expect(scoreBeforeRestart, 'Score before restart must be > 0').toBeGreaterThan(0);

    // Click Play Again.
    await playAgainLocator(page).click();
    await expect(page.locator('canvas').first()).toHaveAttribute(
      'data-game-over', 'false', { timeout: 7_000 }
    );

    const scoreAfterRestart = await readNumAttr(page, 'data-score');
    await page.screenshot({ path: 'test-results/J-11-play-again-score.png' });

    expect(scoreAfterRestart, 'Play Again must reset score to 0').toBe(0);
  }
);

// ─── J-11#8: Play Again begins with timer at 0 ───────────────────────────────

test(
  'a game started with Play Again begins with the game timer at 0 [J-11#8]',
  async ({ page }) => {
    await page.goto('/');
    await waitForCanvas(page);

    // Let the timer run, then end the game.
    await page.waitForFunction(
      () => Number((document.querySelector('canvas') as HTMLCanvasElement)
        ?.getAttribute('data-timer') ?? '0') > 20,
      { timeout: 5_000 }
    );

    await drainAllLives(page);

    // Confirm timer > 0 before restart.
    const timerBefore = await readNumAttr(page, 'data-timer');
    expect(timerBefore, 'Timer before restart must be > 0').toBeGreaterThan(0);

    // Click Play Again.
    await playAgainLocator(page).click();
    await expect(page.locator('canvas').first()).toHaveAttribute(
      'data-game-over', 'false', { timeout: 7_000 }
    );

    // Immediately after restart the timer must be at or very near 0.
    // We allow up to 5 ticks for the first rAF callback.
    const timerAfter = await readNumAttr(page, 'data-timer');
    await page.screenshot({ path: 'test-results/J-11-play-again-timer.png' });

    expect(
      timerAfter,
      `Play Again must reset the timer to 0 (got ${timerAfter})`
    ).toBeLessThanOrEqual(5);
  }
);

// ─── J-11#9: Play Again begins with ball at starting speed ───────────────────

test(
  'a game started with Play Again begins with the ball at the starting speed [J-11#9]',
  async ({ page }) => {
    await page.goto('/');
    await waitForCanvas(page);

    // Note the starting speed from the very first game.
    await page.waitForFunction(
      () => Number((document.querySelector('canvas') as HTMLCanvasElement)
        ?.getAttribute('data-ball-speed') ?? '0') > 0,
      { timeout: 5_000 }
    );
    const initialSpeed = await readNumAttr(page, 'data-ball-speed');
    const canvasH = await readNumAttr(page, 'data-canvas-h');

    // Advance to late game so the ball is at a higher speed.
    await setElapsedMs(page, 100_000);

    // End the game.
    await drainAllLives(page);

    // Click Play Again.
    await playAgainLocator(page).click();
    await expect(page.locator('canvas').first()).toHaveAttribute(
      'data-game-over', 'false', { timeout: 7_000 }
    );

    // Wait for the ball to be active and speed reported.
    await page.waitForFunction(
      () => Number((document.querySelector('canvas') as HTMLCanvasElement)
        ?.getAttribute('data-ball-speed') ?? '0') > 0,
      { timeout: 5_000 }
    );

    const speedAfterRestart = await readNumAttr(page, 'data-ball-speed');
    await page.screenshot({ path: 'test-results/J-11-play-again-ball-speed.png' });

    // The starting speed is canvasH / (3 * 60). Allow ±20% tolerance.
    const expectedStartSpeed = canvasH / (3 * 60);
    const tolerance = expectedStartSpeed * 0.2;

    expect(
      speedAfterRestart,
      `Ball speed after Play Again (${speedAfterRestart.toFixed(3)}) must be close to starting speed ` +
      `(${expectedStartSpeed.toFixed(3)} ± ${tolerance.toFixed(3)}); ` +
      `previous game had speed ≈ ${initialSpeed.toFixed(3)} at start`
    ).toBeGreaterThanOrEqual(expectedStartSpeed - tolerance);

    expect(
      speedAfterRestart,
      `Ball speed after Play Again (${speedAfterRestart.toFixed(3)}) must be close to starting speed ` +
      `(${expectedStartSpeed.toFixed(3)} ± ${tolerance.toFixed(3)})`
    ).toBeLessThanOrEqual(expectedStartSpeed + tolerance);
  }
);

// ─── J-11#10: Play Again begins with computer bumper at starting speed ────────

test(
  'a game started with Play Again begins with the computer\'s bumper at its starting speed [J-11#10]',
  async ({ page }) => {
    await page.goto('/');
    await waitForCanvas(page);

    // Note the initial computer speed.
    await page.waitForFunction(
      () => Number((document.querySelector('canvas') as HTMLCanvasElement)
        ?.getAttribute('data-computer-speed') ?? '0') > 0,
      { timeout: 5_000 }
    );
    const initialComputerSpeed = await readNumAttr(page, 'data-computer-speed');

    // Advance the ramp so the computer speed is higher.
    await setElapsedMs(page, 100_000);
    await page.waitForFunction(
      (ms: number) => Math.abs(
        Number((document.querySelector('canvas') as HTMLCanvasElement)
          ?.getAttribute('data-game-elapsed-ms') ?? '-1') - ms
      ) <= 100,
      100_000,
      { timeout: 5_000 }
    );
    const lateGameComputerSpeed = await readNumAttr(page, 'data-computer-speed');
    expect(
      lateGameComputerSpeed,
      'Computer speed at 100 s must be greater than at start'
    ).toBeGreaterThan(initialComputerSpeed);

    // End the game.
    await drainAllLives(page);

    // Click Play Again.
    await playAgainLocator(page).click();
    await expect(page.locator('canvas').first()).toHaveAttribute(
      'data-game-over', 'false', { timeout: 7_000 }
    );

    // Allow one rAF cycle for attributes to settle.
    await page.waitForFunction(
      () => Number((document.querySelector('canvas') as HTMLCanvasElement)
        ?.getAttribute('data-game-elapsed-ms') ?? '-1') >= 0,
      { timeout: 5_000 }
    );

    const speedAfterRestart = await readNumAttr(page, 'data-computer-speed');
    await page.screenshot({ path: 'test-results/J-11-play-again-computer-speed.png' });

    // Computer speed after restart must be close to its initial value (within 20%).
    const tolerance = initialComputerSpeed * 0.2;
    expect(
      speedAfterRestart,
      `Computer speed after Play Again (${speedAfterRestart.toFixed(3)}) must be close to ` +
      `initial speed (${initialComputerSpeed.toFixed(3)} ± ${tolerance.toFixed(3)})`
    ).toBeGreaterThanOrEqual(initialComputerSpeed - tolerance);

    expect(
      speedAfterRestart,
      `Computer speed after Play Again (${speedAfterRestart.toFixed(3)}) must be close to ` +
      `initial speed (${initialComputerSpeed.toFixed(3)} ± ${tolerance.toFixed(3)})`
    ).toBeLessThanOrEqual(initialComputerSpeed + tolerance);
  }
);

// ─── J-11#11: Play Again begins with no obstacles ─────────────────────────────

test(
  'a game started with Play Again begins with no obstacles in the play area [J-11#11]',
  async ({ page }) => {
    await page.goto('/');
    await waitForCanvas(page);

    // Advance past 90 s so all 3 obstacles appear.
    await setElapsedMs(page, 95_000);
    await page.waitForFunction(
      () => Number((document.querySelector('canvas') as HTMLCanvasElement)
        ?.getAttribute('data-obstacle-count') ?? '0') >= 3,
      { timeout: 5_000 }
    );

    const countBeforeEnd = await readNumAttr(page, 'data-obstacle-count');
    expect(countBeforeEnd, 'Must have 3 obstacles before game ends').toBe(3);

    // End the game.
    await drainAllLives(page);

    // Click Play Again.
    await playAgainLocator(page).click();
    await expect(page.locator('canvas').first()).toHaveAttribute(
      'data-game-over', 'false', { timeout: 7_000 }
    );

    // Allow one rAF to settle.
    await page.waitForFunction(
      () => (document.querySelector('canvas') as HTMLCanvasElement)
        ?.getAttribute('data-game-over') === 'false',
      { timeout: 5_000 }
    );

    const obstacleCount = await readNumAttr(page, 'data-obstacle-count');
    const obstaclesActive = await readAttr(page, 'data-obstacles-active');

    await page.screenshot({ path: 'test-results/J-11-play-again-no-obstacles.png' });

    expect(
      obstacleCount,
      `Play Again must start with 0 obstacles (got ${obstacleCount})`
    ).toBe(0);

    // data-obstacles-active must be false (or absent) at game start.
    expect(
      obstaclesActive === 'false' || obstaclesActive === '',
      `data-obstacles-active must be 'false' at the start of a new game (got '${obstaclesActive}')`
    ).toBe(true);
  }
);

// ─── J-11#12: Play Again begins with exactly one ball, no ball from last game ─

test(
  'a game started with Play Again begins with exactly one ball in play and no ball from the last game remains [J-11#12]',
  async ({ page }) => {
    await page.goto('/');
    await waitForCanvas(page);

    // Activate the second ball before the game ends.
    const canvasH = await readNumAttr(page, 'data-canvas-h');
    await page.evaluate((h: number) => {
      const w = window as unknown as Record<string, unknown>;
      const fn = w['__test_setSecondBall'] as
        | ((x: number, y: number, vx: number, vy: number) => void)
        | undefined;
      if (!fn) throw new Error('__test_setSecondBall not found');
      fn(200, h / 2, 0, 1);
    }, canvasH);

    await expect(page.locator('canvas').first()).toHaveAttribute(
      'data-ball2-active', 'true', { timeout: 5_000 }
    );

    // End the game.
    await drainAllLives(page);

    // Both balls must be inactive after game over (confirmed by prior jobs).
    const ball1ActiveEnd = await readAttr(page, 'data-ball-active');
    const ball2ActiveEnd = await readAttr(page, 'data-ball2-active');
    expect(ball1ActiveEnd, 'Ball 1 must be inactive after game over').toBe('false');
    expect(ball2ActiveEnd, 'Ball 2 must be inactive after game over').toBe('false');

    // Click Play Again.
    await playAgainLocator(page).click();
    await expect(page.locator('canvas').first()).toHaveAttribute(
      'data-game-over', 'false', { timeout: 7_000 }
    );

    // Allow a couple of rAF cycles for the new game to initialise.
    await page.waitForFunction(
      () => (document.querySelector('canvas') as HTMLCanvasElement)
        ?.getAttribute('data-ball-active') !== null,
      { timeout: 5_000 }
    );

    const ball1Active = await readAttr(page, 'data-ball-active');
    const ball2Active = await readAttr(page, 'data-ball2-active');

    await page.screenshot({ path: 'test-results/J-11-play-again-one-ball.png' });

    // Exactly one ball must be active: ball 1 yes, ball 2 no.
    expect(
      ball1Active,
      'After Play Again exactly one ball must be in play: ball 1 must be active'
    ).toBe('true');

    expect(
      ball2Active,
      'After Play Again exactly one ball must be in play: ball 2 must NOT be active (no ball from last game remains)'
    ).toBe('false');
  }
);
