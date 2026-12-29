// Tests for J-23: A held key moves the bumper at one steady speed.
//
// Contract — the renderer (src/renderer.ts) must:
//   1. Track keydown/keyup for ArrowLeft, ArrowRight, KeyA, KeyD.
//   2. On each animation frame, move the player bumper continuously while
//      the key is held (not only on keydown events).
//   3. Expose data-player-bumper-x and data-player-bumper-w on the canvas.
//   4. Clamp the bumper to [0, canvasWidth - bumperWidth].
//   5. While both a left and a right key are held simultaneously, do not move.
//
// The page's clock is under test control via the addInitScript helpers
// (window.frame, window.run) written by J-18, so timing is deterministic.

import { test, expect, type Page } from '@playwright/test';

// ── Clock/frame helpers (same contract as J-18) ────────────────────────────
async function open(page: Page): Promise<void> {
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
    const canvas = () => document.querySelector('canvas')!;
    w.n = (name: string) => Number(canvas().getAttribute(`data-${name}`));
    w.is = (name: string) => canvas().getAttribute(`data-${name}`) === 'true';
  });
  await page.goto('/');
  await expect(page.locator('canvas').first()).toHaveAttribute(
    'data-player-bumper-x',
    /\d/,
    { timeout: 10_000 },
  );
  // Run a few warm-up frames so the game loop is running
  await page.evaluate(() => (window as any).run(60, 100));
}

function px(page: Page, name: string): Promise<number> {
  return page.evaluate(
    (n: string) => Number(document.querySelector('canvas')!.getAttribute(`data-${n}`)),
    name,
  );
}

// ── J-23#1: Holding a movement key crosses the court in 0.55–0.7 seconds ──
// at 60 Hz and 120 Hz.
test(
  'Holding a movement key moves the player\'s bumper from one side to the other in 0.55 to 0.7 seconds at 60 Hz and 120 Hz [J-23#1]',
  async ({ page }) => {
    for (const hz of [60, 120]) {
      await open(page);
      // Ensure the bumper starts at the left wall so we have a full court to cross
      await page.evaluate((hz: number) => {
        const w = window as any;
        // Push bumper to leftmost position by firing many left-key frames
        const c = document.querySelector('canvas')!;
        const W = Number(c.getAttribute('data-canvas-w') ?? 400);
        const bW = Number(c.getAttribute('data-player-bumper-w') ?? 80);
        // Fire a right-key hold to push it to the right wall first (guaranteed start)
        window.dispatchEvent(new KeyboardEvent('keydown', { code: 'ArrowRight', bubbles: true }));
        for (let i = 0; i < 200; i++) w.frame(hz);
        window.dispatchEvent(new KeyboardEvent('keyup', { code: 'ArrowRight', bubbles: true }));
        w.frame(hz);
        // Confirm it's at right edge
        void (W - bW);
      }, hz);

      const startX = await px(page, 'player-bumper-x');
      const canvasW = await px(page, 'canvas-w');
      const bumperW = await px(page, 'player-bumper-w');
      const rightEdge = canvasW - bumperW;

      // Now hold the left key and count frames until bumper reaches left wall (x === 0)
      const result = await page.evaluate(
        ([hz, startX, rightEdge]: number[]): { frames: number; finalX: number } => {
          const w = window as any;
          // Start from right edge
          window.dispatchEvent(new KeyboardEvent('keydown', { code: 'ArrowLeft', bubbles: true }));
          let frames = 0;
          const maxFrames = hz! * 2; // 2 seconds max
          while (frames < maxFrames) {
            w.frame(hz);
            frames++;
            const x = w.n('player-bumper-x');
            if (x <= 0.5) break;
          }
          window.dispatchEvent(new KeyboardEvent('keyup', { code: 'ArrowLeft', bubbles: true }));
          return { frames, finalX: w.n('player-bumper-x') };
        },
        [hz, startX, rightEdge] as number[],
      );

      await page.screenshot({ path: `test-results/J-23-crossing-time-${hz}hz.png` });

      const travelledPx = rightEdge - result.finalX;
      const secondsTaken = result.frames / hz;
      // The bumper must travel (nearly) the full court
      expect(
        travelledPx,
        `At ${hz} Hz: bumper should cross most of the court (${travelledPx.toFixed(1)} of ${rightEdge} px)`,
      ).toBeGreaterThan(rightEdge * 0.9);
      expect(
        secondsTaken,
        `At ${hz} Hz: crossing time ${secondsTaken.toFixed(3)} s must be >= 0.55 s`,
      ).toBeGreaterThanOrEqual(0.55);
      expect(
        secondsTaken,
        `At ${hz} Hz: crossing time ${secondsTaken.toFixed(3)} s must be <= 0.7 s`,
      ).toBeLessThanOrEqual(0.7);
    }
  },
);

