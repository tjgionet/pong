// Contract for J-24 (the bumper moves as far on the screen as the finger).
//
// No new module or export is required. The page served at '/' (src/) keeps:
//   - one <canvas>, on which the player's bumper is drawn in white
//   - data-player-bumper-x / -y / -w / -h and data-canvas-w / -h on it, in court units
//   - data-timer, which advances on each frame of a running game
//   - dragging a finger on the canvas moves the player's bumper
//
// The bumper is measured from the pixels drawn on the canvas, mapped to screen pixels, and the
// finger is a real touch sent by the browser (not a TouchEvent made in the page).
// Note: when written, src/renderer.ts already scaled the drag (J-22), so these tests may pass
// before any change; they then guard that behaviour.

import { test, expect, type Page } from '@playwright/test';

test.use({ hasTouch: true });

interface Drawn {
  left: number; // screen x of the drawn bumper's left edge
  right: number; // screen x of its right edge
  courtLeft: number;
  courtRight: number;
}

async function open(page: Page, width: number, height: number): Promise<void> {
  await page.setViewportSize({ width, height });
  await page.goto('/');
  await expect(page.locator('canvas')).toHaveAttribute('data-player-bumper-x', /\d/, { timeout: 10_000 });
}

/** Where the white bumper is drawn, in screen pixels. */
async function drawnBumper(page: Page): Promise<Drawn> {
  return page.locator('canvas').evaluate((el) => {
    const canvas = el as HTMLCanvasElement;
    const courtY = Number(canvas.getAttribute('data-player-bumper-y')) +
      Number(canvas.getAttribute('data-player-bumper-h')) / 2;
    const row = Math.floor((courtY / Number(canvas.getAttribute('data-canvas-h'))) * canvas.height);
    const data = canvas.getContext('2d')!.getImageData(0, row, canvas.width, 1).data;
    let first = -1;
    let last = -1;
    for (let x = 0; x < canvas.width; x++) {
      // White only: the balls are yellow or orange and the obstacles blue.
      if (data[x * 4] > 127 && data[x * 4 + 1] > 127 && data[x * 4 + 2] > 127) {
        if (first < 0) first = x;
        last = x;
      }
    }
    if (first < 0) throw new Error('No bumper drawn on the player\'s row');
    const box = canvas.getBoundingClientRect();
    const scale = box.width / canvas.width;
    return {
      left: box.left + first * scale,
      right: box.left + (last + 1) * scale,
      courtLeft: box.left,
      courtRight: box.right,
    };
  });
}

/** Wait until the game has drawn a few more frames. */
async function nextFrames(page: Page): Promise<void> {
  const from = Number(await page.locator('canvas').getAttribute('data-timer'));
  await page.waitForFunction(
    (t) => Number(document.querySelector('canvas')!.getAttribute('data-timer')) >= t + 3,
    from,
    { timeout: 10_000 },
  );
}

/** Put a finger on the player's row at screen x `fromX`, slide it to `toX`, and lift it. */
async function drag(page: Page, fromX: number, toX: number): Promise<void> {
  const box = await page.locator('canvas').boundingBox();
  if (!box) throw new Error('No court on screen');
  const y = box.y + box.height * 0.9;
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: fromX, y }] });
  const steps = 6;
  for (let i = 1; i <= steps; i++) {
    const x = fromX + ((toX - fromX) * i) / steps;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y }] });
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
}

async function checkDragDistance(page: Page, width: number, height: number): Promise<void> {
  for (const side of [{ name: 'left', sign: -1 }, { name: 'right', sign: 1 }]) {
    const label = `${width}x${height}, drag 60 px to the ${side.name}`;
    await open(page, width, height);
    const before = await drawnBumper(page);
    await page.screenshot({ path: `test-results/J-24-${width}x${height}-${side.name}-before.png` });

    await drag(page, width / 2, width / 2 + side.sign * 60);

    const error = async () => Math.abs((await drawnBumper(page)).left - before.left - side.sign * 60);
    await expect.poll(error, { message: `${label}: distance off on screen`, timeout: 5_000 }).toBeLessThanOrEqual(2);
    await nextFrames(page);
    expect(await error(), `${label}: the bumper must stay where the finger left it`).toBeLessThanOrEqual(2);
    await page.screenshot({ path: `test-results/J-24-${width}x${height}-${side.name}-after.png` });
  }
}

test('on a 360x640 screen a 60 px drag moves the bumper 60 px on screen [J-24#1]', async ({ page }) => {
  await checkDragDistance(page, 360, 640);
});

test('on an 800x1200 screen a 60 px drag moves the bumper 60 px on screen [J-24#2]', async ({ page }) => {
  await checkDragDistance(page, 800, 1200);
});

test('dragging a finger does not move the bumper past the side of the court [J-24#3]', async ({ page }) => {
  for (const vp of [{ width: 360, height: 640 }, { width: 800, height: 1200 }]) {
    for (const side of ['left', 'right'] as const) {
      const label = `${vp.width}x${vp.height}, long drag to the ${side}`;
      await open(page, vp.width, vp.height);
      const start = await drawnBumper(page);
      const fullWidth = start.right - start.left;
      const from = side === 'left' ? vp.width - 10 : 10;
      const to = side === 'left' ? 10 : vp.width - 10;
      // Two long drags: the second starts with the bumper already at the side.
      for (let i = 0; i < 2; i++) {
        await drag(page, from, to);
        await expect.poll(async () => {
          const d = await drawnBumper(page);
          return Math.abs(side === 'left' ? d.left - d.courtLeft : d.courtRight - d.right);
        }, { message: `${label}: the bumper stops at the side`, timeout: 5_000 }).toBeLessThanOrEqual(2);
        await nextFrames(page);

        const end = await drawnBumper(page);
        expect(Math.abs(end.right - end.left - fullWidth), `${label}: the whole bumper stays in the court`)
          .toBeLessThanOrEqual(2);
        const court = await page.locator('canvas').evaluate((c) => ({
          x: Number(c.getAttribute('data-player-bumper-x')),
          w: Number(c.getAttribute('data-player-bumper-w')),
          courtW: Number(c.getAttribute('data-canvas-w')),
        }));
        expect(court.x, `${label}: not past the left side`).toBeGreaterThanOrEqual(0);
        expect(court.x + court.w, `${label}: not past the right side`).toBeLessThanOrEqual(court.courtW);
      }
      await page.screenshot({ path: `test-results/J-24-${vp.width}x${vp.height}-clamp-${side}.png` });
    }
  }
});
