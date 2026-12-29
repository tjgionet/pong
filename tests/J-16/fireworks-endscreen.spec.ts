// tests/J-16/fireworks-endscreen.spec.ts
//
// Contract: All implementation under src/
//
// The renderer (src/renderer.ts) already exposes:
//   data-win             — 'true' when game ended as a win
//   data-fireworks       — 'true' when fireworks animation is active
//   data-game-over       — 'true' | 'false'
//   data-score           — current score
//
// DOM elements created by the renderer:
//   [data-screen="end"]              — the end screen overlay div
//   [data-score-display="true"]      — the score value element inside the end screen
//   button containing "Play Again"   — the Play Again button inside the end screen
//
// window.__test_setElapsedMs(ms)  — overrides elapsed time (from J-10)
// window.__test_drainBall()       — drain primary ball (from J-9)
//
// Fireworks are drawn on the game canvas (a <canvas> element).
// The end screen overlay is a DOM div with z-index:10 (from renderer).
// J-16 requires that fireworks are drawn in FRONT of the end screen background
// but the score and Play Again button sit ABOVE the fireworks.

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

async function readAttr(page: Page, attr: string): Promise<string> {
  return page.evaluate((a: string) => {
    const c = document.querySelector('canvas') as HTMLCanvasElement | null;
    return c?.getAttribute(a) ?? '';
  }, attr);
}

async function triggerWin(page: Page): Promise<void> {
  await setElapsedMs(page, 120_000);
  await expect(page.locator('canvas').first()).toHaveAttribute(
    'data-game-over', 'true', { timeout: 10_000 }
  );
  await expect(page.locator('canvas').first()).toHaveAttribute(
    'data-win', 'true', { timeout: 5_000 }
  );
}

// ─── J-16#1: fireworks are visible in front of end screen (not covered) ───────

