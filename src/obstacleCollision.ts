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
// cos(1°) threshold for "different direction" check
const COS1 = Math.cos(1 * DEG_TO_RAD);

/**
 * Clamp an angle (degrees from vertical/y-axis) so |vy|/speed >= sin(20°).
 * |cos(angle_from_vertical)| >= sin(20°) means |angle| <= 70°.
 */
function clampAngleDeg(angleDeg: number): number {
  return Math.max(-70, Math.min(70, angleDeg));
}

/**
 * Ensure a velocity has |vy|/speed >= sin(20°).
 * If the speed is effectively zero, return a safe default.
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
  // Fix: scale vy to minimum safe value, adjust vx to maintain speed
  const minAbsVy = SIN20 * speed;
  const newVy = vy >= 0 ? minAbsVy : -minAbsVy;
  const newVxAbs = Math.sqrt(Math.max(0, speed * speed - newVy * newVy));
  const newVx = vx >= 0 ? newVxAbs : -newVxAbs;
  return { vx: newVx, vy: newVy };
}

/**
 * Check if two directions differ by more than 1°.
 * Returns true if they differ (dot product < cos(1°)).
 */
function directionsDiffer(ax: number, ay: number, bx: number, by: number): boolean {
  const dot = ax * bx + ay * by;
  return dot < COS1;
}

/**
 * Generate a safe velocity with the given speed.
 * The angle is derived from r (a value in [0,1)).
 * Maps r -> angle in [-70°, 70°] from vertical.
 * The vy sign is specified by vySign (+1 or -1).
 */
function safeVelocityFromR(speed: number, r: number, vySign: number): { vx: number; vy: number } {
  // Map r in [0,1) to angle in [-70°, 70°]
  const angleDeg = clampAngleDeg(r * 140 - 70);
  const angleRad = angleDeg * DEG_TO_RAD;
  const vx = speed * Math.sin(angleRad);
  const vy = vySign * speed * Math.abs(Math.cos(angleRad));
  return ensureSafe(vx, vy);
}

/**
 * Generate a velocity that differs from the input direction.
 * Uses multiple random draws to try to find a different direction.
 * The result is guaranteed to be safe (|vy|/speed >= sin(20°)).
 * 
 * Strategy: use a fixed set of angles spread across [-70°, 70°],
 * indexed by the random value. This ensures broad coverage across trials.
 */
function randomDifferentSafeVelocity(
  speed: number,
  currentVx: number,
  currentVy: number,
  random: () => number
): { vx: number; vy: number } {
  const inSpeed = Math.hypot(currentVx, currentVy);
  const inNx = inSpeed > 1e-9 ? currentVx / inSpeed : 0;
  const inNy = inSpeed > 1e-9 ? currentVy / inSpeed : (currentVy >= 0 ? 1 : -1);

  // We prefer to reverse vy direction (bounce), but we also allow same vy sign
  // as long as direction differs. Try reversed vy first.
  const preferredVySign = currentVy >= 0 ? -1 : 1;
  const alternateVySign = -preferredVySign;

  // Try multiple random draws across a wide range of angles
  // Use angles spread across [-70, 70] in steps determined by r
  for (let attempt = 0; attempt < 15; attempt++) {
    const r = random();
    // For each attempt, use the r value mapped to angle
    // Spread attempts: mix preferred and alternate vy signs
    const vySign = attempt % 3 === 2 ? alternateVySign : preferredVySign;
    const result = safeVelocityFromR(speed, r, vySign);
    const rSpeed = Math.hypot(result.vx, result.vy);
    if (rSpeed < 1e-9) continue;
    const rNx = result.vx / rSpeed;
    const rNy = result.vy / rSpeed;
    if (directionsDiffer(inNx, inNy, rNx, rNy)) {
      return result;
    }
  }

  // Fallback: use a 45° angle with reversed vy to ensure difference
  const angleRad = 45 * DEG_TO_RAD;
  const vx = speed * Math.sin(angleRad);
  const vy = preferredVySign * speed * Math.cos(angleRad);
  return ensureSafe(vx, vy);
}

/**
 * Speed-up outcome: increase speed by 20%, pick a safe direction that differs.
 */
function speedUpVelocity(
  currentVx: number,
  currentVy: number,
  random: () => number
): { vx: number; vy: number } {
  const speed = Math.hypot(currentVx, currentVy);
  const newSpeed = speed * 1.2;
  return randomDifferentSafeVelocity(newSpeed, currentVx, currentVy, random);
}

/**
 * Apply obstacle collision logic and return the result.
 */
