// src/obstacleCollision.ts
// J-13: Obstacle collision effects: random direction, speed-up, and ball split (90s+)

export interface ObstacleCollisionOptions {
  elapsedMs: number;       // ms since game start
  ballCount: number;       // number of balls currently in play (1 or 2)
  currentVx: number;       // ball's current x-velocity
  currentVy: number;       // ball's current y-velocity
  random: () => number;    // seeded Math.random substitute
}

export interface ObstacleCollisionResult {
  vx: number;              // new x-velocity for the hitting ball
  vy: number;              // new y-velocity for the hitting ball
  split: boolean;          // true if a second ball should be spawned
  splitVx?: number;        // x-velocity for the second ball (when split=true)
  splitVy?: number;        // y-velocity for the second ball (when split=true)
}

const SIN20 = Math.sin((20 * Math.PI) / 180);
const DEG_TO_RAD = Math.PI / 180;

/**
 * Clamp vy so |vy|/speed >= sin(20°). Preserves direction of vy and adjusts vx
 * to maintain the same speed.
 */
function ensureSafe(vx: number, vy: number): { vx: number; vy: number } {
  const speed = Math.hypot(vx, vy);
  if (speed < 1e-9) {
    return { vx: 0, vy: 1 };
  }
  const absVy = Math.abs(vy);
  if (absVy / speed >= SIN20) {
    return { vx, vy };
  }
  // Clamp to minimum safe |vy|
  const minAbsVy = SIN20 * speed;
  const newVy = vy >= 0 ? minAbsVy : -minAbsVy;
  const newVxAbs = Math.sqrt(Math.max(0, speed * speed - newVy * newVy));
  const newVx = vx >= 0 ? newVxAbs : -newVxAbs;
  return { vx: newVx, vy: newVy };
}

/**
 * Generate a velocity with the given speed from a random angle in [-70°, 70°]
 * from the y-axis. The vy sign is reversed from the input (bounce off obstacle).
 * Returns a velocity guaranteed safe (|vy|/speed >= sin(20°)).
 */
function randomBouncedVelocity(
  speed: number,
  currentVy: number,
  r: number
): { vx: number; vy: number } {
  // Map r in [0,1) to angle in [-70°, 70°] from y-axis.
  // All these angles satisfy cos(angle) >= cos(70°) = sin(20°), so they're safe.
  const angleDeg = r * 140 - 70;
  const angleRad = angleDeg * DEG_TO_RAD;
  // Reverse vy sign (bounce)
  const vySign = currentVy >= 0 ? -1 : 1;
  const vx = speed * Math.sin(angleRad);
  const vy = vySign * speed * Math.cos(angleRad);
  // cos(angle) for angle in [-70,70] is always >= cos(70°) ≈ 0.342 = sin(20°), so safe.
  return { vx, vy };
}

/**
 * Check if two directions differ by more than 1°.
 * dot < cos(1°) means angle between them > 1°.
 */
function directionsDiffer(ax: number, ay: number, bx: number, by: number): boolean {
  const dot = ax * bx + ay * by;
  return dot < Math.cos(1 * DEG_TO_RAD);
}

/**
 * Generate a velocity that differs from the input direction by > 1°.
 * Uses random values from the caller-supplied random function.
 */
function randomDifferentSafeVelocity(
  speed: number,
  currentVx: number,
  currentVy: number,
  random: () => number
): { vx: number; vy: number } {
  const inSpeed = Math.hypot(currentVx, currentVy);
  const inNx = inSpeed > 1e-9 ? currentVx / inSpeed : 0;
  const inNy = inSpeed > 1e-9 ? currentVy / inSpeed : 1;

  // Try up to 20 times with fresh random values
  for (let attempt = 0; attempt < 20; attempt++) {
    const r = random();
    const result = randomBouncedVelocity(speed, currentVy, r);
    const outSpeed = Math.hypot(result.vx, result.vy);
    if (outSpeed < 1e-9) continue;
    const outNx = result.vx / outSpeed;
    const outNy = result.vy / outSpeed;
    if (directionsDiffer(inNx, inNy, outNx, outNy)) {
      return ensureSafe(result.vx, result.vy);
    }
  }

  // Fallback: use 45° angle (always differs from any direction by definition unless
  // input is exactly at 45° — but then the reversed vy ensures difference)
  const vySign = currentVy >= 0 ? -1 : 1;
  const angleRad = 45 * DEG_TO_RAD;
  return ensureSafe(
    speed * Math.sin(angleRad),
    vySign * speed * Math.cos(angleRad)
  );
}

