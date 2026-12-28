// Contract for J-13 unit tests.
//
// The obstacle-collision logic lives in a new module:
//   src/obstacleCollision.ts
//
// Exports:
//
//   interface ObstacleCollisionOptions {
//     elapsedMs: number;          // ms since game start
//     ballCount: number;          // number of balls currently in play (1 or 2)
//     currentVx: number;          // ball's current x-velocity
//     currentVy: number;          // ball's current y-velocity
//     random: () => number;        // seeded Math.random substitute
//   }
//
//   interface ObstacleCollisionResult {
//     vx: number;                 // new x-velocity for the hitting ball
//     vy: number;                 // new y-velocity for the hitting ball
//     split: boolean;             // true if a second ball should be spawned
//     splitVx?: number;           // x-velocity for the second ball (when split=true)
//     splitVy?: number;           // y-velocity for the second ball (when split=true)
//   }
//
//   function applyObstacleCollision(
//     options: ObstacleCollisionOptions
//   ): ObstacleCollisionResult
//
// Rules:
//   1. elapsedMs < 90 000  → split never occurs (result.split === false)
//   2. elapsedMs < 90 000  → one possible outcome is a direction change;
//        the new direction must differ from the incoming direction.
//   3. elapsedMs < 90 000  → one possible outcome is a speed-up.
//   4. elapsedMs >= 90 000, ballCount < 2  → direction change is a possible outcome.
//   5. elapsedMs >= 90 000, ballCount < 2  → speed-up is a possible outcome.
//   6. elapsedMs >= 90 000, ballCount < 2  → split is a possible outcome;
//        when split, the two balls travel in different directions.
//   7. After any outcome, no ball leaves at an angle within 20° of horizontal
//        (|vy| / speed >= sin(20°) for both balls).
//   8. elapsedMs >= 90 000, ballCount >= 2  → split does not occur.
//   9. elapsedMs >= 90 000, ballCount >= 2  → direction change is a possible fallback.
//  10. elapsedMs >= 90 000, ballCount >= 2  → speed-up is a possible fallback.
//  11. Never more than 2 balls in play (enforced by callers, but split=false when ballCount>=2).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyObstacleCollision } from '../../src/obstacleCollision.ts';
import type { ObstacleCollisionResult } from '../../src/obstacleCollision.ts';

// ─── helpers ──────────────────────────────────────────────────────────────────

const SIN20 = Math.sin((20 * Math.PI) / 180);

/** Angle closeness to horizontal: sin(20°) threshold. */
function tooHorizontal(vx: number, vy: number): boolean {
  const speed = Math.hypot(vx, vy);
  if (speed < 1e-9) return true;
  return Math.abs(vy) / speed < SIN20;
}

/** Direction as (vx,vy) normalised to unit vector angle, returning [nx,ny]. */
function dir(vx: number, vy: number): [number, number] {
  const s = Math.hypot(vx, vy);
  return [vx / s, vy / s];
}

/** Two directions are 'different' if their dot product < cos(1°) (angle > 1°). */
function directionsDiffer(ax: number, ay: number, bx: number, by: number): boolean {
  const dot = ax * bx + ay * by;
  return dot < Math.cos((1 * Math.PI) / 180);
}

/**
 * Run the collision many times with different random seeds (via a linear
 * counter) and collect the distinct outcome types seen.
 */
type OutcomeKey = 'speedUp' | 'dirChange' | 'split';

function collectOutcomes(
  elapsedMs: number,
  ballCount: number,
  inVx: number,
  inVy: number,
  trials = 300
): Set<OutcomeKey> {
  const inSpeed = Math.hypot(inVx, inVy);
  const [inNx, inNy] = dir(inVx, inVy);
  const seen = new Set<OutcomeKey>();

  for (let i = 0; i < trials; i++) {
    // Provide a deterministic sequence that cycles through [0,1) for each call.
    let callIdx = 0;
    const sequence = Array.from({ length: 20 }, (_, k) => ((i * 17 + k * 7 + 3) % 97) / 97);
    const random = () => sequence[callIdx++ % sequence.length];

    const result = applyObstacleCollision({ elapsedMs, ballCount, currentVx: inVx, currentVy: inVy, random });
    const outSpeed = Math.hypot(result.vx, result.vy);
    const [outNx, outNy] = dir(result.vx, result.vy);

    if (outSpeed > inSpeed * 1.001) seen.add('speedUp');
    if (directionsDiffer(inNx, inNy, outNx, outNy)) seen.add('dirChange');
    if (result.split) seen.add('split');
  }

  return seen;
}

