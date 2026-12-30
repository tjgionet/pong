// Contract for J-19 (browser tests of the game as `npm start` serves it). No new module or export is required.
//
// Uses what earlier jobs' tests already use. On the canvas: data-ball-x, -y, -vx, -vy, the same for data-ball2- with
// data-ball2-active, data-canvas-w, data-player-bumper-x, -y and -w, data-obstacle-count and
// data-obstacle-N-x, -y, -w and -h. Velocities are in pixels per sixtieth of a second.
// On window: __test_setElapsedMs(ms) and __test_teleportBall(x, y, vx, vy).
// An obstacle hit draws from Math.random: the first draw chooses the effect (as J-13 does: low values a change of
// direction, high values a split after 90 s), the later ones the direction.
//
// The page's clock is the test's (as in J-18): each frame(60) is one sixtieth of a second.

import { test, expect, type Page } from '@playwright/test';

interface V { vx: number; vy: number }
interface Hit { hit: boolean; first: V; second: V | null }

async function setup(page: Page): Promise<void> {
  await page.addInitScript(() => {
    let now = 1000;
    let waiting: FrameRequestCallback[] = [];
    const w = window as any;
    w.requestAnimationFrame = (cb: FrameRequestCallback) => waiting.push(cb);
    performance.now = () => now;
    w.frame = () => { now += 1000 / 60; const due = waiting; waiting = []; for (const cb of due) cb(now); };
    w.n = (name: string) => Number(document.querySelector('canvas')!.getAttribute(`data-${name}`));
  });
}

async function load(page: Page, seconds = 0): Promise<void> {
  await page.goto('/');
  await expect(page.locator('canvas').first()).toHaveAttribute('data-ball-vy', /\d/, { timeout: 10_000 });
  await at(page, seconds);
}

const at = (page: Page, seconds: number): Promise<void> =>
  page.evaluate((ms) => {
    const w = window as any;
    w.__test_setElapsedMs(ms);
    for (let i = 0; i < 3; i++) w.frame();
  }, seconds * 1000);

const speed = (page: Page): Promise<number> => page.evaluate(() => Math.abs((window as any).n('ball-vy')));

/** Degrees from straight up of a ball going up; negative is to the left. */
const fromUp = (v: V): number => (Math.atan2(v.vx, -v.vy) * 180) / Math.PI;
/** Degrees from straight up or down, whichever is nearer. */
const fromVertical = (v: V): number => (Math.atan2(Math.abs(v.vx), Math.abs(v.vy)) * 180) / Math.PI;

/** Drops the ball on the player's bumper, `fraction` of its half-width from the centre (-1 left edge, +1 right edge). */
const offBumper = (page: Page, fraction: number): Promise<V> =>
  page.evaluate((fraction) => {
    const w = window as any;
    const v = Math.abs(w.n('ball-vy'));
    const half = w.n('player-bumper-w') / 2;
    w.__test_teleportBall(w.n('player-bumper-x') + half * (1 + fraction), w.n('player-bumper-y') - 30, 0, v);
    w.frame();
    for (let i = 0; i < 120 && w.n('ball-vy') >= 0; i++) w.frame();
    return { vx: w.n('ball-vx'), vy: w.n('ball-vy') };
  }, fraction);

async function bumperCases(page: Page, name: string, cases: { fraction: number; degrees: number }[]): Promise<void> {
  await setup(page);
  await load(page);
  for (const { fraction, degrees } of cases) {
    const out = await offBumper(page, fraction);
    await page.screenshot({ path: `test-results/J-19-${name}.png` });
    expect(out.vy, `hit at ${fraction} of the half-width: the ball goes up`).toBeLessThan(0);
    expect(Math.abs(fromUp(out) - degrees), `hit at ${fraction} of the half-width: left at ${fromUp(out).toFixed(2)}°, expected ${degrees}°`).toBeLessThanOrEqual(0.3);
  }
}

test('the left edge of the bumper sends the ball 45° left [J-19#1]', async ({ page }) =>
  bumperCases(page, 'left-edge', [{ fraction: -1, degrees: -45 }]));

test('the right edge of the bumper sends the ball 45° right [J-19#2]', async ({ page }) =>
  bumperCases(page, 'right-edge', [{ fraction: 1, degrees: 45 }]));

test('halfway to the left edge sends the ball 22.5° left [J-19#3]', async ({ page }) =>
  bumperCases(page, 'half-left', [{ fraction: -0.5, degrees: -22.5 }]));

test('halfway to the right edge sends the ball 22.5° right [J-19#4]', async ({ page }) =>
  bumperCases(page, 'half-right', [{ fraction: 0.5, degrees: 22.5 }]));

test('a tenth of the way to an edge sends the ball 4.5° to that side [J-19#5]', async ({ page }) =>
  bumperCases(page, 'tenth', [{ fraction: -0.1, degrees: -4.5 }, { fraction: 0.1, degrees: 4.5 }]));

