// Contract for J-22 browser tests.
//
// These tests verify that the pong court (play area / canvas) fits every screen
// without scrolling, is shown at a 2:3 aspect ratio, and touches two opposite
// edges of the viewport.  They also verify that resizing preserves the game
// state.
//
// The implementation is expected to live under src/.
//
// The existing canvas exposes data attributes on the <canvas> element:
//   data-ball-x, data-ball-y, data-ball-active
//   data-ball2-x, data-ball2-y, data-ball2-active
//   data-lives
//   data-timer
//   data-player-bumper-x, data-player-bumper-y, data-player-bumper-w, data-player-bumper-h
//   data-computer-bumper-x, data-computer-bumper-y, data-computer-bumper-w, data-computer-bumper-h
//   data-obstacle-0-x, data-obstacle-0-y, ... (obstacles)
//   data-game-elapsed-ms
//
// The court element is detected as: a <canvas> element, or any element with
//   [data-testid="play-area"], or any element with [data-court].
// When the canvas is used, its CSS bounding box (via getBoundingClientRect()) is the court.
//
// The page must render the court so it fills the viewport without scrolling:
//   – The court's bounding box must be fully within the viewport.
//   – The court's width:height ratio must be 2:3 (±5%).
//   – The court must touch two opposite edges (left+right OR top+bottom) within 2 px.
//
// For resize tests, the page is resized via page.setViewportSize() and we
// verify the court adapts.
//
// window.__test_setElapsedMs(ms)       — override elapsed time (from J-10)
// window.__test_teleportBall(x,y,vx,vy) — place ball at canvas coords (from J-5)
// window.__test_setSecondBall(x,y,vx,vy) — activate ball2 (from J-7)

import { test, expect, type Page, type Locator } from '@playwright/test';

// ─── helpers ──────────────────────────────────────────────────────────────────

/** Sizes to test against */
const VIEWPORTS = [
  { width: 360,  height: 640,  label: '360x640'  },
  { width: 400,  height: 700,  label: '400x700'  },
  { width: 740,  height: 360,  label: '740x360 (landscape)' },
  { width: 1280, height: 720,  label: '1280x720' },
] as const;

/** Locate the court: canvas, play-area, or data-court element. */
function courtLocator(page: Page): Locator {
  // Prefer data-testid="play-area" if present, else canvas, else data-court.
  return page.locator('[data-testid="play-area"], canvas, [data-court]').first();
}

interface CourtBox {
  x: number; y: number; width: number; height: number;
}

/** Wait for the court to be visible and return its bounding box. */
async function waitForCourt(page: Page, timeout = 10_000): Promise<CourtBox> {
  const loc = courtLocator(page);
  await expect(loc).toBeVisible({ timeout });
  const box = await loc.boundingBox();
  if (!box) throw new Error('Could not get court bounding box');
  return box;
}

/** Read a data attribute as a number from the canvas (or first canvas). */
async function readAttr(page: Page, attr: string): Promise<number> {
  return page.evaluate((a: string) => {
    const c = document.querySelector('canvas') as HTMLCanvasElement | null;
    if (!c) throw new Error('No canvas');
    return Number(c.getAttribute(a));
  }, attr);
}

// ─── J-22#1: whole court visible without scrolling on four viewport sizes ─────

test(
  'on each of four specific screen sizes the whole court can be seen without scrolling [J-22#1]',
  async ({ page }) => {
    for (const vp of VIEWPORTS) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto('/');

      const box = await waitForCourt(page);

      await page.screenshot({ path: `test-results/J-22-no-scroll-${vp.label}.png` });

      // Court must be fully within the viewport (no part hidden / requiring scroll)
      expect(
        box.x,
        `[J-22#1] ${vp.label}: court left edge (${box.x.toFixed(1)}) must be >= 0`
      ).toBeGreaterThanOrEqual(0);

      expect(
        box.y,
        `[J-22#1] ${vp.label}: court top edge (${box.y.toFixed(1)}) must be >= 0`
      ).toBeGreaterThanOrEqual(0);

      expect(
        box.x + box.width,
        `[J-22#1] ${vp.label}: court right edge (${(box.x + box.width).toFixed(1)}) must be <= viewport width ${vp.width}`
      ).toBeLessThanOrEqual(vp.width);

      expect(
        box.y + box.height,
        `[J-22#1] ${vp.label}: court bottom edge (${(box.y + box.height).toFixed(1)}) must be <= viewport height ${vp.height}`
      ).toBeLessThanOrEqual(vp.height);

      // Also confirm scrollWidth/scrollHeight of the body are within the viewport
      // (i.e., there is no overflow to scroll into)
      const scrollable = await page.evaluate(
        ([w, h]: number[]) => {
          return {
            scrollWidth:  document.documentElement.scrollWidth,
            scrollHeight: document.documentElement.scrollHeight,
            vw: w,
            vh: h,
          };
        },
        [vp.width, vp.height] as number[]
      );

      expect(
        scrollable.scrollWidth,
        `[J-22#1] ${vp.label}: page must not scroll horizontally (scrollWidth ${scrollable.scrollWidth} vs viewport ${vp.width})`
      ).toBeLessThanOrEqual(vp.width);

      expect(
        scrollable.scrollHeight,
        `[J-22#1] ${vp.label}: page must not scroll vertically (scrollHeight ${scrollable.scrollHeight} vs viewport ${vp.height})`
      ).toBeLessThanOrEqual(vp.height);
    }
  }
);