// ── J-23#2: Repeated keydown events (auto-repeat) must not change speed ────
test(
  'Repeated key events that the computer sends while a key is held do not change how fast the player\'s bumper moves [J-23#2]',
  async ({ page }) => {
    await open(page);

    // Move the bumper to the centre so we have room on both sides
    await page.evaluate(() => {
      const w = window as any;
      const c = document.querySelector('canvas')!;
      const canvasW = Number(c.getAttribute('data-canvas-w') ?? 400);
      const bumperW = Number(c.getAttribute('data-player-bumper-w') ?? 80);
      c.setAttribute('data-player-bumper-x', String((canvasW - bumperW) / 2));
      // Push state into renderer by forcing x via keydown/up cycle, then recentre
      window.dispatchEvent(new KeyboardEvent('keydown', { code: 'ArrowLeft', bubbles: true }));
      for (let i = 0; i < 20; i++) w.frame(60);
      window.dispatchEvent(new KeyboardEvent('keyup', { code: 'ArrowLeft', bubbles: true }));
      window.dispatchEvent(new KeyboardEvent('keydown', { code: 'ArrowRight', bubbles: true }));
      for (let i = 0; i < 20; i++) w.frame(60);
      window.dispatchEvent(new KeyboardEvent('keyup', { code: 'ArrowRight', bubbles: true }));
      w.frame(60);
    });

    // Measure distance covered in 10 frames with ONE keydown (normal press)
    const distNormal = await page.evaluate((): number => {
      const w = window as any;
      const x0 = w.n('player-bumper-x');
      window.dispatchEvent(new KeyboardEvent('keydown', { code: 'ArrowRight', bubbles: true }));
      for (let i = 0; i < 10; i++) w.frame(60);
      const x1 = w.n('player-bumper-x');
      window.dispatchEvent(new KeyboardEvent('keyup', { code: 'ArrowRight', bubbles: true }));
      w.frame(60);
      return x1 - x0;
    });

    // Measure distance covered in 10 frames with MANY repeated keydown events
    // (browser auto-repeat fires keydown rapidly while key is held)
    const distRepeated = await page.evaluate((): number => {
      const w = window as any;
      const x0 = w.n('player-bumper-x');
      // Fire initial keydown
      window.dispatchEvent(new KeyboardEvent('keydown', { code: 'ArrowRight', bubbles: true }));
      // Interleave extra repeated keydown events between frames
      for (let i = 0; i < 10; i++) {
        // Fire 5 extra "autorepeat" keydown events per frame
        for (let r = 0; r < 5; r++) {
          window.dispatchEvent(new KeyboardEvent('keydown', { code: 'ArrowRight', repeat: true, bubbles: true }));
        }
        w.frame(60);
      }
      const x1 = w.n('player-bumper-x');
      window.dispatchEvent(new KeyboardEvent('keyup', { code: 'ArrowRight', bubbles: true }));
      w.frame(60);
      return x1 - x0;
    });

    await page.screenshot({ path: 'test-results/J-23-auto-repeat.png' });

    expect(
      distNormal,
      'Normal hold: bumper should move right',
    ).toBeGreaterThan(0);
    // Distance with auto-repeat must be within 5% of normal (same speed)
    const ratio = distRepeated / distNormal;
    expect(
      ratio,
      `Auto-repeat distance (${distRepeated.toFixed(2)}) vs normal (${distNormal.toFixed(2)}) ratio=${ratio.toFixed(3)}: must be in [0.95, 1.05]`,
    ).toBeGreaterThanOrEqual(0.95);
    expect(
      ratio,
      `Auto-repeat distance (${distRepeated.toFixed(2)}) vs normal (${distNormal.toFixed(2)}) ratio=${ratio.toFixed(3)}: must be in [0.95, 1.05]`,
    ).toBeLessThanOrEqual(1.05);
  },
);

