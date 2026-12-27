// Contract for J-2 browser tests.
//
// Expected modules and exports (created by the J-2 implementation):
//
//   src/renderer.ts
//     - initRenderer(canvasId: string): void
//         Attaches a canvas (or equivalent play-area element) with the given id to
//         the DOM and draws the initial game state: player bumper near the bottom,
//         computer bumper near the top.
//
//   src/game.ts
//     - Any game-state types consumed by the renderer.
//
// The HTML served at '/' must call initRenderer (or equivalent) so that the play
// area and both bumpers are visible on page load, with no user interaction needed.
//
// Play-area element: a <canvas> OR any element with [data-testid="play-area"].
// Player bumper:    an element/region with [data-testid="player-bumper"],
//                   OR a drawn canvas region identified by aria/test id.
// Computer bumper:  an element/region with [data-testid="computer-bumper"].
//
// If the implementation uses a plain <canvas> without DOM child elements for the
// bumpers, it must expose the positions via data attributes on the canvas:
//   data-player-bumper-y   (number, CSS pixels from top of canvas)
//   data-computer-bumper-y (number, CSS pixels from top of canvas)
//   data-player-bumper-h   (number, height in CSS pixels)
//   data-computer-bumper-h (number, height in CSS pixels)
//   data-canvas-h          (number, canvas height in CSS pixels)
//
// In the DOM-element approach:
//   The play-area bounding box gives top/bottom.
//   The player-bumper  bounding box gives its vertical position.
//   The computer-bumper bounding box gives its vertical position.

import { test, expect } from '@playwright/test';

// ─────────────────────────────────────────────────────────────────────────────
// Helper: resolve bumper geometry from either the DOM-element approach or the
// canvas data-attribute approach.
// ─────────────────────────────────────────────────────────────────────────────
interface BumperGeometry {
  /** vertical centre of the player bumper in page coordinates */
  playerCY: number;
  /** vertical centre of the computer bumper in page coordinates */
  computerCY: number;
  /** top edge of the play area in page coordinates */
  playAreaTop: number;
  /** bottom edge of the play area in page coordinates */
  playAreaBottom: number;
}

async function resolveBumperGeometry(page: import('@playwright/test').Page): Promise<BumperGeometry> {
  // ── Try DOM-element approach first ──────────────────────────────────────
  const playerEl   = page.locator('[data-testid="player-bumper"]');
  const computerEl = page.locator('[data-testid="computer-bumper"]');
  const areaEl     = page.locator('[data-testid="play-area"]');

  const playerVisible   = await playerEl.isVisible().catch(() => false);
  const computerVisible = await computerEl.isVisible().catch(() => false);
  const areaVisible     = await areaEl.isVisible().catch(() => false);

  if (playerVisible && computerVisible && areaVisible) {
    const playerBox   = await playerEl.boundingBox();
    const computerBox = await computerEl.boundingBox();
    const areaBox     = await areaEl.boundingBox();

    if (playerBox && computerBox && areaBox) {
      return {
        playerCY:      playerBox.y   + playerBox.height   / 2,
        computerCY:    computerBox.y + computerBox.height / 2,
        playAreaTop:   areaBox.y,
        playAreaBottom: areaBox.y + areaBox.height,
      };
    }
  }

  // ── Fall back to canvas data-attribute approach ──────────────────────────
  const canvas = page.locator('canvas').first();
  await expect(canvas, 'canvas must be present').toBeVisible({ timeout: 10_000 });
  const canvasBox = await canvas.boundingBox();
  if (!canvasBox) throw new Error('Could not get bounding box for canvas');

  // Wait until the data attributes are populated
  await expect(canvas).toHaveAttribute('data-player-bumper-y',   /\d/, { timeout: 10_000 });
  await expect(canvas).toHaveAttribute('data-computer-bumper-y', /\d/, { timeout: 10_000 });

  const pY  = Number(await canvas.getAttribute('data-player-bumper-y'));
  const pH  = Number(await canvas.getAttribute('data-player-bumper-h') ?? '0');
  const cY  = Number(await canvas.getAttribute('data-computer-bumper-y'));
  const cH  = Number(await canvas.getAttribute('data-computer-bumper-h') ?? '0');
  const caH = Number(await canvas.getAttribute('data-canvas-h') ?? String(canvasBox.height));

  // Convert canvas-relative coords to page coords
  const scaleY = canvasBox.height / (caH || canvasBox.height);

  return {
    playerCY:      canvasBox.y + (pY + pH / 2) * scaleY,
    computerCY:    canvasBox.y + (cY + cH / 2) * scaleY,
    playAreaTop:   canvasBox.y,
    playAreaBottom: canvasBox.y + canvasBox.height,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// J-2#1 — play area visible; player bumper at bottom; computer bumper at top
// ─────────────────────────────────────────────────────────────────────────────
test(
  'play area visible with player bumper at bottom and computer bumper at top on page load [J-2#1]',
  async ({ page }) => {
    await page.goto('/');

    // ── 1. A canvas or equivalent play area must be visible ──────────────────
    // Accept either a <canvas> element or a [data-testid="play-area"] element.
    const canvasLocator   = page.locator('canvas').first();
    const playAreaLocator = page.locator('[data-testid="play-area"]').first();

    const canvasVisible   = await canvasLocator.isVisible().catch(() => false);
    const playAreaVisible = await playAreaLocator.isVisible().catch(() => false);

    expect(
      canvasVisible || playAreaVisible,
      'A <canvas> or [data-testid="play-area"] element must be visible on page load'
    ).toBe(true);

    // Screenshot: initial state (play area visible)
    await page.screenshot({ path: 'test-results/J-2-initial-state.png' });

    // ── 2. Resolve bumper geometry ───────────────────────────────────────────
    const geo = await resolveBumperGeometry(page);

    const playAreaHeight = geo.playAreaBottom - geo.playAreaTop;
    expect(
      playAreaHeight,
      'Play area must have a non-zero height'
    ).toBeGreaterThan(0);

    // ── 3. Player bumper must be in the BOTTOM half of the play area ─────────
    // "at the bottom" → its centre is below the vertical midpoint of the play area
    const midY = geo.playAreaTop + playAreaHeight / 2;

    expect(
      geo.playerCY,
      `Player bumper centre (${geo.playerCY.toFixed(1)}px) must be below the play-area midpoint (${midY.toFixed(1)}px)`
    ).toBeGreaterThan(midY);

    // ── 4. Computer bumper must be in the TOP half of the play area ──────────
    // "at the top" → its centre is above the vertical midpoint of the play area
    expect(
      geo.computerCY,
      `Computer bumper centre (${geo.computerCY.toFixed(1)}px) must be above the play-area midpoint (${midY.toFixed(1)}px)`
    ).toBeLessThan(midY);

    // ── 5. Player bumper must be below the computer bumper ───────────────────
    expect(
      geo.playerCY,
      `Player bumper centre (${geo.playerCY.toFixed(1)}px) must be below computer bumper centre (${geo.computerCY.toFixed(1)}px)`
    ).toBeGreaterThan(geo.computerCY);

    // Screenshot: annotated state
    await page.screenshot({ path: 'test-results/J-2-bumper-positions.png' });
  }
);
