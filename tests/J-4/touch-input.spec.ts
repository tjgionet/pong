// Contract for J-4 browser tests: Player bumper input (Android finger drag / touch).
//
// Expected modules and exports (created by the J-4 implementation):
//
//   src/renderer.ts  (or src/input.ts wired through renderer.ts / main.ts)
//     - initRenderer(canvasId: string): void
//         Attaches a <canvas> and starts the game loop.
//         The canvas MUST expose the player bumper's current X position via:
//           data-player-bumper-x  (number, CSS pixels from left edge of canvas)
//         Updated in real time as the bumper moves.
//
//     - Listens to touchmove (or pointerdown/pointermove) events on the canvas
//       (or document/window) so that:
//         dragging a finger LEFT  → player bumper moves left  (x decreases)
//         dragging a finger RIGHT → player bumper moves right (x increases)
//
// The HTML served at '/' must call initRenderer so the canvas is ready.
// The viewport used by the tests has touch enabled (hasTouch: true).

import { test, expect } from '@playwright/test';

// ─────────────────────────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────────────────────────

async function getPlayerBumperX(page: import('@playwright/test').Page): Promise<number> {
  const canvas = page.locator('canvas').first();
  await expect(canvas).toHaveAttribute('data-player-bumper-x', /\d/, { timeout: 10_000 });
  const val = await canvas.getAttribute('data-player-bumper-x');
  return Number(val);
}

/**
 * Wait until data-player-bumper-x moves in `direction` relative to `baseline`.
 * Bounded by time, not by a fixed count of short pauses.
 */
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
    await page.waitForTimeout(30);
  }
  return Number(await canvas.getAttribute('data-player-bumper-x'));
}

// ─────────────────────────────────────────────────────────────────────────────
// J-4#1 — Dragging a finger to the LEFT moves the player's bumper to the left
// ─────────────────────────────────────────────────────────────────────────────
test(
  'On a touch-capable viewport, dragging a finger to the left moves the player\'s bumper to the left [J-4#1]',
  async ({ browser }) => {
    // Create a touch-enabled context (simulates Android)
    const context = await browser.newContext({
      hasTouch: true,
      viewport: { width: 400, height: 700 },
    });
    const page = await context.newPage();
    await page.goto('/');

    const canvas = page.locator('canvas').first();
    await expect(canvas).toBeVisible({ timeout: 10_000 });
    await expect(canvas).toHaveAttribute('data-player-bumper-x', /\d/, { timeout: 10_000 });

    const box = await canvas.boundingBox();
    if (!box) throw new Error('Could not get canvas bounding box');

    const startX = box.x + box.width / 2;
    const startY = box.y + box.height * 0.85; // near the bottom where the player bumper is
    const dragDistance = 80; // pixels to the left

    const before = await getPlayerBumperX(page);
    await page.screenshot({ path: 'test-results/J-4-drag-left-before.png' });

    // Perform a touch drag to the left
    await page.touchscreen.tap(startX, startY);
    // Simulate touchstart → touchmove to the left
    await page.evaluate(
      ({ sx, sy, dist }: { sx: number; sy: number; dist: number }) => {
        const el = document.querySelector('canvas') as HTMLCanvasElement | null;
        const target = el ?? (window as any);
        const makeTouch = (x: number, y: number) =>
          new Touch({ identifier: 1, target: document.querySelector('canvas') as Element, clientX: x, clientY: y });
        const touchStart = new TouchEvent('touchstart', {
          bubbles: true, cancelable: true,
          touches: [makeTouch(sx, sy)],
          changedTouches: [makeTouch(sx, sy)],
        });
        const touchMove = new TouchEvent('touchmove', {
          bubbles: true, cancelable: true,
          touches: [makeTouch(sx - dist, sy)],
          changedTouches: [makeTouch(sx - dist, sy)],
        });
        const touchEnd = new TouchEvent('touchend', {
          bubbles: true, cancelable: true,
          touches: [],
          changedTouches: [makeTouch(sx - dist, sy)],
        });
        (target as EventTarget).dispatchEvent(touchStart);
        (target as EventTarget).dispatchEvent(touchMove);
        (target as EventTarget).dispatchEvent(touchEnd);
      },
      { sx: startX, sy: startY, dist: dragDistance },
    );

    const after = await waitForBumperXChange(page, before, 'left');
    await page.screenshot({ path: 'test-results/J-4-drag-left-after.png' });

    expect(
      after,
      `Touch drag left: bumper x should decrease; was ${before}, now ${after}`,
    ).toBeLessThan(before);

    await context.close();
  },
);

// ─────────────────────────────────────────────────────────────────────────────
// J-4#2 — Dragging a finger to the RIGHT moves the player's bumper to the right
// ─────────────────────────────────────────────────────────────────────────────
test(
  'On a touch-capable viewport, dragging a finger to the right moves the player\'s bumper to the right [J-4#2]',
  async ({ browser }) => {
    // Create a touch-enabled context (simulates Android)
    const context = await browser.newContext({
      hasTouch: true,
      viewport: { width: 400, height: 700 },
    });
    const page = await context.newPage();
    await page.goto('/');

    const canvas = page.locator('canvas').first();
    await expect(canvas).toBeVisible({ timeout: 10_000 });
    await expect(canvas).toHaveAttribute('data-player-bumper-x', /\d/, { timeout: 10_000 });

    const box = await canvas.boundingBox();
    if (!box) throw new Error('Could not get canvas bounding box');

    // Start a little to the left of centre so there is room to drag right
    const startX = box.x + box.width * 0.3;
    const startY = box.y + box.height * 0.85; // near the bottom where the player bumper is
    const dragDistance = 80; // pixels to the right

    const before = await getPlayerBumperX(page);
    await page.screenshot({ path: 'test-results/J-4-drag-right-before.png' });

    // Perform a touch drag to the right
    await page.evaluate(
      ({ sx, sy, dist }: { sx: number; sy: number; dist: number }) => {
        const el = document.querySelector('canvas') as HTMLCanvasElement | null;
        const target = el ?? (window as any);
        const makeTouch = (x: number, y: number) =>
          new Touch({ identifier: 2, target: document.querySelector('canvas') as Element, clientX: x, clientY: y });
        const touchStart = new TouchEvent('touchstart', {
          bubbles: true, cancelable: true,
          touches: [makeTouch(sx, sy)],
          changedTouches: [makeTouch(sx, sy)],
        });
        const touchMove = new TouchEvent('touchmove', {
          bubbles: true, cancelable: true,
          touches: [makeTouch(sx + dist, sy)],
          changedTouches: [makeTouch(sx + dist, sy)],
        });
        const touchEnd = new TouchEvent('touchend', {
          bubbles: true, cancelable: true,
          touches: [],
          changedTouches: [makeTouch(sx + dist, sy)],
        });
        (target as EventTarget).dispatchEvent(touchStart);
        (target as EventTarget).dispatchEvent(touchMove);
        (target as EventTarget).dispatchEvent(touchEnd);
      },
      { sx: startX, sy: startY, dist: dragDistance },
    );

    const after = await waitForBumperXChange(page, before, 'right');
    await page.screenshot({ path: 'test-results/J-4-drag-right-after.png' });

    expect(
      after,
      `Touch drag right: bumper x should increase; was ${before}, now ${after}`,
    ).toBeGreaterThan(before);

    await context.close();
  },
);
