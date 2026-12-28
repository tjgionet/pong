// J-13 in the game a person plays. tests/J-13/obstacleCollision.test.ts proves the function that decides what a hit does;
// it passed while the game never called it, and the ball went straight through every obstacle. These play the game.
//
// Uses what earlier jobs' tests already use: window.__test_setElapsedMs(ms), window.__test_teleportBall(x, y, vx, vy), and
// the canvas attributes data-obstacle-count, data-obstacle-0-x/-y/-w/-h, data-ball-x/-y/-vx/-vy and data-ball2-active.

import { test, expect, type Page } from '@playwright/test';

/** Starts the game at a time when obstacles are there. */
async function playAt(page: Page, elapsedMs: number, obstacles: number): Promise<void> {
  await page.goto('/');
  const canvas = page.locator('canvas').first();
  await expect(canvas).toHaveAttribute('data-game-over', 'false', { timeout: 10_000 });
  await page.evaluate((ms) => (window as any).__test_setElapsedMs(ms), elapsedMs);
  await expect(canvas).toHaveAttribute('data-obstacle-count', String(obstacles), { timeout: 10_000 });
}

/** Sends the ball straight down onto the first obstacle, and says what became of it. */
async function hitObstacle(page: Page): Promise<{ changed: boolean; split: boolean }> {
  return page.evaluate(async () => {
    const canvas = document.querySelector('canvas')!;
    const n = (name: string) => Number(canvas.getAttribute(`data-${name}`));
    const frame = () => new Promise((done) => requestAnimationFrame(done));
    const o = { x: n('obstacle-0-x'), y: n('obstacle-0-y'), w: n('obstacle-0-w'), h: n('obstacle-0-h') };
    (window as any).__test_teleportBall(o.x + o.w / 2, o.y - 30, 0, 4);
    const split = () => canvas.getAttribute('data-ball2-active') === 'true';
    const until = performance.now() + 5_000;
    while (performance.now() < until) {
      await frame();
      if (Math.abs(n('ball-vx')) > 0.01 || Math.abs(n('ball-vy') - 4) > 0.01) return { changed: true, split: split() };
      if (n('ball-y') > o.y + o.h + 20) break;
    }
    return { changed: false, split: split() };
  });
}

test('in the game, a ball that hits an obstacle before 90 seconds does not go straight on [J-13#2]', async ({ page }) => {
  await playAt(page, 65_000, 2);
  for (let hit = 1; hit <= 5; hit++) {
    const { changed, split } = await hitObstacle(page);
    expect(changed, `hit ${hit}: the ball changes its direction or its speed`).toBe(true);
    expect(split, `hit ${hit}: no second ball before 90 seconds`).toBe(false);
  }
  await page.screenshot({ path: 'test-results/J-13-obstacle-hit.png' });
});

test('in the game, a ball that hits an obstacle after 90 seconds can become two [J-13#6]', async ({ page }) => {
  test.setTimeout(60_000);
  await playAt(page, 95_000, 3);
  const until = Date.now() + 40_000;
  let split = false;
  while (!split && Date.now() < until) {
    const hit = await hitObstacle(page);
    expect(hit.changed, 'the ball changes its direction or its speed').toBe(true);
    split = hit.split;
  }
  expect(split, 'a second ball is in play').toBe(true);
  await page.screenshot({ path: 'test-results/J-13-split.png' });
});