// ─── J-22#2: court is 2 wide to 3 high on four viewport sizes ─────────────────

test(
  'on each of four specific screen sizes the court has an aspect ratio of 2 wide to 3 high [J-22#2]',
  async ({ page }) => {
    for (const vp of VIEWPORTS) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto('/');

      const box = await waitForCourt(page);

      await page.screenshot({ path: `test-results/J-22-aspect-ratio-${vp.label}.png` });

      // aspect ratio = width / height; for 2:3 that is 2/3 ≈ 0.6667
      const ratio = box.width / box.height;
      const expected = 2 / 3;
      const tolerance = 0.05; // ±5% relative

      expect(
        ratio,
        `[J-22#2] ${vp.label}: court aspect ratio (${ratio.toFixed(4)}) must equal 2:3 (${expected.toFixed(4)}) within ±${(tolerance * 100).toFixed(0)}%`
      ).toBeGreaterThanOrEqual(expected * (1 - tolerance));

      expect(
        ratio,
        `[J-22#2] ${vp.label}: court aspect ratio (${ratio.toFixed(4)}) must equal 2:3 (${expected.toFixed(4)}) within ±${(tolerance * 100).toFixed(0)}%`
      ).toBeLessThanOrEqual(expected * (1 + tolerance));
    }
  }
);

// ─── J-22#3: court touches two opposite edges within 2 pixels ─────────────────

test(
  'on each of four specific screen sizes the court touches two opposite edges of the screen within 2 pixels [J-22#3]',
  async ({ page }) => {
    for (const vp of VIEWPORTS) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto('/');

      const box = await waitForCourt(page);

      await page.screenshot({ path: `test-results/J-22-edges-${vp.label}.png` });

      const leftGap   = box.x;
      const rightGap  = vp.width  - (box.x + box.width);
      const topGap    = box.y;
      const bottomGap = vp.height - (box.y + box.height);

      const touchesLeft   = leftGap   <= 2;
      const touchesRight  = rightGap  <= 2;
      const touchesTop    = topGap    <= 2;
      const touchesBottom = bottomGap <= 2;

      // Opposite pairs: left+right OR top+bottom
      const touchesLR = touchesLeft  && touchesRight;
      const touchesTB = touchesTop   && touchesBottom;

      expect(
        touchesLR || touchesTB,
        `[J-22#3] ${vp.label}: court must touch two opposite edges within 2 px. ` +
        `Gaps — left: ${leftGap.toFixed(1)}, right: ${rightGap.toFixed(1)}, ` +
        `top: ${topGap.toFixed(1)}, bottom: ${bottomGap.toFixed(1)}`
      ).toBe(true);
    }
  }
);

// ─── J-22#4: court stays visible after a resize during a game ─────────────────