test('a ball touching only the side of the bumper leaves at 45° to that side [J-19#6]', async ({ page }) => {
  await setup(page);
  await load(page);
  for (const { side, gap } of [{ side: -1, gap: 7 }, { side: 1, gap: 7 }, { side: -1, gap: 7.8 }, { side: 1, gap: 7.8 }]) {
    const out = await page.evaluate(({ side, gap }) => {
      const w = window as any;
      const edge = w.n('player-bumper-x') + (side > 0 ? w.n('player-bumper-w') : 0);
      // beside the bumper, below its top face: only its side is within the ball's reach
      w.__test_teleportBall(edge + side * gap, w.n('player-bumper-y') + 1, 0, Math.abs(w.n('ball-vy')));
      w.frame();
      return { vx: w.n('ball-vx'), vy: w.n('ball-vy') };
    }, { side, gap });
    const where = `${side < 0 ? 'left' : 'right'} side, ${gap}px out`;
    await page.screenshot({ path: 'test-results/J-19-side.png' });
    expect(out.vy, `${where}: the ball goes up`).toBeLessThan(0);
    expect(Math.abs(fromUp(out) - side * 45), `${where}: left at ${fromUp(out).toFixed(2)}°`).toBeLessThanOrEqual(0.3);
  }
});

/**
 * Sends the ball at obstacle `index`, with the ball's velocity (lean * v, down * v), and Math.random pinned:
 * the first draw is `kind`, the next `aim`.
 */
const hitObstacle = (page: Page, o: { index: number; lean: number; down: number; kind: number; aim: number }): Promise<Hit> =>
  page.evaluate(({ index, lean, down, kind, aim }) => {
    const w = window as any;
    const get = (name: string) => w.n(`obstacle-${index}-${name}`);
    const box = { x: get('x'), y: get('y'), w: get('w'), h: get('h') };
    const v = Math.abs(w.n('ball-vy'));
    const vx = lean * v;
    const vy = down * v;
    const startY = down > 0 ? box.y - 30 : box.y + box.h + 30;
    w.__test_teleportBall(box.x + box.w / 2 - lean * 22, startY, vx, vy);
    const random = Math.random;
    let drawn = 0;
    (window as any).Math.random = () => (drawn++ === 0 ? kind : (aim + 0.37 * (drawn - 2)) % 1);
    try {
      let x = box.x + box.w / 2 - lean * 22;
      let y = startY;
      for (let i = 0; i < 60; i++) {
        w.frame();
        const first = { vx: w.n('ball-vx'), vy: w.n('ball-vy') };
        const turned = Math.abs(first.vx - vx) > 0.01 || Math.abs(first.vy - vy) > 0.01
          || Math.abs(w.n('ball-x') - x - vx) > 0.5 || Math.abs(w.n('ball-y') - y - vy) > 0.5;
        if (turned) {
          const split = document.querySelector('canvas')!.getAttribute('data-ball2-active') === 'true';
          return { hit: true, first, second: split ? { vx: w.n('ball2-vx'), vy: w.n('ball2-vy') } : null };
        }
        x = w.n('ball-x');
        y = w.n('ball-y');
      }
      return { hit: false, first: { vx: 0, vy: 0 }, second: null };
    } finally {
      Math.random = random;
    }
  }, o);

const INCOMING = [
  { name: 'straight down', lean: 0, down: 1 },
  { name: '45° down to the right', lean: 1, down: 1 },
  { name: '45° down to the left', lean: -1, down: 1 },
  { name: '45° up to the right', lean: 1, down: -1 },
];

function atMost45(v: V, what: string): void {
  expect(Math.abs(v.vy), `${what}: the ball moves up or down`).toBeGreaterThan(0);
  expect(fromVertical(v), `${what}: left at ${fromVertical(v).toFixed(2)}° from vertical`).toBeLessThanOrEqual(45.05);
}

test('a ball leaves an obstacle at no more than 45° from vertical [J-19#7]', async ({ page }) => {
  await setup(page);
  await load(page, 65);
  for (const incoming of INCOMING) {
    for (const kind of [0.1, 0.6]) {
      for (const aim of [0, 0.3, 0.999]) {
        const what = `${incoming.name}, effect ${kind}, aim ${aim}`;
        const out = await hitObstacle(page, { index: 0, lean: incoming.lean, down: incoming.down, kind, aim });
        expect(out.hit, `${what}: the obstacle is hit`).toBe(true);
        atMost45(out.first, what);
      }
    }
  }
  await page.screenshot({ path: 'test-results/J-19-obstacle.png' });
});

test('both balls of a split leave at no more than 45° from vertical [J-19#8]', async ({ page }) => {
  test.setTimeout(90_000);
  await setup(page);
  for (const incoming of INCOMING) {
    for (const aim of [0, 0.5, 0.999]) {
      const what = `${incoming.name}, aim ${aim}`;
      let out: Hit | null = null;
      for (const kind of [0.9, 0.7, 0.99]) {
        await load(page, 95);
        out = await hitObstacle(page, { index: 0, lean: incoming.lean, down: incoming.down, kind, aim });
        if (out.second) break;
      }
      expect(out?.second, `${what}: the ball splits`).toBeTruthy();
      atMost45(out!.first, `${what}, first ball`);
      atMost45(out!.second!, `${what}, second ball`);
    }
  }
  await page.screenshot({ path: 'test-results/J-19-split.png' });
});

