// J-21: the game stands still while it cannot be seen.
//
// Contract. The page learns that it is hidden or shown from the Page Visibility API: a `visibilitychange` event on document,
// with document.hidden / document.visibilityState saying which. No new exports, attributes or hooks are needed; the tests
// read the canvas attributes (data-game-elapsed-ms, data-score, data-ball-*, data-ball2-*, data-lives, data-obstacle-count,
// data-player-bumper-x) and use the hooks __test_teleportBall, __test_setSecondBall and __test_drainBall of earlier jobs.
//
// The page's clock is the test's (requestAnimationFrame, setTimeout, setInterval, performance.now, Date.now). As in a
// browser, a hidden page gets no animation frames, but time passes and timers that are due still fire.

import { test, expect, type Page } from '@playwright/test';

test.use({ hasTouch: true });

async function open(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as any;
    let now = 1000;
    let ids = 0;
    let frames: { id: number; cb: FrameRequestCallback }[] = [];
    let timers: { id: number; at: number; every?: number; fn: () => void }[] = [];
    const day = Date.now();
    w.requestAnimationFrame = (cb: FrameRequestCallback) => { frames.push({ id: ++ids, cb }); return ids; };
    w.cancelAnimationFrame = (id: number) => { frames = frames.filter((f) => f.id !== id); };
    w.setTimeout = (cb: (...a: unknown[]) => void, ms = 0, ...args: unknown[]) => {
      timers.push({ id: ++ids, at: now + ms, fn: () => cb(...args) });
      return ids;
    };
    w.setInterval = (cb: (...a: unknown[]) => void, ms = 0, ...args: unknown[]) => {
      const every = Math.max(1, ms);
      timers.push({ id: ++ids, at: now + every, every, fn: () => cb(...args) });
      return ids;
    };
    w.clearTimeout = w.clearInterval = (id: number) => { timers = timers.filter((t) => t.id !== id); };
    performance.now = () => now;
    Date.now = () => day + now;
    const pass = (ms: number) => {
      const end = now + ms;
      for (;;) {
        const t = timers.filter((x) => x.at <= end).sort((a, b) => a.at - b.at)[0];
        if (!t) break;
        now = Math.max(now, t.at);
        if (t.every) t.at += t.every;
        else timers = timers.filter((x) => x !== t);
        t.fn();
      }
      now = end;
    };
    w.frame = () => {
      pass(1000 / 60);
      const due = frames;
      frames = [];
      for (const f of due) f.cb(now);
    };
    w.run = (ms: number) => { for (let i = Math.round((ms * 60) / 1000); i > 0; i--) w.frame(); };
    const setHidden = (hidden: boolean) => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (hidden ? 'hidden' : 'visible') });
      document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
    };
    w.hide = () => setHidden(true);
    w.show = () => setHidden(false);
    w.away = (ms: number) => pass(ms);
    w.n = (name: string) => Number(document.querySelector('canvas')!.getAttribute(`data-${name}`));
  });
  await page.goto('/');
  await expect(page.locator('canvas').first()).toHaveAttribute('data-ball-vy', /\d/, { timeout: 10_000 });
  await run(page, 100);
}

const run = (page: Page, ms: number): Promise<void> => page.evaluate((ms) => (window as any).run(ms), ms);
const hide = (page: Page): Promise<void> => page.evaluate(() => (window as any).hide());
const away = (page: Page, ms: number): Promise<void> => page.evaluate((ms) => (window as any).away(ms), ms);
/** Shows the page again and gives it its first frame. */
const show = (page: Page): Promise<void> => page.evaluate(() => { (window as any).show(); (window as any).frame(); });
const n = (page: Page, name: string): Promise<number> => page.evaluate((name) => (window as any).n(name), name);
const attr = (page: Page, name: string): Promise<string | null> => page.locator('canvas').first().getAttribute(`data-${name}`);

/** Plays until the clock reads `ms`, keeping the first ball in the upper court so that no life is lost. */
const playUntil = (page: Page, ms: number): Promise<void> =>
  page.evaluate((ms) => {
    const w = window as any;
    for (let i = 0; w.n('game-elapsed-ms') < ms; i++) {
      if (i > 5000) throw new Error(`the clock reads ${w.n('game-elapsed-ms')}, not ${ms}`);
      if (i % 30 === 0) w.__test_teleportBall(120, 200, 0, Math.abs(w.n('ball-vy')) || 3);
      w.frame();
    }
  }, ms);

