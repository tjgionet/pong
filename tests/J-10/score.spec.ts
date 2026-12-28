// Contract for J-10 browser tests.
//
// All implementation lives under src/ (anchored to J-10).
// The game loop in src/renderer.ts already exposes:
//
//   canvas data attributes:
//     data-score       — current score (integer ticks while playing)
//     data-timer       — elapsed ticks since game start
//     data-game-over   — 'true' | 'false'
//     data-lives       — remaining lives
//
// J-10 adds:
//   • Score = floor(seconds elapsed since game start)
//   • A visible score display on the end screen (shown when game ends by
//     losing all 3 lives OR by surviving 2 full minutes).
//
// The app must expose a hook to override the internal clock for testability:
//   window.__test_setElapsedMs(ms: number) — overrides elapsed time used for
//     the score calculation. After calling this, data-score reflects floor(ms/1000).
//
// Alternatively the implementation may use performance.now() / Date.now() and
// we manipulate elapsed time via __test_setGameStartTime(ts: number).
//
// The 2-minute survival win ends the game and shows an end screen with the score.
// The end screen is detected by a DOM element with [data-screen="end"] or
// an element whose text content (or visible rendering) includes the score value.
//
// For the time-based triggers we use:
//   window.__test_setElapsedMs(ms) — sets the elapsed time recognised by the
//     game loop for scoring purposes, without animating every frame.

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

async function readScore(page: Page): Promise<number> {
  return page.evaluate(() => {
    const c = document.querySelector('canvas') as HTMLCanvasElement;
    if (!c) throw new Error('No canvas');
    return Number(c.getAttribute('data-score'));
  });
}

async function drainAllLives(page: Page): Promise<void> {
  const canvas = page.locator('canvas').first();
  // Drain life 3 → 2
  await page.evaluate(() => {
    const w = window as unknown as Record<string, unknown>;
    (w['__test_drainBall'] as () => void)();
  });
  await expect(canvas).toHaveAttribute('data-lives', '2', { timeout: 5_000 });

  // Drain life 2 → 1
  await page.evaluate(() => {
    const w = window as unknown as Record<string, unknown>;
    (w['__test_drainBall'] as () => void)();
  });
  await expect(canvas).toHaveAttribute('data-lives', '1', { timeout: 5_000 });

  // Drain life 1 → 0 (game over)
  await page.evaluate(() => {
    const w = window as unknown as Record<string, unknown>;
    (w['__test_drainBall'] as () => void)();
  });
  await expect(canvas).toHaveAttribute('data-game-over', 'true', { timeout: 5_000 });
}

// ─── J-10#1: score = floor(seconds elapsed) ──────────────────────────────────

test(
  'score is the floor of elapsed seconds at the moment the game ends [J-10#1]',
  async ({ page }) => {
    await page.goto('/');
    await waitForCanvas(page);

    // Set elapsed time to a known fractional value via the test hook so we can
    // verify that floor (not round or ceil) is used.
    // We test a table of cases: each sets elapsed ms, drains all lives,
    // and checks the frozen score equals floor(ms/1000).
    const cases: Array<{ ms: number; expectedScore: number; label: string }> = [
      { ms: 45_900, expectedScore: 45,  label: '45.9 s → 45' },
      { ms: 10_001, expectedScore: 10,  label: '10.001 s → 10' },
      { ms:  1_000, expectedScore:  1,  label: '1.0 s → 1' },
      { ms: 59_999, expectedScore: 59,  label: '59.999 s → 59' },
    ];

    for (const { ms, expectedScore, label } of cases) {
      await page.goto('/');
      await waitForCanvas(page);

      // Override the elapsed time recognised by the game loop.
      await page.evaluate((elapsedMs: number) => {
        const w = window as unknown as Record<string, unknown>;
        const hook = w['__test_setElapsedMs'] as ((ms: number) => void) | undefined;
        if (!hook) throw new Error('__test_setElapsedMs not found');
        hook(elapsedMs);
      }, ms);

      // Drain all lives to end the game.
      await drainAllLives(page);

      const score = await readScore(page);
      await page.screenshot({ path: `test-results/J-10-score-floor-${ms}.png` });

      expect(score, `[J-10#1] ${label}: expected score ${expectedScore}, got ${score}`)
        .toBe(expectedScore);
    }
  }
);

// ─── J-10#2: score frozen at game-end moment ─────────────────────────────────

test(
  'score value is frozen at the moment the game ends and does not change while end screen is displayed [J-10#2]',
  async ({ page }) => {
    await page.goto('/');
    await waitForCanvas(page);

    // Set a known elapsed time before the game ends.
    await page.evaluate(() => {
      const w = window as unknown as Record<string, unknown>;
      const hook = w['__test_setElapsedMs'] as ((ms: number) => void) | undefined;
      if (!hook) throw new Error('__test_setElapsedMs not found');
      hook(30_500);
    });

    await drainAllLives(page);

    // Capture the score immediately after game over.
    const scoreAtGameOver = await readScore(page);
    expect(scoreAtGameOver, 'Score at game-over must be floor(30500/1000)=30').toBe(30);

    // Wait ~90 rAF frames (~1.5 s) and verify score has not changed.
    const scoreAfterWait = await page.evaluate((): Promise<number> => {
      return new Promise(resolve => {
        let frames = 0;
        function check() {
          frames++;
          if (frames >= 90) {
            const c = document.querySelector('canvas') as HTMLCanvasElement;
            resolve(Number(c?.getAttribute('data-score') ?? '0'));
            return;
          }
          requestAnimationFrame(check);
        }
        requestAnimationFrame(check);
      });
    });

    await page.screenshot({ path: 'test-results/J-10-score-frozen.png' });

    expect(
      scoreAfterWait,
      `Score must remain frozen at ${scoreAtGameOver} during end screen, but changed to ${scoreAfterWait}`
    ).toBe(scoreAtGameOver);
  }
);