// ─── J-13#1: no split before 90s ─────────────────────────────────────────────

test('no ball split occurs when less than 90 seconds have elapsed [J-13#1]', () => {
  const cases: Array<{ elapsedMs: number; label: string }> = [
    { elapsedMs: 0,      label: 'at t=0' },
    { elapsedMs: 45_000, label: 'at 45s' },
    { elapsedMs: 89_999, label: 'at 89.999s' },
  ];

  for (const { elapsedMs, label } of cases) {
    // Run many trials; none should ever produce split=true.
    for (let i = 0; i < 300; i++) {
      let callIdx = 0;
      const sequence = Array.from({ length: 20 }, (_, k) => ((i * 13 + k * 11 + 1) % 97) / 97);
      const random = () => sequence[callIdx++ % sequence.length];
      const result = applyObstacleCollision({
        elapsedMs,
        ballCount: 1,
        currentVx: 2,
        currentVy: 3,
        random,
      });
      assert.strictEqual(
        result.split,
        false,
        `[J-13#1] Split must not occur ${label} (trial ${i}): got split=${String(result.split)}`
      );
    }
  }
});

// ─── J-13#2: direction change possible before 90s ────────────────────────────

test('ball can change direction on obstacle hit before 90s and new direction differs from old [J-13#2]', () => {
  const inVx = 2;
  const inVy = 3;
  const inSpeed = Math.hypot(inVx, inVy);
  const [inNx, inNy] = dir(inVx, inVy);

  const seen = collectOutcomes(45_000, 1, inVx, inVy);

  assert.ok(
    seen.has('dirChange'),
    `[J-13#2] A direction-change outcome must be reachable before 90s (got outcomes: ${[...seen].join(', ')})`
  );

  // Also verify: every trial that produced a direction change had a direction
  // that actually differs from the original.
  let dirChangeSeen = false;
  for (let i = 0; i < 300; i++) {
    let callIdx = 0;
    const sequence = Array.from({ length: 20 }, (_, k) => ((i * 17 + k * 7 + 3) % 97) / 97);
    const random = () => sequence[callIdx++ % sequence.length];
    const result = applyObstacleCollision({
      elapsedMs: 45_000,
      ballCount: 1,
      currentVx: inVx,
      currentVy: inVy,
      random,
    });
    const outSpeed = Math.hypot(result.vx, result.vy);
    const [outNx, outNy] = dir(result.vx, result.vy);
    if (directionsDiffer(inNx, inNy, outNx, outNy)) {
      dirChangeSeen = true;
      // The changed direction must differ from the input direction.
      assert.ok(
        directionsDiffer(inNx, inNy, outNx, outNy),
        `[J-13#2] Direction after change must differ from incoming direction (trial ${i})`
      );
    }
    void inSpeed; void outSpeed;
  }

  assert.ok(dirChangeSeen, '[J-13#2] A direction change must have been seen');
});

// ─── J-13#3: speed-up possible before 90s ────────────────────────────────────

test('ball can speed up on obstacle hit before 90s [J-13#3]', () => {
  const seen = collectOutcomes(45_000, 1, 2, 3);
  assert.ok(
    seen.has('speedUp'),
    `[J-13#3] A speed-up outcome must be reachable before 90s (got outcomes: ${[...seen].join(', ')})`
  );
});

// ─── J-13#4: direction change possible at/after 90s, 1 ball ──────────────────

test('ball can change direction on obstacle hit at or after 90s with fewer than 2 balls in play, and new direction differs [J-13#4]', () => {
  const inVx = 2;
  const inVy = -3; // moving upward
  const [inNx, inNy] = dir(inVx, inVy);

  const seen = collectOutcomes(90_000, 1, inVx, inVy);

  assert.ok(
    seen.has('dirChange'),
    `[J-13#4] A direction-change outcome must be reachable at >=90s with 1 ball (got: ${[...seen].join(', ')})`
  );

  // Verify direction change really differs.
  let found = false;
  for (let i = 0; i < 300; i++) {
    let callIdx = 0;
    const sequence = Array.from({ length: 20 }, (_, k) => ((i * 17 + k * 7 + 3) % 97) / 97);
    const random = () => sequence[callIdx++ % sequence.length];
    const result = applyObstacleCollision({
      elapsedMs: 90_000,
      ballCount: 1,
      currentVx: inVx,
      currentVy: inVy,
      random,
    });
    const [outNx, outNy] = dir(result.vx, result.vy);
    if (directionsDiffer(inNx, inNy, outNx, outNy)) {
      found = true;
      assert.ok(
        directionsDiffer(inNx, inNy, outNx, outNy),
        `[J-13#4] Changed direction must differ from incoming (trial ${i})`
      );
    }
  }
  assert.ok(found, '[J-13#4] At least one direction-change trial must exist');
});