const near = (actual: number, expected: number, within: number, what: string) =>
  expect(Math.abs(actual - expected), `${what}: ${actual}, expected ${expected} ± ${within}`).toBeLessThanOrEqual(within);

test('while the page is hidden the game\'s clock stands still [J-21#1]', async ({ page }) => {
  await open(page);
  for (const [played, hidden] of [[5000, 30_000], [2000, 30_000]] as const) {
    await run(page, played);
    const time = await n(page, 'game-elapsed-ms');
    const score = await n(page, 'score');
    await hide(page);
    await away(page, hidden);
    expect(await n(page, 'game-elapsed-ms'), 'the time shown while hidden').toBe(time);
    expect(await n(page, 'score'), 'the score shown while hidden').toBe(score);
    await show(page);
    near(await n(page, 'game-elapsed-ms'), time, 50, `time on being shown, after ${time} ms of play`);
    near(await n(page, 'score'), score, 1, 'score on being shown');
    await run(page, 1000);
    near(await n(page, 'game-elapsed-ms'), time + 1000, 80, 'time one second after being shown');
  }
  await page.screenshot({ path: 'test-results/J-21-clock.png' });
});

test('a hidden page moves no ball and loses no life, and each ball goes on as it was [J-21#2]', async ({ page }) => {
  await open(page);
  const cases = [
    { name: 'mid court', first: [120, 250, 2, 3], second: [280, 350, -2, -3] },
    { name: 'about to leave the court', first: [60, 540, 1, 3], second: [300, 200, -1, 3] },
  ];
  const read = () =>
    page.evaluate(() => {
      const w = window as any;
      const names = ['ball-x', 'ball-y', 'ball-vx', 'ball-vy', 'ball2-x', 'ball2-y', 'ball2-vx', 'ball2-vy', 'lives'];
      return Object.fromEntries(names.map((k) => [k, w.n(k) as number]));
    });
  for (const c of cases) {
    await page.evaluate(([a, b]) => {
      const w = window as any;
      w.__test_teleportBall(...a!);
      w.__test_setSecondBall(...b!);
      w.frame();
    }, [c.first, c.second]);
    const before = await read();
    await hide(page);
    await away(page, 30_000);
    expect(await read(), `${c.name}: while hidden`).toEqual(before);
    let shownFrames = 0;
    for (const more of [1, 6]) {
      if (shownFrames === 0) await show(page);
      else await page.evaluate((k) => { for (let i = 0; i < k; i++) (window as any).frame(); }, more);
      shownFrames += more;
      const after = await read();
      expect(after['lives'], `${c.name}: lives`).toBe(before['lives']);
      for (const ball of ['ball', 'ball2']) {
        for (const axis of ['x', 'y']) {
          const v = before[`${ball}-v${axis}`]!;
          near(after[`${ball}-v${axis}`]!, v, 0.001, `${c.name}: ${ball} v${axis}`);
          near(after[`${ball}-${axis}`]!, before[`${ball}-${axis}`]! + v * shownFrames, Math.abs(v) + 0.5,
            `${c.name}: ${ball} ${axis} after ${shownFrames} frames shown`);
        }
      }
    }
    await page.screenshot({ path: `test-results/J-21-balls-${c.name.replaceAll(' ', '-')}.png` });
  }
});

test('hidden at 29 seconds for 10 seconds: no obstacle until one more second of play [J-21#3]', async ({ page }) => {
  await open(page);
  await playUntil(page, 29_000);
  const time = await n(page, 'game-elapsed-ms');
  expect(await n(page, 'obstacle-count'), 'obstacles at 29 seconds').toBe(0);
  await hide(page);
  await away(page, 10_000);
  await show(page);
  expect(await n(page, 'obstacle-count'), 'obstacles on being shown').toBe(0);
  await page.screenshot({ path: 'test-results/J-21-shown-at-29s.png' });
  await playUntil(page, time + 850);
  expect(await n(page, 'game-elapsed-ms'), 'less than 30 seconds of play').toBeLessThan(30_000);
  expect(await n(page, 'obstacle-count'), 'obstacles before 30 seconds of play').toBe(0);
  await playUntil(page, time + 1150);
  expect(await n(page, 'obstacle-count'), 'obstacles after 30 seconds of play').toBe(1);
  await page.screenshot({ path: 'test-results/J-21-first-obstacle.png' });
});