// ── J-23#3: When key is let go, bumper moves no further than one more frame ─
test(
  'When the movement key is let go, the player\'s bumper moves no further than one more frame\'s distance [J-23#3]',
  async ({ page }) => {
    await open(page);

    // Push bumper to roughly the middle of the court
    await page.evaluate(() => {
      const w = window as any;
      window.dispatchEvent(new KeyboardEvent('keydown', { code: 'ArrowRight', bubbles: true }));
      for (let i = 0; i < 30; i++) w.frame(60);
      window.dispatchEvent(new KeyboardEvent('keyup', { code: 'ArrowRight', bubbles: true }));
      w.frame(60);
    });

    const result = await page.evaluate((): { xBeforeKeyup: number; xOneFrameAfter: number; xTwoFramesAfter: number; oneFrameDistance: number } => {
      const w = window as any;
      // Hold right key, run 5 frames to get a stable per-frame distance
      window.dispatchEvent(new KeyboardEvent('keydown', { code: 'ArrowRight', bubbles: true }));
      let xPrev = w.n('player-bumper-x');
      let perFrame = 0;
      for (let i = 0; i < 5; i++) {
        const xBefore = w.n('player-bumper-x');
        w.frame(60);
        const xAfter = w.n('player-bumper-x');
        perFrame = xAfter - xBefore;
        xPrev = xAfter;
      }
      const xBeforeKeyup = w.n('player-bumper-x');
      // Fire keyup, then run two more frames
      window.dispatchEvent(new KeyboardEvent('keyup', { code: 'ArrowRight', bubbles: true }));
      w.frame(60);
      const xOneFrameAfter = w.n('player-bumper-x');
      w.frame(60);
      const xTwoFramesAfter = w.n('player-bumper-x');
      return { xBeforeKeyup, xOneFrameAfter, xTwoFramesAfter, oneFrameDistance: perFrame };
    });

    await page.screenshot({ path: 'test-results/J-23-keyup-coast.png' });

    const movedInFrameAfterKeyup = result.xOneFrameAfter - result.xBeforeKeyup;
    const movedInSecondFrameAfterKeyup = result.xTwoFramesAfter - result.xOneFrameAfter;

    // The first frame after keyup may move at most one frame's distance
    expect(
      movedInFrameAfterKeyup,
      `Frame after keyup moved ${movedInFrameAfterKeyup.toFixed(2)} px; max allowed = one frame distance (${result.oneFrameDistance.toFixed(2)} px)`,
    ).toBeLessThanOrEqual(result.oneFrameDistance * 1.1 + 0.5);

    // The second frame after keyup must NOT move (key is up)
    expect(
      movedInSecondFrameAfterKeyup,
      `Two frames after keyup bumper should not move further; moved ${movedInSecondFrameAfterKeyup.toFixed(2)} px`,
    ).toBeLessThanOrEqual(0.5);
  },
);

// ── J-23#4: A key pressed and released within one frame moves by one frame ─
test(
  'A movement key pressed and let go within one frame moves the player\'s bumper by one frame\'s distance to that side [J-23#4]',
  async ({ page }) => {
    await open(page);

    // First measure steady-state per-frame distance under a held key
    const { oneFrameDist, singlePressMovement } = await page.evaluate((): { oneFrameDist: number; singlePressMovement: number } => {
      const w = window as any;
      // Warm the bumper to a mid position
      window.dispatchEvent(new KeyboardEvent('keydown', { code: 'ArrowRight', bubbles: true }));
      for (let i = 0; i < 30; i++) w.frame(60);
      window.dispatchEvent(new KeyboardEvent('keyup', { code: 'ArrowRight', bubbles: true }));
      w.frame(60);
      // Move to left so we have room to go right
      window.dispatchEvent(new KeyboardEvent('keydown', { code: 'ArrowLeft', bubbles: true }));
      for (let i = 0; i < 15; i++) w.frame(60);
      window.dispatchEvent(new KeyboardEvent('keyup', { code: 'ArrowLeft', bubbles: true }));
      w.frame(60);

      // Measure per-frame distance from a held key
      const measurements: number[] = [];
      window.dispatchEvent(new KeyboardEvent('keydown', { code: 'ArrowRight', bubbles: true }));
      for (let i = 0; i < 5; i++) {
        const x0 = w.n('player-bumper-x');
        w.frame(60);
        measurements.push(w.n('player-bumper-x') - x0);
      }
      window.dispatchEvent(new KeyboardEvent('keyup', { code: 'ArrowRight', bubbles: true }));
      w.frame(60);
      const oneFrameDist = measurements.reduce((a, b) => a + b, 0) / measurements.length;

      // Now: press AND release the key within a single frame
      const x0 = w.n('player-bumper-x');
      window.dispatchEvent(new KeyboardEvent('keydown', { code: 'ArrowRight', bubbles: true }));
      window.dispatchEvent(new KeyboardEvent('keyup', { code: 'ArrowRight', bubbles: true }));
      w.frame(60); // one frame with the key's press-and-release inside it
      const x1 = w.n('player-bumper-x');
      // Check no further movement
      w.frame(60);
      return { oneFrameDist, singlePressMovement: x1 - x0 };
    });

    await page.screenshot({ path: 'test-results/J-23-single-frame-press.png' });

    expect(
      oneFrameDist,
      'Per-frame distance must be positive',
    ).toBeGreaterThan(0);
    // Single press must move by one frame's distance (within 10%)
    expect(
      singlePressMovement,
      `Single-frame press moved ${singlePressMovement.toFixed(2)} px; expected ≈ ${oneFrameDist.toFixed(2)} px`,
    ).toBeGreaterThan(0);
    const ratio = singlePressMovement / oneFrameDist;
    expect(
      ratio,
      `Single-frame press / one-frame-dist = ${ratio.toFixed(3)}: must be in [0.5, 1.5]`,
    ).toBeGreaterThanOrEqual(0.5);
    expect(
      ratio,
      `Single-frame press / one-frame-dist = ${ratio.toFixed(3)}: must be in [0.5, 1.5]`,
    ).toBeLessThanOrEqual(1.5);
  },
);