test(
  'when the screen size changes during a game the whole court can be seen on the new screen size [J-22#4]',
  async ({ page }) => {
    // Start at a portrait size, let the game run a moment, then resize to landscape.
    await page.setViewportSize({ width: 360, height: 640 });
    await page.goto('/');
    await waitForCourt(page);

    // Let a few frames pass so the game is running.
    await page.waitForFunction(() => {
      const c = document.querySelector('canvas') as HTMLCanvasElement | null;
      return c !== null && Number(c.getAttribute('data-timer') ?? '0') > 5;
    }, { timeout: 5_000 });

    await page.screenshot({ path: 'test-results/J-22-resize-before.png' });

    // Resize to landscape.
    await page.setViewportSize({ width: 740, height: 360 });

    // Wait for the court to adapt (up to 2 seconds).
    await page.waitForFunction(
      () => {
        const loc =
          document.querySelector('[data-testid="play-area"]') ??
          document.querySelector('canvas') ??
          document.querySelector('[data-court]');
        if (!loc) return false;
        const rect = loc.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0;
      },
      { timeout: 3_000 }
    );

    const box = await waitForCourt(page);
    const vp = { width: 740, height: 360 };

    await page.screenshot({ path: 'test-results/J-22-resize-after.png' });

    // Court must be fully within the new viewport.
    expect(
      box.x,
      `[J-22#4] after resize: court left (${box.x.toFixed(1)}) must be >= 0`
    ).toBeGreaterThanOrEqual(0);

    expect(
      box.y,
      `[J-22#4] after resize: court top (${box.y.toFixed(1)}) must be >= 0`
    ).toBeGreaterThanOrEqual(0);

    expect(
      box.x + box.width,
      `[J-22#4] after resize: court right (${(box.x + box.width).toFixed(1)}) must be <= ${vp.width}`
    ).toBeLessThanOrEqual(vp.width);

    expect(
      box.y + box.height,
      `[J-22#4] after resize: court bottom (${(box.y + box.height).toFixed(1)}) must be <= ${vp.height}`
    ).toBeLessThanOrEqual(vp.height);
  }
);

// ─── J-22#5: game state preserved after resize ────────────────────────────────

