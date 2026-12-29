// J-18: a ball takes the same time from top to bottom on every device and at every angle, because its vertical speed is what
// stays the same.
//
// The page's clock is the test's: `run(hz, ms)` gives the game the frames a screen that refreshes hz times a second would, so
// nothing here depends on how fast the computer is. The game may read the time from requestAnimationFrame, performance.now
// or Date.now.
//
// Contract, as the earlier jobs' tests use it. On the canvas: data-ball-active, data-ball-x, data-ball-y, data-ball-vx,
// data-ball-vy, the same for data-ball2-, data-canvas-w, data-canvas-h, data-player-bumper-x, -y and -w,
// data-computer-bumper-y and -h, data-obstacle-count, data-obstacle-0-x, -y, -w and -h, data-game-over and data-lives.
// Velocities are in pixels per sixtieth of a second. On window: __test_setElapsedMs(ms), __test_teleportBall(x, y, vx, vy),
// __test_setSecondBall(x, y, vx, vy) and __test_drainBall().

import { test, expect, type Page } from '@playwright/test';

const TOP = 100; // below the computer's bumper
const LEVELS = [20, 40, 60, 80, 100];

async function open(page: Page): Promise<void> {
  await page.addInitScript(() => {
    let now = 1000;
    let waiting: { id: number; cb: FrameRequestCallback }[] = [];
    let ids = 0;
    const day = Date.now();
    const w = window as any;
    w.requestAnimationFrame = (cb: FrameRequestCallback) => { waiting.push({ id: ++ids, cb }); return ids; };
    w.cancelAnimationFrame = (id: number) => { waiting = waiting.filter((f) => f.id !== id); };
    performance.now = () => now;
    Date.now = () => day + now;
    const canvas = () => document.querySelector('canvas')!;
    /** One frame of a screen that refreshes hz times a second. */
    w.frame = (hz: number) => { now += 1000 / hz; const due = waiting; waiting = []; for (const f of due) f.cb(now); };
    w.run = (hz: number, ms: number) => { for (let i = Math.round((ms * hz) / 1000); i > 0; i--) w.frame(hz); };
    w.n = (name: string) => Number(canvas().getAttribute(`data-${name}`));
    w.is = (name: string) => canvas().getAttribute(`data-${name}`) === 'true';
  });
  await page.goto('/');
  await expect(page.locator('canvas').first()).toHaveAttribute('data-ball-vy', /\d/, { timeout: 10_000 });
  await page.evaluate(() => (window as any).run(60, 50));
}

const at = (page: Page, seconds: number): Promise<void> =>
  page.evaluate((ms) => { (window as any).__test_setElapsedMs(ms); (window as any).run(60, 50); }, seconds * 1000);
/** The first ball's vertical speed, whichever way it goes. */
const speed = (page: Page): Promise<number> => page.evaluate(() => Math.abs((window as any).n('ball-vy')));

/** The seconds a ball with this velocity takes over the whole height, timed from under the computer's bumper to above the player's. */
const crossing = (page: Page, hz: number, vx: number, vy: number): Promise<number> =>
  page.evaluate(([hz, vx, vy, top]: number[]) => {
    const w = window as any;
    w.__test_setElapsedMs(0);
    w.__test_teleportBall(w.n('canvas-w') / 2, top, vx, vy);
    w.frame(hz);
    const from = w.n('ball-y');
    const bottom = w.n('player-bumper-y') - 40;
    let frames = 0;
    while (w.n('ball-y') < bottom) {
      if (++frames > 20 * hz!) throw new Error(`after 20 seconds the ball is at ${w.n('ball-y')}, not at the bottom`);
      w.frame(hz);
    }
    return ((frames / hz!) * w.n('canvas-h')) / (w.n('ball-y') - from);
  }, [hz, vx, vy, TOP]);

/** Drops the ball on the player's bumper, `offset` of its width from the centre, and says how it leaves. */
const offPlayer = (page: Page, offset: number): Promise<{ before: number; vx: number; vy: number }> =>
  page.evaluate((offset) => {
    const w = window as any;
    const before = Math.abs(w.n('ball-vy'));
    w.__test_teleportBall(w.n('player-bumper-x') + w.n('player-bumper-w') * (0.5 + offset), w.n('player-bumper-y') - 30, 0, before);
    w.frame(60); // the canvas still says how the last ball left
    for (let i = 0; i < 120 && w.n('ball-vy') >= 0; i++) w.frame(60);
    return { before, vx: w.n('ball-vx'), vy: w.n('ball-vy') };
  }, offset);