// ─── J-13#5: speed-up possible at/after 90s, 1 ball ─────────────────────────

test('ball can speed up on obstacle hit at or after 90s with fewer than 2 balls in play [J-13#5]', () => {
  const seen = collectOutcomes(90_000, 1, 2, -3);
  assert.ok(
    seen.has('speedUp'),
    `[J-13#5] A speed-up outcome must be reachable at >=90s with 1 ball (got: ${[...seen].join(', ')})`
  );
});

// ─── J-13#6: split possible at/after 90s, 1 ball; two balls travel differently ─

test('ball can split on obstacle hit at or after 90s with fewer than 2 balls; split balls travel in different directions [J-13#6]', () => {
  const inVx = 2;
  const inVy = -3;

  const seenSplits: ObstacleCollisionResult[] = [];
  for (let i = 0; i < 300; i++) {
    let callIdx = 0;
    const sequence = Array.from({ length: 20 }, (_, k) => ((i * 17 + k * 7 + 3) % 97) / 97);
    const random = () => sequence[callIdx++ % sequence.length];
    const result = applyObstacleCollision({
      elapsedMs: 90_000,
      ballCount: 1,
      currentVx: inVx,
      currentVy: inVy,
      random,
    });
    if (result.split) seenSplits.push(result);
  }

  assert.ok(
    seenSplits.length > 0,
    `[J-13#6] Split must be a reachable outcome at >=90s with 1 ball`
  );

  for (let idx = 0; idx < seenSplits.length; idx++) {
    const r = seenSplits[idx];
    assert.ok(
      r.splitVx !== undefined && r.splitVy !== undefined,
      `[J-13#6] Split result must include splitVx and splitVy (trial ${idx})`
    );
    const [n1x, n1y] = dir(r.vx, r.vy);
    const [n2x, n2y] = dir(r.splitVx!, r.splitVy!);
    assert.ok(
      directionsDiffer(n1x, n1y, n2x, n2y),
      `[J-13#6] The two balls after split must travel in different directions (trial ${idx}): ` +
      `ball1=(${r.vx.toFixed(3)},${r.vy.toFixed(3)}) ball2=(${r.splitVx!.toFixed(3)},${r.splitVy!.toFixed(3)})`
    );
  }
});

// ─── J-13#7: no ball leaves within 20° of horizontal ─────────────────────────

test('after any obstacle collision outcome, no ball travels closer than 20° to horizontal [J-13#7]', () => {
  // Test all three contexts: pre-90s, >=90s+1ball, >=90s+2balls.
  const contexts: Array<{ elapsedMs: number; ballCount: number; label: string }> = [
    { elapsedMs: 45_000, ballCount: 1, label: 'pre-90s, 1 ball' },
    { elapsedMs: 90_000, ballCount: 1, label: '>=90s, 1 ball (split possible)' },
    { elapsedMs: 90_000, ballCount: 2, label: '>=90s, 2 balls (no split)' },
  ];

  const inCases: Array<[number, number]> = [
    [2, 3],
    [-2, 3],
    [2, -3],
    [0, 4],
    [1, -4],
  ];

  for (const { elapsedMs, ballCount, label } of contexts) {
    for (const [inVx, inVy] of inCases) {
      for (let i = 0; i < 100; i++) {
        let callIdx = 0;
        const sequence = Array.from({ length: 20 }, (_, k) => ((i * 11 + k * 13 + 5) % 97) / 97);
        const random = () => sequence[callIdx++ % sequence.length];
        const result = applyObstacleCollision({ elapsedMs, ballCount, currentVx: inVx, currentVy: inVy, random });

        assert.ok(
          !tooHorizontal(result.vx, result.vy),
          `[J-13#7] Primary ball must not travel within 20° of horizontal after collision ` +
          `(${label}, in=(${inVx},${inVy}), out=(${result.vx.toFixed(3)},${result.vy.toFixed(3)}), trial=${i})`
        );

        if (result.split && result.splitVx !== undefined && result.splitVy !== undefined) {
          assert.ok(
            !tooHorizontal(result.splitVx, result.splitVy),
            `[J-13#7] Split ball must not travel within 20° of horizontal ` +
            `(${label}, in=(${inVx},${inVy}), splitOut=(${result.splitVx.toFixed(3)},${result.splitVy.toFixed(3)}), trial=${i})`
          );
        }
      }
    }
  }
});