test(
  'when the player wins, the fireworks can be seen in front of the end screen: no part of the end screen except the score and the Play Again button covers them [J-16#1]',
  async ({ page }) => {
    await page.goto('/');
    await waitForCanvas(page);
    await triggerWin(page);

    // Wait for fireworks to be active
    await expect(page.locator('canvas').first()).toHaveAttribute(
      'data-fireworks', 'true', { timeout: 5_000 }
    );

    await page.screenshot({ path: 'test-results/J-16-fireworks-front.png' });

    // The end screen overlay must NOT fully cover the canvas.
    // The end screen div must not cover the whole canvas area that the fireworks
    // are drawn on. We check this by verifying the end screen's z-index is defined
    // and that the fireworks canvas (or its container) is not completely obscured.
    //
    // Specifically: the end screen background must not cover the fireworks.
    // The fireworks are drawn directly on the canvas element. The end screen is
    // a DOM overlay div. We verify:
    //   1. The end screen div has a z-index that does NOT place it on top of the
    //      canvas in a way that fully blocks it — OR the canvas element has a
    //      z-index >= the end screen's background z-index.
    //   2. The end screen's background (rgba overlay) must NOT be a full opaque
    //      cover placed above the fireworks layer.
    //
    // The fireworks are drawn on the canvas. The end screen overlay div sits in
    // the DOM. We verify the canvas is not fully occluded by checking that the
    // end screen div either:
    //   a) has a lower z-index than the canvas, OR
    //   b) has opacity/background that doesn't fully hide the canvas pixels, OR
    //   c) the fireworks canvas element's z-order is above the end screen div.
    //
    // We measure this by checking that the canvas element's effective z-index
    // (or stacking context) is NOT lower than the end screen div's z-index.
    // The contract: fireworks canvas z-index >= end screen div z-index,
    // OR the end screen div does not cover the canvas (i.e., the fireworks are
    // rendered as part of the same stacking context as or above the end screen).

    const stackingOrder = await page.evaluate(() => {
      const canvas = document.querySelector('canvas') as HTMLElement | null;
      const endScreen = document.querySelector('[data-screen="end"]') as HTMLElement | null;
      if (!canvas || !endScreen) return { error: 'elements not found' };

      const canvasStyle = window.getComputedStyle(canvas);
      const endScreenStyle = window.getComputedStyle(endScreen);

      // Get the z-index values
      const canvasZIndex = canvasStyle.zIndex === 'auto' ? 0 : Number(canvasStyle.zIndex);
      const endScreenZIndex = endScreenStyle.zIndex === 'auto' ? 0 : Number(endScreenStyle.zIndex);

      // Check if end screen background covers entire canvas
      const canvasRect = canvas.getBoundingClientRect();
      const endScreenRect = endScreen.getBoundingClientRect();

      // The end screen must not fully occlude the canvas
      // (i.e., either canvas has higher z-index, or the fireworks are drawn
      // as part of the canvas which must not be hidden)
      const canvasVisible = canvasStyle.visibility !== 'hidden' &&
        canvasStyle.display !== 'none' &&
        canvasStyle.opacity !== '0';

      return {
        canvasZIndex,
        endScreenZIndex,
        canvasVisible,
        canvasRect: { x: canvasRect.x, y: canvasRect.y, w: canvasRect.width, h: canvasRect.height },
        endScreenRect: { x: endScreenRect.x, y: endScreenRect.y, w: endScreenRect.width, h: endScreenRect.height },
        endScreenDisplay: endScreenStyle.display,
        endScreenPosition: endScreenStyle.position,
      };
    });

    // The canvas (where fireworks are drawn) must be visible
    expect(
      (stackingOrder as Record<string, unknown>)['canvasVisible'],
      'The fireworks canvas must be visible (not hidden, display:none, or opacity:0) when fireworks are active'
    ).toBe(true);

    // The canvas must not be below the end screen in z-order such that it's fully occluded.
    // The fireworks layer (canvas) must have a z-index >= end screen z-index,
    // OR the end screen must not fully cover the canvas area.
    // We check: canvas z-index >= end screen z-index (the fireworks canvas is on top)
    // OR end screen is positioned such that it does not cover the canvas.
    const canvasZ = (stackingOrder as Record<string, unknown>)['canvasZIndex'] as number;
    const endScreenZ = (stackingOrder as Record<string, unknown>)['endScreenZIndex'] as number;

    // The fireworks (on the canvas) must be drawn in front of the end screen background.
    // This means the canvas z-index must be >= end screen z-index,
    // OR the fireworks are drawn within the end screen's canvas layer.
    // Per the design in renderer.ts: fireworks are drawn on the canvas after drawEndScreen,
    // so they're in front of the canvas end-screen drawing.
    // But the DOM overlay (endScreenDiv) may be on top of the canvas.
    // J-16 requires the fireworks be visible IN FRONT of the end screen.
    // So either:
    //   - The fireworks are drawn on the same canvas layer, after the end screen canvas drawing (canvas-only approach), OR
    //   - The canvas z-index >= end screen div z-index
    //
    // We check that if the end screen is a full-viewport overlay (position:fixed, covers canvas),
    // then the canvas must have a z-index > the end screen's z-index.

    const endScreenDisplay = (stackingOrder as Record<string, unknown>)['endScreenDisplay'] as string;
    const endScreenPosition = (stackingOrder as Record<string, unknown>)['endScreenPosition'] as string;

    // If the end screen is a full-screen fixed overlay that is displayed, verify canvas is on top
    if (endScreenDisplay !== 'none' && endScreenPosition === 'fixed') {
      expect(
        canvasZ,
        `When fireworks are drawn on the canvas and the end screen is a fixed full-screen overlay (z-index:${endScreenZ}), ` +
        `the canvas must have a higher z-index (canvas z-index: ${canvasZ}, end screen z-index: ${endScreenZ}) ` +
        `so fireworks are visible in front of the end screen background`
      ).toBeGreaterThan(endScreenZ);
    }
  }
);

// ─── J-16#2: fireworks rendered at full brightness, no opacity/filter reduction ─