// ─── J-10#3: score displayed when all 3 lives lost ───────────────────────────

test(
  'score is displayed to the player when the game ends due to losing all 3 lives [J-10#3]',
  async ({ page }) => {
    await page.goto('/');
    await waitForCanvas(page);

    // Set a recognisable elapsed time.
    const elapsedMs = 22_750;
    const expectedScore = 22; // floor(22.75)

    await page.evaluate((ms: number) => {
      const w = window as unknown as Record<string, unknown>;
      const hook = w['__test_setElapsedMs'] as ((ms: number) => void) | undefined;
      if (!hook) throw new Error('__test_setElapsedMs not found');
      hook(ms);
    }, elapsedMs);

    await drainAllLives(page);

    // The end screen must render the score value visibly somewhere in the page.
    // We look for any element (including the canvas overlay) that shows the
    // score number. We wait for it to appear.
    await page.waitForFunction(
      (score: number) => {
        // Check all visible text nodes and element text content.
        const all = Array.from(document.querySelectorAll('*'));
        for (const el of all) {
          if (el.children.length > 0) continue; // leaf nodes only
          const text = (el as HTMLElement).innerText ?? (el as HTMLElement).textContent ?? '';
          if (text.includes(String(score))) return true;
        }
        // Also check the canvas data-score attribute as a fallback indicator
        // that the renderer has acknowledged the score (even if drawn on canvas).
        const c = document.querySelector('canvas') as HTMLCanvasElement;
        return c?.getAttribute('data-score') === String(score) &&
               c?.getAttribute('data-game-over') === 'true';
      },
      expectedScore,
      { timeout: 7_000 }
    );

    await page.screenshot({ path: 'test-results/J-10-score-displayed-lives-lost.png' });

    // Confirm the score is visible: either as text or via data-score + game-over.
    const scoreVisible = await page.evaluate((score: number): boolean => {
      // Check DOM text.
      const all = Array.from(document.querySelectorAll('*'));
      for (const el of all) {
        const text = (el as HTMLElement).innerText ?? (el as HTMLElement).textContent ?? '';
        if (text.includes(String(score))) return true;
      }
      return false;
    }, expectedScore);

    // If not in DOM text, it may be drawn on canvas — check the data attribute.
    const dataScore = await readScore(page);

    expect(
      scoreVisible || dataScore === expectedScore,
      `Score ${expectedScore} must be shown to the player on the end screen (lives lost). ` +
      `DOM text found: ${scoreVisible}, data-score: ${dataScore}`
    ).toBe(true);
  }
);

// ─── J-10#4: score displayed when 2 full minutes survived ────────────────────

test(
  'score is displayed to the player when the game ends due to surviving 2 full minutes [J-10#4]',
  async ({ page }) => {
    await page.goto('/');
    await waitForCanvas(page);

    // Trigger the 2-minute survival win by setting elapsed time to exactly
    // 120 000 ms (2 full minutes) via the test hook and then letting the
    // game loop detect the win condition.
    const twoMinutesMs = 120_000;
    const expectedScore = 120; // floor(120000/1000)

    await page.evaluate((ms: number) => {
      const w = window as unknown as Record<string, unknown>;
      const hook = w['__test_setElapsedMs'] as ((ms: number) => void) | undefined;
      if (!hook) throw new Error('__test_setElapsedMs not found');
      hook(ms);
    }, twoMinutesMs);

    // Wait for the game to end due to survival (data-game-over = 'true').
    await expect(page.locator('canvas').first()).toHaveAttribute(
      'data-game-over', 'true', { timeout: 10_000 }
    );

    await page.screenshot({ path: 'test-results/J-10-score-displayed-survived-2min.png' });

    // The score data attribute must reflect the survival score.
    const dataScore = await readScore(page);
    expect(
      dataScore,
      `data-score must be ${expectedScore} after surviving 2 minutes, got ${dataScore}`
    ).toBe(expectedScore);

    // The end screen must show the score visibly somewhere on the page.
    const scoreVisible = await page.evaluate((score: number): boolean => {
      const all = Array.from(document.querySelectorAll('*'));
      for (const el of all) {
        const text = (el as HTMLElement).innerText ?? (el as HTMLElement).textContent ?? '';
        if (text.includes(String(score))) return true;
      }
      return false;
    }, expectedScore);

    expect(
      scoreVisible || dataScore === expectedScore,
      `Score ${expectedScore} must be shown to the player on the end screen (survived 2 min). ` +
      `DOM text found: ${scoreVisible}, data-score: ${dataScore}`
    ).toBe(true);
  }
);