// ─── J-13#8: no split at/after 90s when 2 balls already in play ──────────────

test('no ball split occurs when at or after 90s and 2 balls are already in play [J-13#8]', () => {
  for (let i = 0; i < 300; i++) {
    let callIdx = 0;
    const sequence = Array.from({ length: 20 }, (_, k) => ((i * 19 + k * 7 + 2) % 97) / 97);
    const random = () => sequence[callIdx++ % sequence.length];
    const result = applyObstacleCollision({
      elapsedMs: 90_000,
      ballCount: 2,
      currentVx: 2,
      currentVy: 3,
      random,
    });
    assert.strictEqual(
      result.split,
      false,
      `[J-13#8] Split must not occur when 2 balls are already in play (trial ${i})`
    );
  }
});

// ─── J-13#9: direction change possible fallback at/after 90s, 2 balls ────────

test('ball can change direction as a fallback when obstacle hit at or after 90s and 2 balls are in play, and new direction differs [J-13#9]', () => {
  const inVx = -2;
  const inVy = 3;
  const [inNx, inNy] = dir(inVx, inVy);

  const seen = collectOutcomes(90_000, 2, inVx, inVy);

  assert.ok(
    seen.has('dirChange'),
    `[J-13#9] A direction-change fallback must be reachable at >=90s with 2 balls (got: ${[...seen].join(', ')})`
  );

  // Verify changed direction differs.
  let found = false;
  for (let i = 0; i < 300; i++) {
    let callIdx = 0;
    const sequence = Array.from({ length: 20 }, (_, k) => ((i * 17 + k * 7 + 3) % 97) / 97);
    const random = () => sequence[callIdx++ % sequence.length];
    const result = applyObstacleCollision({
      elapsedMs: 90_000,
      ballCount: 2,
      currentVx: inVx,
      currentVy: inVy,
      random,
    });
    const [outNx, outNy] = dir(result.vx, result.vy);
    if (directionsDiffer(inNx, inNy, outNx, outNy)) {
      found = true;
      assert.ok(
        directionsDiffer(inNx, inNy, outNx, outNy),
        `[J-13#9] Direction-change fallback must produce a direction different from incoming (trial ${i})`
      );
    }
  }
  assert.ok(found, '[J-13#9] At least one direction-change fallback trial must exist');
});

// ─── J-13#10: speed-up possible fallback at/after 90s, 2 balls ───────────────

test('ball can speed up as a fallback when obstacle hit at or after 90s and 2 balls are in play [J-13#10]', () => {
  const seen = collectOutcomes(90_000, 2, -2, 3);
  assert.ok(
    seen.has('speedUp'),
    `[J-13#10] A speed-up fallback must be reachable at >=90s with 2 balls (got: ${[...seen].join(', ')})`
  );
});

// ─── J-13#11: never more than 2 balls ─────────────────────────────────────────

test('there are never more than 2 balls in play regardless of how many obstacle hits occur [J-13#11]', () => {
  // Simulate repeated obstacle hits starting from 1 ball, then 2 balls.
  // The function must never return split=true when ballCount=2.
  let ballCount = 1;
  let vx = 2;
  let vy = -3;

  for (let hit = 0; hit < 50; hit++) {
    let callIdx = 0;
    const sequence = Array.from({ length: 20 }, (_, k) => ((hit * 23 + k * 5 + 7) % 97) / 97);
    const random = () => sequence[callIdx++ % sequence.length];

    const result = applyObstacleCollision({
      elapsedMs: 90_000 + hit * 1000,
      ballCount,
      currentVx: vx,
      currentVy: vy,
      random,
    });

    if (result.split) {
      assert.strictEqual(
        ballCount,
        1,
        `[J-13#11] Split returned when ballCount=${ballCount}; split may only happen with 1 ball (hit ${hit})`
      );
      ballCount = 2;
    }

    // Regardless of split, ballCount must never exceed 2.
    assert.ok(
      ballCount <= 2,
      `[J-13#11] Ball count must never exceed 2, but would be ${ballCount} after hit ${hit}`
    );

    // Update velocity for next hit.
    vx = result.vx;
    vy = result.vy;

    // Simulate a ball draining after a while to test both paths.
    if (hit === 25 && ballCount === 2) {
      ballCount = 1; // one ball drained
    }
  }
});