export function applyObstacleCollision(
  options: ObstacleCollisionOptions
): ObstacleCollisionResult {
  const { elapsedMs, ballCount, currentVx, currentVy, random } = options;

  const canSplit = elapsedMs >= 90_000 && ballCount < 2;

  // Determine outcome type based on random value
  // Outcomes:
  //   - before 90s: 0=dirChange, 1=speedUp (each with p=0.5)
  //   - >=90s, 1 ball: 0=dirChange, 1=speedUp, 2=split (each with p=1/3)
  //   - >=90s, 2 balls: 0=dirChange, 1=speedUp (each with p=0.5, no split)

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
    // Two equally likely outcomes
    if (r < 0.5) {
      outcomeType = 'dirChange';
    } else {
      outcomeType = 'speedUp';
    }
  }

  if (outcomeType === 'dirChange') {
    const { vx, vy } = randomDifferentSafeVelocity(
      Math.hypot(currentVx, currentVy),
      currentVx,
      currentVy,
      random
    );
    const safe = ensureSafe(vx, vy);
    return { vx: safe.vx, vy: safe.vy, split: false };
  }

  if (outcomeType === 'speedUp') {
    const { vx, vy } = speedUpVelocity(currentVx, currentVy, random);
    const safe = ensureSafe(vx, vy);
    return { vx: safe.vx, vy: safe.vy, split: false };
  }

  // ── split outcome ──
  const speed = Math.hypot(currentVx, currentVy);

  // Ball 1: random safe direction that differs from current
  const r2 = random();
  const preferredVySign1 = currentVy >= 0 ? -1 : 1;
  let ball1 = safeVelocityFromR(speed, r2, preferredVySign1);
  // Check it differs from current
  {
    const inSpeed = Math.hypot(currentVx, currentVy);
    const inNx = inSpeed > 1e-9 ? currentVx / inSpeed : 0;
    const inNy = inSpeed > 1e-9 ? currentVy / inSpeed : 1;
    const b1Speed = Math.hypot(ball1.vx, ball1.vy);
    const b1Nx = b1Speed > 1e-9 ? ball1.vx / b1Speed : 0;
    const b1Ny = b1Speed > 1e-9 ? ball1.vy / b1Speed : 1;
    if (!directionsDiffer(inNx, inNy, b1Nx, b1Ny)) {
      // Force a different direction: use 30° offset
      const angleRad = 30 * DEG_TO_RAD;
      ball1 = ensureSafe(speed * Math.sin(angleRad), preferredVySign1 * speed * Math.cos(angleRad));
    }
  }
  const safe1 = ensureSafe(ball1.vx, ball1.vy);

  // Ball 2: direction that differs from ball 1
  // Use opposite vy sign from ball1 to maximize angular difference
  const vy2Sign = safe1.vy >= 0 ? -1 : 1;
  const ball1Speed = Math.hypot(safe1.vx, safe1.vy);
  const ball1Nx = ball1Speed > 1e-9 ? safe1.vx / ball1Speed : 0;
  const ball1Ny = ball1Speed > 1e-9 ? safe1.vy / ball1Speed : 1;

  let safe2 = { vx: 0, vy: 0 };
  let found = false;

  // Try a set of fixed angles for ball2 with the opposite vy sign
  const angles2 = [45, -45, 30, -30, 60, -60, 20, -20, 50, -50, 10, -10, 65, -65, 70, -70];
  for (const angleDeg of angles2) {
    const angleRad = angleDeg * DEG_TO_RAD;
    const rawVx2 = speed * Math.sin(angleRad);
    const rawVy2 = vy2Sign * speed * Math.abs(Math.cos(angleRad));
    const candidate = ensureSafe(rawVx2, rawVy2);
    const cSpeed = Math.hypot(candidate.vx, candidate.vy);
    if (cSpeed < 1e-9) continue;
    const cNx = candidate.vx / cSpeed;
    const cNy = candidate.vy / cSpeed;
    if (directionsDiffer(ball1Nx, ball1Ny, cNx, cNy)) {
      safe2 = candidate;
      found = true;
      break;
    }
  }

  if (!found) {
    // Try same vy sign as ball1 but mirrored vx
    const vy3Sign = safe1.vy >= 0 ? 1 : -1;
    for (const angleDeg of [45, -45, 60, -60, 30, -30]) {
      const angleRad = angleDeg * DEG_TO_RAD;
      const rawVx2 = speed * Math.sin(angleRad);
      const rawVy2 = vy3Sign * speed * Math.abs(Math.cos(angleRad));
      const candidate = ensureSafe(rawVx2, rawVy2);
      const cSpeed = Math.hypot(candidate.vx, candidate.vy);
      if (cSpeed < 1e-9) continue;
      const cNx = candidate.vx / cSpeed;
      const cNy = candidate.vy / cSpeed;
      if (directionsDiffer(ball1Nx, ball1Ny, cNx, cNy)) {
        safe2 = candidate;
        found = true;
        break;
      }
    }
  }

  if (!found) {
    // Last resort: use 90° from ball1's angle
    // Ball1 is at some angle; add 90° and ensure safe
    const ball1AngleDeg = Math.atan2(safe1.vx, Math.abs(safe1.vy)) / DEG_TO_RAD;
    const perpendicularAngle = clampAngleDeg(ball1AngleDeg + 90);
    const angleRad = perpendicularAngle * DEG_TO_RAD;
    safe2 = ensureSafe(speed * Math.sin(angleRad), vy2Sign * speed * Math.abs(Math.cos(angleRad)));
  }

  return {
    vx: safe1.vx,
    vy: safe1.vy,
    split: true,
    splitVx: safe2.vx,
    splitVy: safe2.vy,
  };
}