test('a page hidden while the next ball is waited for keeps the rest of the wait [J-21#4]', async ({ page }) => {
  await open(page);
  for (const [before, stillWaiting, lives] of [[400, 450, 2], [800, 100, 1]] as const) {
    const what = `hidden ${before} ms into the wait`;
    await page.evaluate(() => { (window as any).__test_drainBall(); (window as any).frame(); });
    expect(await n(page, 'lives'), what).toBe(lives);
    await run(page, before);
    expect(await attr(page, 'ball-active'), `${what}: waiting`).toBe('false');
    await hide(page);
    await away(page, 30_000);
    await show(page);
    expect(await attr(page, 'ball-active'), `${what}: on being shown`).toBe('false');
    await run(page, stillWaiting);
    expect(await attr(page, 'ball-active'), `${what}: ${stillWaiting} ms after being shown`).toBe('false');
    await page.screenshot({ path: `test-results/J-21-waiting-${before}.png` });
    await run(page, 1000 - before - stillWaiting + 150);
    expect(await attr(page, 'ball-active'), `${what}: once the rest of the wait has passed`).toBe('true');
  }
});

test('a page shown again goes on at once, with no key or touch [J-21#5]', async ({ page }) => {
  await open(page);
  for (const round of [1, 2]) {
    await page.evaluate(() => { (window as any).__test_teleportBall(120, 150, 1, 3); (window as any).frame(); });
    const time = await n(page, 'game-elapsed-ms');
    const y = await n(page, 'ball-y');
    await hide(page);
    await away(page, 10_000);
    await show(page);
    await run(page, 500);
    near(await n(page, 'ball-y'), y + 31 * 3, 9, `round ${round}: ball y half a second after being shown`);
    near(await n(page, 'game-elapsed-ms'), time + 517, 80, `round ${round}: clock half a second after being shown`);
  }
  await page.screenshot({ path: 'test-results/J-21-goes-on.png' });
});

/** A touch event on the court, at `x` of the screen. */
const touch = (page: Page, type: 'touchstart' | 'touchmove' | 'touchend', x: number): Promise<void> =>
  page.evaluate(([type, x]: [string, number]) => {
    const canvas = document.querySelector('canvas')!;
    const box = canvas.getBoundingClientRect();
    const t = new Touch({ identifier: 1, target: canvas, clientX: x, clientY: box.top + box.height * 0.8 });
    const down = type === 'touchend' ? [] : [t];
    canvas.dispatchEvent(new TouchEvent(type, { touches: down, targetTouches: down, changedTouches: [t], bubbles: true, cancelable: true }));
    (window as any).frame();
  }, [type, x] as [string, number]);

test('a held key or dragging finger does not move the bumper after the page is shown again [J-21#6]', async ({ page }) => {
  for (const [code, side] of [['ArrowRight', 1], ['KeyA', -1]] as const) {
    await open(page);
    const start = await n(page, 'player-bumper-x');
    await page.keyboard.down(code);
    await run(page, 150);
    const x = await n(page, 'player-bumper-x');
    expect((x - start) * side, `${code}: moves while held`).toBeGreaterThan(10);
    await hide(page);
    await away(page, 5000);
    await show(page);
    await run(page, 300);
    near(await n(page, 'player-bumper-x'), x, 0.5, `${code}: held when hidden, bumper after being shown`);
    await page.screenshot({ path: `test-results/J-21-held-${code}.png` });
    await page.keyboard.up(code);
    await page.keyboard.down(code);
    await run(page, 100);
    expect((await n(page, 'player-bumper-x') - x) * side, `${code}: pressed again, moves`).toBeGreaterThan(10);
    await page.keyboard.up(code);
  }

  await open(page);
  const start = await n(page, 'player-bumper-x');
  await touch(page, 'touchstart', 100);
  await touch(page, 'touchmove', 130);
  const x = await n(page, 'player-bumper-x');
  expect(x, 'finger: the drag moves the bumper').toBeGreaterThan(start + 5);
  await hide(page);
  await away(page, 5000);
  await show(page);
  await touch(page, 'touchmove', 160);
  await touch(page, 'touchmove', 90);
  near(await n(page, 'player-bumper-x'), x, 0.5, 'finger: dragging when hidden, bumper after being shown');
  await page.screenshot({ path: 'test-results/J-21-finger.png' });
  await touch(page, 'touchend', 90);
  await touch(page, 'touchstart', 150);
  await touch(page, 'touchmove', 110);
  expect(await n(page, 'player-bumper-x'), 'finger: touched again, moves').toBeLessThan(x - 5);
});