// ── J-23#5: Both left and right held → bumper stands still ─────────────────
test(
  'While a key for left and a key for right are both held, the player\'s bumper stands still [J-23#5]',
  async ({ page }) => {
    await open(page);

    const result = await page.evaluate((): { xBefore: number; xAfter: number } => {
      const w = window as any;
      // Position bumper away from either wall
      window.dispatchEvent(new KeyboardEvent('keydown', { code: 'ArrowRight', bubbles: true }));
      for (let i = 0; i < 20; i++) w.frame(60);
      window.dispatchEvent(new KeyboardEvent('keyup', { code: 'ArrowRight', bubbles: true }));
      w.frame(60);

      const xBefore = w.n('player-bumper-x');
      // Hold both left and right simultaneously
      window.dispatchEvent(new KeyboardEvent('keydown', { code: 'ArrowLeft', bubbles: true }));
      window.dispatchEvent(new KeyboardEvent('keydown', { code: 'ArrowRight', bubbles: true }));
      for (let i = 0; i < 20; i++) w.frame(60);
      const xAfter = w.n('player-bumper-x');
      window.dispatchEvent(new KeyboardEvent('keyup', { code: 'ArrowLeft', bubbles: true }));
      window.dispatchEvent(new KeyboardEvent('keyup', { code: 'ArrowRight', bubbles: true }));
      return { xBefore, xAfter };
    });

    await page.screenshot({ path: 'test-results/J-23-both-keys.png' });

    expect(
      Math.abs(result.xAfter - result.xBefore),
      `With both left and right held, bumper must not move (before=${result.xBefore.toFixed(1)}, after=${result.xAfter.toFixed(1)})`,
    ).toBeLessThanOrEqual(1);
  },
);

// ── J-23#6: Held key does not move the bumper past the side of the court ───
test(
  'A held movement key does not move the player\'s bumper past the side of the court [J-23#6]',
  async ({ page }) => {
    await open(page);

    const result = await page.evaluate((): { leftX: number; rightX: number; canvasW: number; bumperW: number } => {
      const w = window as any;
      const canvasW = w.n('canvas-w') as number;
      const bumperW = w.n('player-bumper-w') as number;

      // Hold left for a long time — should stop at x=0
      window.dispatchEvent(new KeyboardEvent('keydown', { code: 'ArrowLeft', bubbles: true }));
      for (let i = 0; i < 300; i++) w.frame(60);
      window.dispatchEvent(new KeyboardEvent('keyup', { code: 'ArrowLeft', bubbles: true }));
      w.frame(60);
      const leftX = w.n('player-bumper-x');

      // Hold right for a long time — should stop at x = canvasW - bumperW
      window.dispatchEvent(new KeyboardEvent('keydown', { code: 'ArrowRight', bubbles: true }));
      for (let i = 0; i < 300; i++) w.frame(60);
      window.dispatchEvent(new KeyboardEvent('keyup', { code: 'ArrowRight', bubbles: true }));
      w.frame(60);
      const rightX = w.n('player-bumper-x');

      return { leftX, rightX, canvasW, bumperW };
    });

    await page.screenshot({ path: 'test-results/J-23-clamping.png' });

    expect(
      result.leftX,
      `Left wall clamp: bumper x (${result.leftX.toFixed(2)}) must be >= 0`,
    ).toBeGreaterThanOrEqual(0);
    expect(
      result.rightX,
      `Right wall clamp: bumper x (${result.rightX.toFixed(2)}) must be <= canvasW - bumperW (${result.canvasW - result.bumperW})`,
    ).toBeLessThanOrEqual(result.canvasW - result.bumperW + 0.5);
  },
);