/**
 * Generate a velocity for ball2 that differs from ball1's direction by > 1°.
 */
function differentDirection(
  speed: number,
  ball1Vx: number,
  ball1Vy: number,
  randomVal: number
): { vx: number; vy: number } {
  const b1Speed = Math.hypot(ball1Vx, ball1Vy);
  const b1Nx = b1Speed > 1e-9 ? ball1Vx / b1Speed : 0;
  const b1Ny = b1Speed > 1e-9 ? ball1Vy / b1Speed : 1;

  // Try multiple angles, rotating around to find one that differs from ball1
  for (let attempt = 0; attempt < 36; attempt++) {
    // Spread attempts across the 140° safe range
    const offset = (randomVal * 140 + attempt * (140 / 36)) % 140;
    const angleDeg = offset - 70;
    const angleRad = angleDeg * DEG_TO_RAD;
    // Opposite vy sign from ball1 to maximize angular difference
    const vySign = ball1Vy >= 0 ? -1 : 1;
    const rawVx = speed * Math.sin(angleRad);
    const rawVy = vySign * speed * Math.cos(angleRad);
    const candidate = ensureSafe(rawVx, rawVy);
    const cSpeed = Math.hypot(candidate.vx, candidate.vy);
    if (cSpeed < 1e-9) continue;
    const cNx = candidate.vx / cSpeed;
    const cNy = candidate.vy / cSpeed;
    if (directionsDiffer(b1Nx, b1Ny, cNx, cNy)) {
      return candidate;
    }
  }

  // Absolute fallback: perpendicular-ish direction
  const vySign = ball1Vy >= 0 ? -1 : 1;
  return ensureSafe(
    speed * Math.cos(45 * DEG_TO_RAD) * (ball1Vx >= 0 ? -1 : 1),
    vySign * speed * Math.sin(45 * DEG_TO_RAD)
  );
}

/**
 * Apply obstacle collision logic and return the result.
 */
export function applyObstacleCollision(
  options: ObstacleCollisionOptions
): ObstacleCollisionResult {
  const { elapsedMs, ballCount, currentVx, currentVy, random } = options;

  const canSplit = elapsedMs >= 90_000 && ballCount < 2;

  // Pick outcome type
  const r = random();

  let outcomeType: 'dirChange' | 'speedUp' | 'split';

  if (canSplit) {
    // Three equally likely outcomes
    if (r < 1 / 3) {
      outcomeType = 'dirChange';
    } else if (r < 2 / 3) {
      outcomeType = 'speedUp';
    } else {
      outcomeType = 'split';
    }
  } else {
    // Two equally likely outcomes (no split)
    if (r < 0.5) {
      outcomeType = 'dirChange';
    } else {
      outcomeType = 'speedUp';
    }
  }

  const speed = Math.hypot(currentVx, currentVy);

  if (outcomeType === 'dirChange') {
    const result = randomDifferentSafeVelocity(speed, currentVx, currentVy, random);
    return { vx: result.vx, vy: result.vy, split: false };
  }

  if (outcomeType === 'speedUp') {
    const newSpeed = speed * 1.2;
    const result = randomDifferentSafeVelocity(newSpeed, currentVx, currentVy, random);
    return { vx: result.vx, vy: result.vy, split: false };
  }

  // split outcome
  // Ball 1: random safe direction different from input
  const ball1 = randomDifferentSafeVelocity(speed, currentVx, currentVy, random);

  // Ball 2: different direction from ball1
  const r2 = random();
  const ball2 = differentDirection(speed, ball1.vx, ball1.vy, r2);

  return {
    vx: ball1.vx,
    vy: ball1.vy,
    split: true,
    splitVx: ball2.vx,
    splitVy: ball2.vy,
  };
}