const near = (actual: number, expected: number, part: number, what: string) =>
  expect(Math.abs(actual / expected - 1), `${what}: ${actual.toFixed(3)}, and ${expected.toFixed(3)} is expected`).toBeLessThanOrEqual(part);

// ─── Every device ────────────────────────────────────────────────────────────

/** Compares the time on one screen with the time on another. */
async function sameTime(page: Page, hz: number, other: number): Promise<void> {
  await open(page);
  const v = await speed(page);
  near(await crossing(page, hz, 0, v), await crossing(page, other, 0, v), 0.02, `seconds to cross at ${hz} Hz and at ${other} Hz`);
}
test('a ball takes the same time from top to bottom on a 60 Hz screen as on others [J-18#1]', async ({ page }) => sameTime(page, 60, 144));
test('a ball takes the same time from top to bottom on a 90 Hz screen as on others [J-18#2]', async ({ page }) => sameTime(page, 90, 60));
test('a ball takes the same time from top to bottom on a 120 Hz screen as on others [J-18#3]', async ({ page }) => sameTime(page, 120, 60));

// ─── Every angle ─────────────────────────────────────────────────────────────

/** The game itself sends the ball off at the angle, from the player's bumper; that ball is then timed from the top. */
async function sameAtAngle(page: Page, degrees: number): Promise<void> {
  await open(page);
  const v = await speed(page);
  // Where on the bumper this angle is found is another job's rule, so it is searched for.
  const side = Math.sign(degrees);
  let near0 = 0, edge = 0.499, off = await offPlayer(page, side * edge);
  const angleOf = (o: { vx: number; vy: number }) => (Math.atan2(o.vx, -o.vy) * 180) / Math.PI;
  for (let i = 0; i < 12 && Math.abs(angleOf(off) - degrees) > 0.5; i++) {
    const middle = (near0 + edge) / 2;
    off = await offPlayer(page, side * middle);
    if (Math.abs(angleOf(off)) > Math.abs(degrees)) edge = middle; else near0 = middle;
  }
  expect(Math.abs(angleOf(off) - degrees), `the ball leaves the player's bumper at ${angleOf(off).toFixed(1)}°`).toBeLessThanOrEqual(3);
  const angled = await crossing(page, 60, off.vx, Math.abs(off.vy));
  await page.screenshot({ path: `test-results/J-18-angle-${degrees}.png` });
  near(angled, await crossing(page, 60, 0, v), 0.02, `seconds to cross at ${degrees}° and straight down`);
}
test('a ball at 35° to the left takes the same time as one going straight down [J-18#4]', async ({ page }) => sameAtAngle(page, -35));
test('a ball at 35° to the right takes the same time as one going straight down [J-18#5]', async ({ page }) => sameAtAngle(page, 35));
test('a ball at 45° to the left takes the same time as one going straight down [J-18#6]', async ({ page }) => sameAtAngle(page, -45));
test('a ball at 45° to the right takes the same time as one going straight down [J-18#7]', async ({ page }) => sameAtAngle(page, 45));

// ─── How fast, and when it goes up ───────────────────────────────────────────

test('at the start of a game the ball takes about 3 seconds from top to bottom on every screen [J-18#8]', async ({ page }) => {
  await open(page);
  const v = await speed(page);
  for (const hz of [60, 90, 120]) {
    const seconds = await crossing(page, hz, 0, v);
    expect(seconds, `seconds to cross at ${hz} Hz`).toBeGreaterThanOrEqual(2.7);
    expect(seconds, `seconds to cross at ${hz} Hz`).toBeLessThanOrEqual(3.3);
  }
});

test('the vertical speed goes up at 20, 40, 60, 80 and 100 seconds and not between, even for a ball at an angle [J-18#9]', async ({ page }) => {
  await open(page);
  const off = await offPlayer(page, 0.25);
  await page.evaluate(([vx, vy]: number[]) => (window as any).__test_teleportBall(200, 200, vx, vy), [off.vx, Math.abs(off.vy)]);
  let last = off.before;
  for (const s of LEVELS) {
    await at(page, s - 0.5);
    near(await speed(page), last, 0.005, `vertical speed just before ${s} seconds`);
    await at(page, s + 0.5);
    const now = await speed(page);
    expect(now, `vertical speed just after ${s} seconds`).toBeGreaterThan(last * 1.05);
    last = now;
  }
  await at(page, 119);
  near(await speed(page), last, 0.005, 'vertical speed at 119 seconds');
});