test(
  'when the player wins, the fireworks animation is rendered at full brightness with no opacity or filter reduction applied to it [J-16#2]',
  async ({ page }) => {
    await page.goto('/');
    await waitForCanvas(page);
    await triggerWin(page);

    // Wait for fireworks to be active
    await expect(page.locator('canvas').first()).toHaveAttribute(
      'data-fireworks', 'true', { timeout: 5_000 }
    );

    await page.screenshot({ path: 'test-results/J-16-fireworks-brightness.png' });

    // The fireworks are drawn on the canvas element.
    // We check that neither the canvas element nor any ancestor that wraps it
    // has an opacity < 1 or a brightness/filter that would dim it.
    const fireworksRenderStyle = await page.evaluate(() => {
      const canvas = document.querySelector('canvas') as HTMLElement | null;
      if (!canvas) return { error: 'canvas not found' };

      // Walk up the DOM tree checking for opacity or filter reductions
      let el: HTMLElement | null = canvas;
      const checks: Array<{ tag: string; opacity: string; filter: string }> = [];

      while (el && el !== document.body.parentElement) {
        const style = window.getComputedStyle(el);
        checks.push({
          tag: el.tagName + (el.id ? '#' + el.id : '') + (el.className ? '.' + String(el.className).split(' ').join('.') : ''),
          opacity: style.opacity,
          filter: style.filter,
        });
        el = el.parentElement;
      }

      // Also check the fireworks container if it exists separately from the canvas
      const fireworksEl = document.querySelector('[data-fireworks]') as HTMLElement | null;
      if (fireworksEl && fireworksEl !== canvas) {
        const style = window.getComputedStyle(fireworksEl);
        checks.push({
          tag: 'fireworks-element:' + fireworksEl.tagName,
          opacity: style.opacity,
          filter: style.filter,
        });
      }

      return { checks };
    });

    const checks = (fireworksRenderStyle as { checks: Array<{ tag: string; opacity: string; filter: string }> }).checks;

    for (const check of checks) {
      const opacity = parseFloat(check.opacity);
      expect(
        opacity,
        `Element ${check.tag} must not reduce opacity on fireworks (opacity must be 1, got ${check.opacity})`
      ).toBeCloseTo(1.0, 2);

      // A filter of 'none' or empty string means no brightness reduction
      const filterStr = check.filter.toLowerCase().trim();
      if (filterStr !== '' && filterStr !== 'none') {
        // If a filter exists, it must not reduce brightness
        // A brightness() filter < 1 would dim the fireworks
        const brightnessMatch = /brightness\(([^)]+)\)/.exec(filterStr);
        if (brightnessMatch) {
          const brightness = parseFloat(brightnessMatch[1]);
          expect(
            brightness,
            `Element ${check.tag} must not reduce brightness of fireworks (brightness must be >= 1, got ${brightness})`
          ).toBeGreaterThanOrEqual(1.0);
        }
      }
    }
  }
);

// ─── J-16#3: score and Play Again button are in front of fireworks element ────

test(
  'when the player wins and fireworks are shown, the score value and the Play Again button have a z-order that places them in front of (above) the fireworks element so they are not obscured by it [J-16#3]',
  async ({ page }) => {
    await page.goto('/');
    await waitForCanvas(page);
    await triggerWin(page);

    // Wait for fireworks to be active
    await expect(page.locator('canvas').first()).toHaveAttribute(
      'data-fireworks', 'true', { timeout: 5_000 }
    );

    await page.screenshot({ path: 'test-results/J-16-score-playbtn-above-fireworks.png' });

    const zOrderResult = await page.evaluate(() => {
      const canvas = document.querySelector('canvas') as HTMLElement | null;
      const scoreEl = document.querySelector('[data-score-display="true"]') as HTMLElement | null;
      const btnEl = Array.from(document.querySelectorAll('button')).find(
        (b) => /play again/i.test(b.textContent ?? '')
      ) as HTMLElement | undefined;

      if (!canvas || !scoreEl || !btnEl) {
        return {
          error: 'missing elements',
          hasCanvas: !!canvas,
          hasScore: !!scoreEl,
          hasBtn: !!btnEl,
        };
      }

      function getEffectiveZIndex(el: HTMLElement): number {
        let node: HTMLElement | null = el;
        while (node && node !== document.body) {
          const style = window.getComputedStyle(node);
          if (style.zIndex !== 'auto') {
            return Number(style.zIndex);
          }
          node = node.parentElement;
        }
        return 0;
      }

      const canvasZ = getEffectiveZIndex(canvas);
      const scoreZ = getEffectiveZIndex(scoreEl);
      const btnZ = getEffectiveZIndex(btnEl);

      return {
        canvasZ,
        scoreZ,
        btnZ,
        scoreTag: scoreEl.tagName,
        btnText: btnEl.textContent?.trim(),
      };
    });

    const result = zOrderResult as {
      canvasZ?: number;
      scoreZ?: number;
      btnZ?: number;
      error?: string;
      hasCanvas?: boolean;
      hasScore?: boolean;
      hasBtn?: boolean;
    };

    expect(
      result.error,
      `Required elements must be present: canvas=${result.hasCanvas}, score=${result.hasScore}, btn=${result.hasBtn}`
    ).toBeUndefined();

    // The score element and Play Again button must have a higher effective z-index
    // than the canvas (where fireworks are drawn).
    // The fireworks are drawn on the canvas (z-index = canvasZ).
    // Score and Play Again button must be above the canvas.
    expect(
      result.scoreZ,
      `Score element z-index (${result.scoreZ}) must be greater than fireworks canvas z-index (${result.canvasZ}) so score is in front of fireworks`
    ).toBeGreaterThan(result.canvasZ ?? 0);

    expect(
      result.btnZ,
      `Play Again button z-index (${result.btnZ}) must be greater than fireworks canvas z-index (${result.canvasZ}) so Play Again button is in front of fireworks`
    ).toBeGreaterThan(result.canvasZ ?? 0);
  }
);