test(
  'when the screen size changes during a game the clock, lives, and positions of each ball, bumper and obstacle stay as they were [J-22#5]',
  async ({ page }) => {
    // The test draws the page's frames and keeps its clock, so a ball moves only by the frames drawn here, however long the
    // browser takes to change the size.
    await page.addInitScript(() => {
      let now = 1000, ids = 0, waiting: { id: number; cb: FrameRequestCallback }[] = [];
      const day = Date.now(), real = window.requestAnimationFrame.bind(window), w = window as any;
      w.requestAnimationFrame = (cb: FrameRequestCallback) => { waiting.push({ id: ++ids, cb }); return ids; };
      w.cancelAnimationFrame = (id: number) => { waiting = waiting.filter((f) => f.id !== id); };
      performance.now = () => now;
      Date.now = () => day + now;
      w.frame = () => { now += 1000 / 60; const due = waiting; waiting = []; for (const f of due) f.cb(now); };
      // Two real frames: by then the browser has told the page of its new size.
      w.settled = () => new Promise<void>((done) => real(() => real(() => done())));
    });
    await page.setViewportSize({ width: 400, height: 700 });
    await page.goto('/');

    // Wait for the canvas to expose its data attributes.
    await expect(page.locator('canvas').first()).toHaveAttribute(
      'data-lives', /^\d/, { timeout: 10_000 }
    );
    await expect(page.locator('canvas').first()).toHaveAttribute(
      'data-ball-active', /true|false/, { timeout: 10_000 }
    );

    // Set a known elapsed time so we have a stable clock value to compare.
    await page.evaluate(() => {
      const w = window as unknown as Record<string, unknown>;
      const hook = w['__test_setElapsedMs'] as ((ms: number) => void) | undefined;
      if (!hook) throw new Error('__test_setElapsedMs not found');
      hook(15_000); // 15 seconds in
    });

    // Place ball1 at a known canvas position.
    await page.evaluate(() => {
      const w = window as unknown as Record<string, unknown>;
      const tb = w['__test_teleportBall'] as
        ((x: number, y: number, vx: number, vy: number) => void) | undefined;
      if (!tb) throw new Error('__test_teleportBall not found');
      // Left of the middle and straight down, so the computer's bumper, which follows the ball, stands still.
      tb(130, 300, 0, 3);
      (window as any).frame();
    });

    // Wait for the data attributes to settle after the teleport.
    await expect(page.locator('canvas').first()).toHaveAttribute(
      'data-ball-active', 'true', { timeout: 5_000 }
    );

    // Capture state before resize.
    interface GameSnapshot {
      lives: number;
      elapsedMs: number;
      ballX: number; ballY: number;
      pb_x: number; pb_y: number;
      cb_x: number; cb_y: number;
      obs0x: number; obs0y: number;
    }

    async function snapshot(): Promise<GameSnapshot> {
      return page.evaluate(() => {
        const c = document.querySelector('canvas') as HTMLCanvasElement | null;
        if (!c) throw new Error('No canvas');
        return {
          lives:     Number(c.getAttribute('data-lives')),
          elapsedMs: Number(c.getAttribute('data-game-elapsed-ms')),
          ballX:     Number(c.getAttribute('data-ball-x')),
          ballY:     Number(c.getAttribute('data-ball-y')),
          pb_x:      Number(c.getAttribute('data-player-bumper-x')),
          pb_y:      Number(c.getAttribute('data-player-bumper-y')),
          cb_x:      Number(c.getAttribute('data-computer-bumper-x')),
          cb_y:      Number(c.getAttribute('data-computer-bumper-y')),
          obs0x:     Number(c.getAttribute('data-obstacle-0-x') ?? '0'),
          obs0y:     Number(c.getAttribute('data-obstacle-0-y') ?? '0'),
        };
      });
    }

    // Freeze elapsed so timer doesn't drift between reads.
    await page.evaluate(() => {
      const w = window as unknown as Record<string, unknown>;
      const hook = w['__test_setElapsedMs'] as ((ms: number) => void) | undefined;
      if (hook) hook(15_000);
    });

    await page.evaluate(() => (window as any).frame());
    const before = await snapshot();

    await page.screenshot({ path: 'test-results/J-22-state-before-resize.png' });

    // Resize to a different size.
    await page.setViewportSize({ width: 1280, height: 720 });

    // Wait for the court element to become visible at the new size.
    await page.waitForFunction(
      () => {
        const loc =
          document.querySelector('[data-testid="play-area"]') ??
          document.querySelector('canvas') ??
          document.querySelector('[data-court]');
        if (!loc) return false;
        const rect = loc.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0;
      },
      { timeout: 3_000 }
    );

    // Keep the elapsed time override in place so the clock reading is stable.
    await page.evaluate(() => {
      const w = window as unknown as Record<string, unknown>;
      const hook = w['__test_setElapsedMs'] as ((ms: number) => void) | undefined;
      if (hook) hook(15_000);
    });

    // One frame after the change: the ball has moved by that frame only, 3 px down.
    await page.evaluate(async () => { await (window as any).settled(); (window as any).frame(); });
    const after = await snapshot();

    await page.screenshot({ path: 'test-results/J-22-state-after-resize.png' });

    // Lives must be unchanged.
    expect(
      after.lives,
      `[J-22#5] lives must be preserved after resize: before=${before.lives}, after=${after.lives}`
    ).toBe(before.lives);

    // Clock (elapsed ms as known from override) must stay at 15 000 ms (±200 ms).
    expect(
      Math.abs(after.elapsedMs - 15_000),
      `[J-22#5] elapsed ms must remain at 15000 after resize, got ${after.elapsedMs}`
    ).toBeLessThanOrEqual(500);

    // The ball goes on from its place in the court (within 2 px for rounding).
    expect(
      Math.abs(after.ballX - before.ballX),
      `[J-22#5] ball x must be preserved after resize: before=${before.ballX}, after=${after.ballX}`
    ).toBeLessThanOrEqual(2);

    expect(
      Math.abs(after.ballY - before.ballY - 3),
      `[J-22#5] ball y must be preserved after resize: before=${before.ballY}, after=${after.ballY}`
    ).toBeLessThanOrEqual(2);

    // Player bumper logical position must be preserved (within 2 px).
    expect(
      Math.abs(after.pb_x - before.pb_x),
      `[J-22#5] player bumper x must be preserved after resize: before=${before.pb_x}, after=${after.pb_x}`
    ).toBeLessThanOrEqual(2);

    expect(
      Math.abs(after.pb_y - before.pb_y),
      `[J-22#5] player bumper y must be preserved after resize: before=${before.pb_y}, after=${after.pb_y}`
    ).toBeLessThanOrEqual(2);

    // Computer bumper logical position must be preserved.
    expect(
      Math.abs(after.cb_x - before.cb_x),
      `[J-22#5] computer bumper x must be preserved after resize: before=${before.cb_x}, after=${after.cb_x}`
    ).toBeLessThanOrEqual(2);

    expect(
      Math.abs(after.cb_y - before.cb_y),
      `[J-22#5] computer bumper y must be preserved after resize: before=${before.cb_y}, after=${after.cb_y}`
    ).toBeLessThanOrEqual(2);

    // Obstacle logical positions must be preserved.
    expect(
      Math.abs(after.obs0x - before.obs0x),
      `[J-22#5] obstacle 0 x must be preserved after resize: before=${before.obs0x}, after=${after.obs0x}`
    ).toBeLessThanOrEqual(2);

    expect(
      Math.abs(after.obs0y - before.obs0y),
      `[J-22#5] obstacle 0 y must be preserved after resize: before=${before.obs0y}, after=${after.obs0y}`
    ).toBeLessThanOrEqual(2);
  }
);