test('each step of the vertical speed is the same size, and after 100 seconds it is about double [J-18#10]', async ({ page }) => {
  await open(page);
  const speeds = [await speed(page)];
  for (const s of LEVELS) {
    await at(page, s + 0.5);
    speeds.push(await speed(page));
  }
  const first = speeds[1]! - speeds[0]!;
  expect(first).toBeGreaterThan(0);
  for (let i = 1; i < speeds.length; i++) near(speeds[i]! - speeds[i - 1]!, first, 0.02, `step ${i}`);
  expect(speeds[5]! / speeds[0]!).toBeGreaterThanOrEqual(1.9);
  expect(speeds[5]! / speeds[0]!).toBeLessThanOrEqual(2.1);
});

// ─── What does not change it ─────────────────────────────────────────────────

test('a bounce off the player\'s bumper, wherever it lands, or off a side wall keeps the vertical speed [J-18#11]', async ({ page }) => {
  await open(page);
  const v = await speed(page);
  for (const offset of [-0.49, -0.25, -0.1, 0, 0.1, 0.25, 0.49]) {
    const off = await offPlayer(page, offset);
    expect(off.vy, `the ball that lands ${offset} from the centre goes up`).toBeLessThan(0);
    near(Math.abs(off.vy), v, 0.01, `vertical speed after landing ${offset} from the centre`);
  }
  for (const side of [-1, 1]) {
    const after = await page.evaluate(([side, v]: number[]) => {
      const w = window as any;
      w.__test_teleportBall(side! < 0 ? 20 : w.n('canvas-w') - 20, 200, side! * v! * 2, v);
      w.frame(60);
      for (let i = 0; i < 60 && Math.sign(w.n('ball-vx')) === side; i++) w.frame(60);
      return { vx: w.n('ball-vx'), vy: w.n('ball-vy') };
    }, [side, v]);
    expect(Math.sign(after.vx), 'the wall turns the ball back').toBe(-side);
    near(after.vy, v, 0.01, 'vertical speed after a side wall');
  }
});

test('a bounce off the computer\'s bumper keeps the vertical speed at any angle up to 45° [J-18#12]', async ({ page }) => {
  await open(page);
  const v = await speed(page);
  for (const degrees of [-45, -20, 0, 20, 45]) {
    const vy = await page.evaluate(([vx, v]: number[]) => {
      const w = window as any;
      w.__test_teleportBall(w.n('canvas-w') / 2, w.n('computer-bumper-y') + w.n('computer-bumper-h') + 40, vx, -v!);
      w.frame(60);
      for (let i = 0; i < 120 && w.n('ball-vy') <= 0; i++) w.frame(60);
      return w.n('ball-vy');
    }, [v * Math.tan((degrees * Math.PI) / 180), v]);
    expect(vy, `the ball that arrives at ${degrees}° is returned`).toBeGreaterThan(0);
    near(vy, v, 0.01, `vertical speed after arriving at ${degrees}°`);
  }
});

/** Drops the ball on the first obstacle, with chance fixed to start at `chance`, and says how each ball leaves. */
const offObstacle = (page: Page, chance: number, v: number): Promise<{ hit: boolean; vy: number; second?: number }> =>
  page.evaluate(([chance, v]: number[]) => {
    const w = window as any;
    let drawn = 0;
    const random = Math.random;
    Math.random = () => (chance! + 0.37 * drawn++) % 1;
    try {
      const x = w.n('obstacle-0-x') + w.n('obstacle-0-w') / 2;
      w.__test_teleportBall(x, w.n('obstacle-0-y') - 30, 0, v);
      for (let i = 0; i < 60; i++) {
        w.frame(60);
        if (Math.abs(w.n('ball-vx')) > 0.01 || w.n('ball-vy') < 0) return { hit: true, vy: Math.abs(w.n('ball-vy')), ...(w.is('ball2-active') ? { second: Math.abs(w.n('ball2-vy')) } : {}) };
      }
      return { hit: false, vy: 0 };
    } finally {
      Math.random = random;
    }
  }, [chance, v]);

test('a ball that hits an obstacle keeps its vertical speed, whatever the effect [J-18#13]', async ({ page }) => {
  await open(page);
  await at(page, 65);
  const v = await speed(page);
  for (const chance of [0.02, 0.15, 0.3, 0.45, 0.55, 0.7, 0.85, 0.98]) {
    const after = await offObstacle(page, chance, v);
    expect(after.hit, `the obstacle turns the ball (chance ${chance})`).toBe(true);
    near(after.vy, v, 0.01, `vertical speed after the hit (chance ${chance})`);
  }
  await page.screenshot({ path: 'test-results/J-18-obstacle.png' });
});

