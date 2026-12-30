// J-20: the computer's bumper returns every ball at a random angle.
//
// Contract (no new module or export is required; the behaviour is checked in the running game, under src/):
//   canvas: data-ball-vx, -vy, -y, the same for data-ball2-, data-computer-bumper-y and -h, data-lives,
//   data-game-over, data-win, data-score. Velocities are in pixels per sixtieth of a second.
//   window: __test_setElapsedMs(ms), __test_teleportBall(x, y, vx, vy), __test_setSecondBall(x, y, vx, vy).
//   The random angle is drawn from Math.random, which these tests replace to make each game repeatable.

import { test, expect, type Page } from '@playwright/test';

/** Replaces Math.random with a repeatable generator (mulberry32). */
async function seed(page: Page, value: number): Promise<void> {
  await page.addInitScript((start: number) => {
    let a = start;
    Math.random = () => {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }, value);
}

/** Opens the game with frames that only the test gives it, at 60 Hz, and the game's time held at 0. */
async function open(page: Page): Promise<void> {
  await page.addInitScript(() => {
    let now = 1000;
    let waiting: FrameRequestCallback[] = [];
    const w = window as any;
    w.requestAnimationFrame = (cb: FrameRequestCallback) => waiting.push(cb);
    performance.now = () => now;
    w.frame = () => { now += 1000 / 60; const due = waiting; waiting = []; for (const f of due) f(now); };
  });
  await page.goto('/');
  await expect(page.locator('canvas').first()).toHaveAttribute('data-ball-vy', /\d/, { timeout: 10_000 });
  await page.evaluate(() => { (window as any).__test_setElapsedMs(0); (window as any).frame(); });
}

interface Shot {
  x: number;
  /** How far below the computer's bumper the ball starts. */
  below: number;
  /** The angle it arrives at, in degrees from straight up. */
  incoming: number;
  /** Send it as the second ball, while the first stays higher up, at mid-court, and holds the bumper there. */
  second?: boolean;
}

interface Return { returned: boolean; offBumper: boolean; angle: number }

/** Sends a ball up at the computer's bumper and says how it comes back: its angle from straight down, left below 0. */
const send = (page: Page, shot: Shot): Promise<Return> =>
  page.evaluate((s: Shot) => {
    const w = window as any;
    const c = document.querySelector('canvas')!;
    const n = (name: string) => Number(c.getAttribute(`data-${name}`));
    const bottom = n('computer-bumper-y') + n('computer-bumper-h');
    const ball = s.second ? 'ball2' : 'ball';
    const vx = 3 * Math.tan((s.incoming * Math.PI) / 180);
    if (s.second) {
      w.__test_teleportBall(200, bottom + 14, 0, 0.001);
      w.__test_setSecondBall(s.x, bottom + s.below, vx, -3);
    } else {
      w.__test_teleportBall(s.x, bottom + s.below, vx, -3);
    }
    w.frame();
    for (let i = 0; i < 240 && n(`${ball}-vy`) <= 0; i++) w.frame();
    return {
      returned: n(`${ball}-vy`) > 0,
      offBumper: n(`${ball}-y`) >= bottom,
      angle: (Math.atan2(n(`${ball}-vx`), n(`${ball}-vy`)) * 180) / Math.PI,
    };
  }, shot);

test('every ball the computer bumper returns leaves at no more than 45° from straight down [J-20#1]', async ({ page }) => {
  await seed(page, 7);
  await open(page);
  const cases: [string, Shot][] = [
    ['straight up at mid-court', { x: 200, below: 120, incoming: 0 }],
    ['beside the left wall', { x: 9, below: 60, incoming: 0 }],
    ['beside the right wall', { x: 391, below: 60, incoming: 0 }],
    ['arriving at 65° to the right', { x: 80, below: 60, incoming: 65 }],
    ['arriving at 65° to the left', { x: 320, below: 60, incoming: -65 }],
    ['a second ball on the left end of the bumper', { x: 156, below: 40, incoming: 0, second: true }],
    ['a second ball on the right end of the bumper', { x: 244, below: 40, incoming: 0, second: true }],
  ];
  // Chance at its lowest, in the middle and at its highest, and then left to vary.
  for (const chance of [0, 0.5, 0.999999, null]) {
    if (chance !== null) {
      await page.evaluate((v: number) => {
        const w = window as any;
        w.__seeded ??= Math.random;
        Math.random = () => v;
      }, chance);
    } else {
      await page.evaluate(() => { Math.random = (window as any).__seeded; });
    }
    for (const [name, shot] of cases) {
      const what = `${name} (chance ${chance ?? 'seeded'})`;
      const r = await send(page, shot);
      expect(r.returned && r.offBumper, `${what}: the computer's bumper returns the ball`).toBe(true);
      expect(Math.abs(r.angle), `${what}: leaves at ${r.angle.toFixed(1)}° from straight down`).toBeLessThanOrEqual(45.01);
    }
  }
  await page.screenshot({ path: 'test-results/J-20-returns-within-45.png' });
});

test('40 returns by the computer bumper in one game go to the left, to the right and wide [J-20#2]', async ({ page }) => {
  await seed(page, 12345);
  await open(page);
  const angles: number[] = [];
  // Every ball arrives the same way, so only the computer's bumper can make the returns differ.
  for (let i = 0; i < 40; i++) {
    const r = await send(page, { x: 200, below: 150, incoming: 0 });
    expect(r.returned && r.offBumper, `return ${i + 1}: the computer's bumper returns the ball`).toBe(true);
    angles.push(r.angle);
    if (i % 13 === 0) {
      await page.evaluate(() => { for (let f = 0; f < 45; f++) (window as any).frame(); });
      await page.screenshot({ path: `test-results/J-20-random-return-${i + 1}.png` });
    }
  }
  const seen = angles.map((a) => a.toFixed(0)).join(', ');
  await expect(page.locator('canvas').first()).toHaveAttribute('data-game-over', 'false');
  await expect(page.locator('canvas').first()).toHaveAttribute('data-lives', '3');
  expect(angles.filter((a) => a < -0.01).length, `returns to the left among ${seen}`).toBeGreaterThanOrEqual(5);
  expect(angles.filter((a) => a > 0.01).length, `returns to the right among ${seen}`).toBeGreaterThanOrEqual(5);
  expect(angles.filter((a) => Math.abs(a) > 30).length, `returns at more than 30° among ${seen}`).toBeGreaterThanOrEqual(3);
});

test('a game in which nobody moves the player bumper ends in a loss before 120 seconds [J-20#3]', async ({ browser, baseURL }) => {
  test.setTimeout(180_000);
  for (const value of [1, 2, 3, 4]) {
    const context = await browser.newContext({ baseURL });
    const page = await context.newPage();
    await seed(page, value);
    // The page's clock, timers and frames are the test's, so two minutes of play take only as long as they compute.
    const start = new Date('2024-01-01T00:00:00Z').getTime();
    await page.clock.install({ time: start });
    await page.clock.pauseAt(start + 1000);
    await page.goto('/');
    const canvas = page.locator('canvas').first();
    await expect(canvas).toHaveAttribute('data-lives', '3', { timeout: 10_000 });

    for (let second = 0; second < 121; second++) {
      await page.clock.runFor(1000);
      if ((await canvas.getAttribute('data-game-over')) === 'true') break;
    }

    const what = `game ${value}`;
    expect(await canvas.getAttribute('data-game-over'), `${what}: the game is over within 120 seconds`).toBe('true');
    expect(await canvas.getAttribute('data-win'), `${what}: it is a loss`).toBe('false');
    expect(await canvas.getAttribute('data-lives'), `${what}: no life is left`).toBe('0');
    expect(Number(await canvas.getAttribute('data-score')), `${what}: seconds survived`).toBeLessThan(120);
    await expect(page.getByText('GAME OVER', { exact: true }), `${what}: the loss is shown`).toBeVisible();
    await page.screenshot({ path: `test-results/J-20-idle-loss-${value}.png` });
    await context.close();
  }
});