test('a side wall returns a 45° downward ball at 45° downward [J-19#9]', async ({ page }) => {
  await setup(page);
  await load(page);
  const v = await speed(page);
  for (const side of [-1, 1]) {
    const out = await page.evaluate(({ side, v }) => {
      const w = window as any;
      w.__test_teleportBall(side < 0 ? 20 : w.n('canvas-w') - 20, 250, side * v, v);
      for (let i = 0; i < 60 && Math.sign(w.n('ball-vx')) !== -side; i++) w.frame();
      return { vx: w.n('ball-vx'), vy: w.n('ball-vy') };
    }, { side, v });
    const wall = side < 0 ? 'left wall' : 'right wall';
    expect(Math.sign(out.vx), `${wall}: the ball turns back`).toBe(-side);
    expect(out.vy, `${wall}: the ball still goes down`).toBeGreaterThan(0);
    expect(Math.abs(fromVertical(out) - 45), `${wall}: left at ${fromVertical(out).toFixed(2)}°`).toBeLessThanOrEqual(0.1);
  }
  await page.screenshot({ path: 'test-results/J-19-wall.png' });
});

/** Puts the ball where obstacle `index` is about to be, lets it appear, and says how the ball was turned. */
const appearOn = (page: Page, o: { index: number; lean: number; kind: number; aim: number; appearsAt: number }): Promise<Hit> =>
  page.evaluate(({ index, lean, kind, aim, appearsAt }) => {
    const w = window as any;
    const get = (name: string) => w.n(`obstacle-${index}-${name}`);
    const box = { x: get('x'), y: get('y'), w: get('w') };
    const v = Math.abs(w.n('ball-vy'));
    // at the frame the obstacle appears, the ball is just inside its top face
    w.__test_teleportBall(box.x + box.w / 2 - lean * v, box.y + 4 - v, lean * v, v);
    const random = Math.random;
    let drawn = 0;
    (window as any).Math.random = () => (drawn++ === 0 ? kind : (aim + 0.37 * (drawn - 2)) % 1);
    try {
      w.__test_setElapsedMs(appearsAt * 1000);
      w.frame();
      const first = { vx: w.n('ball-vx'), vy: w.n('ball-vy') };
      const split = document.querySelector('canvas')!.getAttribute('data-ball2-active') === 'true';
      return {
        hit: Math.abs(first.vx - lean * v) > 0.01 || Math.abs(first.vy - v) > 0.01,
        first,
        second: split ? { vx: w.n('ball2-vx'), vy: w.n('ball2-vy') } : null,
      };
    } finally {
      Math.random = random;
    }
  }, o);

test('an obstacle that appears on a ball turns it as a hit does [J-19#10]', async ({ page }) => {
  await setup(page);
  const cases = [
    { index: 0, appearsAt: 30, lean: 0, kind: 0.1, aim: 0.999, split: false },
    { index: 0, appearsAt: 30, lean: 1, kind: 0.6, aim: 0, split: false },
    { index: 2, appearsAt: 90, lean: 0, kind: 0.9, aim: 0.999, split: true },
  ];
  for (const c of cases) {
    const what = `obstacle ${c.index} at ${c.appearsAt} s, effect ${c.kind}, aim ${c.aim}`;
    await load(page, c.appearsAt);
    const hit = await hitObstacle(page, { index: c.index, lean: c.lean, down: 1, kind: c.kind, aim: c.aim });
    await load(page, c.appearsAt - 1);
    const appeared = await appearOn(page, c);
    await page.screenshot({ path: `test-results/J-19-appears-${c.index}.png` });

    expect(hit.hit, `${what}: the reference hit happens`).toBe(true);
    expect(appeared.hit, `${what}: the ball is turned`).toBe(true);
    expect(Boolean(appeared.second), `${what}: split as on a hit`).toBe(c.split);
    expect(Boolean(hit.second), `${what}: the reference hit split`).toBe(c.split);
    const pairs: [V, V, string][] = [[appeared.first, hit.first, 'ball']];
    if (appeared.second && hit.second) pairs.push([appeared.second, hit.second, 'second ball']);
    for (const [got, want, which] of pairs) {
      expect(Math.abs(got.vx - want.vx), `${what}, ${which}: vx ${got.vx}, on a hit ${want.vx}`).toBeLessThanOrEqual(0.01);
      expect(Math.abs(got.vy - want.vy), `${what}, ${which}: vy ${got.vy}, on a hit ${want.vy}`).toBeLessThanOrEqual(0.01);
      atMost45(got, `${what}, ${which}`);
    }
  }
});