test('when a ball splits, both balls have the vertical speed it had [J-18#14]', async ({ page }) => {
  await open(page);
  await at(page, 95);
  const v = await speed(page);
  let second: number | undefined;
  for (let chance = 0.02; chance < 1 && second === undefined; chance += 0.07) {
    const after = await offObstacle(page, chance, v);
    near(after.vy, v, 0.01, 'vertical speed of the first ball');
    second = after.second;
  }
  await page.screenshot({ path: 'test-results/J-18-split.png' });
  expect(second, 'a hit splits the ball').toBeDefined();
  near(second!, v, 0.01, 'vertical speed of the second ball');
});

test('after a lost life the new ball has the vertical speed of that moment, though the lost ball moved at an angle [J-18#15]', async ({ page }) => {
  await open(page);
  await at(page, 65);
  const v = await speed(page);
  await page.evaluate((v) => { const w = window as any; w.__test_teleportBall(200, 300, v * 2, v); w.run(60, 50); w.__test_drainBall(); w.run(60, 50); }, v);
  await expect.poll(() => page.evaluate(() => { (window as any).run(60, 50); return (window as any).is('ball-active'); }), { timeout: 8_000 }).toBe(true);
  near(await speed(page), v, 0.01, 'vertical speed of the new ball');
});

// ─── Play Again ──────────────────────────────────────────────────────────────

async function playAgain(page: Page): Promise<number> {
  await expect.poll(() => page.evaluate(() => { (window as any).run(60, 50); return (window as any).is('game-over'); }), { timeout: 8_000 }).toBe(true);
  await page.getByRole('button', { name: /play again/i }).first().click();
  await expect.poll(() => page.evaluate(() => { (window as any).run(60, 50); return (window as any).is('game-over'); }), { timeout: 8_000 }).toBe(false);
  return speed(page);
}

test('a game started with Play Again after a loss begins at the vertical speed of the start [J-18#16]', async ({ page }) => {
  await open(page);
  const v = await speed(page);
  await at(page, 85);
  expect(await speed(page), 'the speed had gone up').toBeGreaterThan(v * 1.5);
  for (let lives = 2; lives >= 0; lives--) {
    await page.evaluate(() => { (window as any).__test_drainBall(); (window as any).run(60, 50); });
    await expect(page.locator('canvas').first()).toHaveAttribute('data-lives', String(lives));
    if (lives > 0) await expect.poll(() => page.evaluate(() => { (window as any).run(60, 50); return (window as any).is('ball-active'); }), { timeout: 8_000 }).toBe(true);
  }
  near(await playAgain(page), v, 0.01, 'vertical speed in the new game');
});

test('a game started with Play Again after a win begins at the vertical speed of the start [J-18#17]', async ({ page }) => {
  await open(page);
  const v = await speed(page);
  await at(page, 105);
  await at(page, 120);
  near(await playAgain(page), v, 0.01, 'vertical speed in the new game');
});

test('a game started with Play Again after a win with two balls in play begins at the vertical speed of the start [J-18#18]', async ({ page }) => {
  await open(page);
  const v = await speed(page);
  await at(page, 105);
  await page.evaluate(() => { const w = window as any; w.__test_setSecondBall(250, 300, 3, Math.abs(w.n('ball-vy'))); w.run(60, 50); });
  expect(await page.evaluate(() => (window as any).is('ball2-active')), 'two balls are in play').toBe(true);
  await at(page, 120);
  near(await playAgain(page), v, 0.01, 'vertical speed in the new game');
  expect(await page.evaluate(() => (window as any).is('ball2-active')), 'one ball is in play').toBe(false);
});

// ─── What the game reports ───────────────────────────────────────────────────

/** The pixels a ball moves down in a sixtieth of a second, against the velocity the game reports for it. */
async function reported(page: Page, ball: 'ball' | 'ball2'): Promise<void> {
  await open(page);
  const v = await speed(page);
  for (const hz of [60, 90, 120]) {
    const r = await page.evaluate(([ball, hz, v]: [string, number, number]) => {
      const w = window as any;
      w.__test_teleportBall(100, 150, 0, v);
      if (ball === 'ball2') w.__test_setSecondBall(300, 150, 0, v);
      w.frame(hz);
      const from = w.n(`${ball}-y`);
      w.run(hz, 200);
      return { moved: (w.n(`${ball}-y`) - from) / 12, said: w.n(`${ball}-vy`) };
    }, [ball, hz, v] as [string, number, number]);
    near(r.moved, r.said, 0.02, `pixels moved in a sixtieth of a second at ${hz} Hz`);
  }
}
test('the velocity reported for the first ball is what it moves in a sixtieth of a second on every screen [J-18#19]', async ({ page }) => reported(page, 'ball'));
test('the velocity reported for the second ball is what it moves in a sixtieth of a second on every screen [J-18#20]', async ({ page }) => reported(page, 'ball2'));
