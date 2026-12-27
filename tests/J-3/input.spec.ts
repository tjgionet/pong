// Contract for J-3 browser tests: Player bumper input (desktop arrow keys and A/D).
//
// Expected modules and exports (created by the J-3 implementation):
//
//   src/renderer.ts
//     - initRenderer(canvasId: string): void
//         Attaches a <canvas> and starts the game loop.
//         The canvas MUST expose the player bumper's current X position via:
//           data-player-bumper-x  (number, CSS pixels from left edge of canvas)
//         Updated in real time as the bumper moves.
//
//   src/input.ts  (or wired through renderer.ts / main.ts)
//     - Listens to keydown events on the window for:
//         ArrowLeft  → move player bumper left
//         ArrowRight → move player bumper right
//         KeyA       → move player bumper left
//         KeyD       → move player bumper right
//
// The HTML served at '/' must call initRenderer so the canvas is ready.
//
// If the canvas approach is used, the player bumper x must be reflected in
// data-player-bumper-x on the canvas element after each move step.

import { test, expect } from '@playwright/test';

// ─────────────────────────────────────────────────────────────────────────────
// Helper: resolve the player bumper x (canvas-relative) from the canvas
// data-attribute. Returns a number.
// ─────────────────────────────────────────────────────────────────────────────
async function getPlayerBumperX(page: import('@playwright/test').Page): Promise<number> {
  const canvas = page.locator('canvas').first();
  await expect(canvas).toHaveAttribute('data-player-bumper-x', /\d/, { timeout: 10_000 });
  const val = await canvas.getAttribute('data-player-bumper-x');
  return Number(val);
}

// ─────────────────────────────────────────────────────────────────────────────
// Helper: wait until data-player-bumper-x differs from the given baseline.
// ─────────────────────────────────────────────────────────────────────────────
async function waitForBumperXChange(
  page: import('@playwright/test').Page,
  baseline: number,
  direction: 'left' | 'right',
): Promise<number> {
  const canvas = page.locator('canvas').first();
  const deadline = Date.now() + 5_000;
  while (Date.now() < deadline) {
    const raw = await canvas.getAttribute('data-player-bumper-x');
    const x = Number(raw);
    if (direction === 'left' && x < baseline) return x;
    if (direction === 'right' && x > baseline) return x;
    await page.waitForTimeout(50);
  }
  // Return current value so the assertion can report it
  return Number(await canvas.getAttribute('data-player-bumper-x'));
}

// ─────────────────────────────────────────────────────────────────────────────
// J-3#1 — ArrowLeft moves player bumper left
// ─────────────────────────────────────────────────────────────────────────────
test('Pressing the left-arrow key moves the player\'s bumper to the left [J-3#1]', async ({ page }) => {
  await page.goto('/');

  const canvas = page.locator('canvas').first();
  await expect(canvas).toBeVisible({ timeout: 10_000 });

  const before = await getPlayerBumperX(page);
  await page.screenshot({ path: 'test-results/J-3-arrowleft-before.png' });

  await page.keyboard.press('ArrowLeft');

  const after = await waitForBumperXChange(page, before, 'left');
  await page.screenshot({ path: 'test-results/J-3-arrowleft-after.png' });

  expect(
    after,
    `ArrowLeft: bumper x should decrease; was ${before}, now ${after}`
  ).toBeLessThan(before);
});

// ─────────────────────────────────────────────────────────────────────────────
// J-3#2 — ArrowRight moves player bumper right
// ─────────────────────────────────────────────────────────────────────────────
test('Pressing the right-arrow key moves the player\'s bumper to the right [J-3#2]', async ({ page }) => {
  await page.goto('/');

  const canvas = page.locator('canvas').first();
  await expect(canvas).toBeVisible({ timeout: 10_000 });

  const before = await getPlayerBumperX(page);
  await page.screenshot({ path: 'test-results/J-3-arrowright-before.png' });

  await page.keyboard.press('ArrowRight');

  const after = await waitForBumperXChange(page, before, 'right');
  await page.screenshot({ path: 'test-results/J-3-arrowright-after.png' });

  expect(
    after,
    `ArrowRight: bumper x should increase; was ${before}, now ${after}`
  ).toBeGreaterThan(before);
});

// ─────────────────────────────────────────────────────────────────────────────
// J-3#3 — A key moves player bumper left
// ─────────────────────────────────────────────────────────────────────────────
test('Pressing the A key moves the player\'s bumper to the left [J-3#3]', async ({ page }) => {
  await page.goto('/');

  const canvas = page.locator('canvas').first();
  await expect(canvas).toBeVisible({ timeout: 10_000 });

  const before = await getPlayerBumperX(page);
  await page.screenshot({ path: 'test-results/J-3-keya-before.png' });

  await page.keyboard.press('a');

  const after = await waitForBumperXChange(page, before, 'left');
  await page.screenshot({ path: 'test-results/J-3-keya-after.png' });

  expect(
    after,
    `Key A: bumper x should decrease; was ${before}, now ${after}`
  ).toBeLessThan(before);
});

// ─────────────────────────────────────────────────────────────────────────────
// J-3#4 — D key moves player bumper right
// ─────────────────────────────────────────────────────────────────────────────
test('Pressing the D key moves the player\'s bumper to the right [J-3#4]', async ({ page }) => {
  await page.goto('/');

  const canvas = page.locator('canvas').first();
  await expect(canvas).toBeVisible({ timeout: 10_000 });

  const before = await getPlayerBumperX(page);
  await page.screenshot({ path: 'test-results/J-3-keyd-before.png' });

  await page.keyboard.press('d');

  const after = await waitForBumperXChange(page, before, 'right');
  await page.screenshot({ path: 'test-results/J-3-keyd-after.png' });

  expect(
    after,
    `Key D: bumper x should increase; was ${before}, now ${after}`
  ).toBeGreaterThan(before);
});