// ─── J-16#4: score remains visible when fireworks are shown ──────────────────

test(
  'when the player wins and fireworks are shown, the score value remains visible on screen [J-16#4]',
  async ({ page }) => {
    await page.goto('/');
    await waitForCanvas(page);

    // Accumulate a score
    await setElapsedMs(page, 90_000);

    await triggerWin(page);

    // Wait for fireworks
    await expect(page.locator('canvas').first()).toHaveAttribute(
      'data-fireworks', 'true', { timeout: 5_000 }
    );

    await page.screenshot({ path: 'test-results/J-16-score-visible.png' });

    // The score display element must be visible
    const scoreEl = page.locator('[data-score-display="true"]');
    await expect(scoreEl).toBeVisible({ timeout: 5_000 });

    // It must have non-empty text content (the actual score value)
    const scoreText = await scoreEl.textContent();
    expect(
      scoreText?.trim().length,
      `Score display must contain text when fireworks are active, got: "${scoreText}"`
    ).toBeGreaterThan(0);

    // The score element must be within the viewport (not off-screen)
    const box = await scoreEl.boundingBox();
    expect(
      box,
      'Score element must have a bounding box (must be rendered on screen)'
    ).not.toBeNull();

    if (box) {
      const viewportSize = page.viewportSize();
      expect(
        box.width,
        `Score element must have positive width (got ${box.width})`
      ).toBeGreaterThan(0);
      expect(
        box.height,
        `Score element must have positive height (got ${box.height})`
      ).toBeGreaterThan(0);
      if (viewportSize) {
        expect(
          box.x + box.width,
          'Score element must be within the right edge of the viewport'
        ).toBeGreaterThan(0);
        expect(
          box.y + box.height,
          'Score element must be within the bottom edge of the viewport'
        ).toBeGreaterThan(0);
        expect(
          box.x,
          `Score element left edge must be within viewport (got ${box.x})`
        ).toBeLessThan(viewportSize.width);
        expect(
          box.y,
          `Score element top edge must be within viewport (got ${box.y})`
        ).toBeLessThan(viewportSize.height);
      }
    }
  }
);

// ─── J-16#5: Play Again visible and activatable when fireworks are shown ──────

test(
  'when the player wins and fireworks are shown, the Play Again button remains visible on screen and can be activated to start a new game [J-16#5]',
  async ({ page }) => {
    await page.goto('/');
    await waitForCanvas(page);
    await triggerWin(page);

    // Wait for fireworks
    await expect(page.locator('canvas').first()).toHaveAttribute(
      'data-fireworks', 'true', { timeout: 5_000 }
    );

    await page.screenshot({ path: 'test-results/J-16-playbtn-visible.png' });

    // The Play Again button must be visible
    const playAgainBtn = page.getByRole('button', { name: /play again/i }).first();
    await expect(playAgainBtn).toBeVisible({ timeout: 5_000 });

    // It must have a positive bounding box (actually rendered on screen)
    const box = await playAgainBtn.boundingBox();
    expect(
      box,
      'Play Again button must have a bounding box (must be rendered on screen) when fireworks are active'
    ).not.toBeNull();

    if (box) {
      expect(
        box.width,
        `Play Again button must have positive width (got ${box.width})`
      ).toBeGreaterThan(0);
      expect(
        box.height,
        `Play Again button must have positive height (got ${box.height})`
      ).toBeGreaterThan(0);
    }

    await page.screenshot({ path: 'test-results/J-16-playbtn-before-click.png' });

    // Clicking the button must start a new game (game-over becomes false)
    await playAgainBtn.click();

    await expect(page.locator('canvas').first()).toHaveAttribute(
      'data-game-over', 'false', { timeout: 7_000 }
    );

    await page.screenshot({ path: 'test-results/J-16-newgame-after-playbtn.png' });

    // The new game must be in a fresh state
    const lives = await page.evaluate(() => {
      const c = document.querySelector('canvas') as HTMLCanvasElement | null;
      return Number(c?.getAttribute('data-lives') ?? '0');
    });
    expect(
      lives,
      `After clicking Play Again from the win screen, lives must be 3 (got ${lives})`
    ).toBe(3);
  }
);
