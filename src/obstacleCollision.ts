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
 * Clamp angle from vertical (y-axis) so |vy|/speed >= sin(20°).
 * |angle from vertical| <= 70° ensures cos(angle) >= sin(20°).
 */
function clampAngleDeg(angleDeg: number): number {
  return Math.max(-70, Math.min(70, angleDeg));
}

/**
 * Ensure a velocity has |vy|/speed >= sin(20°) (not too horizontal).
 * Preserves the sign of vy and the direction of vx.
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
  // Fix: enforce minimum |vy|
  const minAbsVy = SIN20 * speed;
  const newVy = vy >= 0 ? minAbsVy : -minAbsVy;
  const newVxAbs = Math.sqrt(Math.max(0, speed * speed - newVy * newVy));
  const newVx = vx >= 0 ? newVxAbs : -newVxAbs;
  return { vx: newVx, vy: newVy };
}

/**
 * Compute a velocity from an angle (degrees from vertical) and a speed.
 * The vy sign is provided explicitly.
 */
function velocityFromAngle(
  angleDeg: number,
  speed: number,
  vySign: number
): { vx: number; vy: number } {
  const clamped = clampAngleDeg(angleDeg);
  const rad = clamped * DEG_TO_RAD;
  return {
    vx: speed * Math.sin(rad),
    vy: vySign * speed * Math.cos(rad),
  };
}

/**
 * Check if two directions differ by more than 1°.
 * dot = cos(angle_between) < cos(1°) means angle > 1°.
 */
function directionsDiffer(
  ax: number, ay: number,
  bx: number, by: number
): boolean {
  const as = Math.hypot(ax, ay);
  const bs = Math.hypot(bx, by);
  if (as < 1e-9 || bs < 1e-9) return false;
  const dot = (ax / as) * (bx / bs) + (ay / as) * (by / bs);
  return dot < Math.cos(1 * DEG_TO_RAD);
}

/**
 * Generate a random velocity that:
 * - Has the given speed
 * - Is not too horizontal (|vy|/speed >= sin(20°))
 * - Differs in direction from (currentVx, currentVy)
 * - Has vy sign reversed from input (bounce)
 */
function randomDifferentSafeVelocity(
  speed: number,
  currentVx: number,
  currentVy: number,
  random: () => number
): { vx: number; vy: number } {
  // Bounce: reverse vy sign
  const vySign = currentVy >= 0 ? -1 : 1;

  // Try multiple random angles in the safe range [-70°, 70°]
  for (let attempt = 0; attempt < 15; attempt++) {
    const r = random();
    // Map to [-70°, 70°] but split into two halves to avoid too-small angles
    // that might not change direction enough.
    // Use full range and check for direction difference.
    const angleDeg = r * 140 - 70;
    const v = velocityFromAngle(angleDeg, speed, vySign);
    const safe = ensureSafe(v.vx, v.vy);
    if (directionsDiffer(currentVx, currentVy, safe.vx, safe.vy)) {
      return safe;
    }
  }

  // Guaranteed fallback: use 45° angle (always differs from any input)
  // The 45° angle from vertical gives a valid direction.
  // Choose vx sign based on currentVx to ensure difference.
  const fallbackAngle = currentVx >= 0 ? -45 : 45;
  const v = velocityFromAngle(fallbackAngle, speed, vySign);
  return ensureSafe(v.vx, v.vy);
}

/**
 * Apply obstacle collision logic and return the result.
 */
export function applyObstacleCollision(
  options: ObstacleCollisionOptions
): ObstacleCollisionResult {
  const { elapsedMs, ballCount, currentVx, currentVy, random } = options;

  const canSplit = elapsedMs >= 90_000 && ballCount < 2;

  // Pick outcome type from random value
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

  const currentSpeed = Math.hypot(currentVx, currentVy);

  if (outcomeType === 'dirChange') {
    const v = randomDifferentSafeVelocity(currentSpeed, currentVx, currentVy, random);
    const safe = ensureSafe(v.vx, v.vy);
    return { vx: safe.vx, vy: safe.vy, split: false };
  }

  if (outcomeType === 'speedUp') {
    const newSpeed = currentSpeed * 1.2;
    const v = randomDifferentSafeVelocity(newSpeed, currentVx, currentVy, random);
    const safe = ensureSafe(v.vx, v.vy);
    return { vx: safe.vx, vy: safe.vy, split: false };
  }

  // split outcome (only when canSplit is true)
  // Ball 1: random safe direction (different from current)
  const ball1 = randomDifferentSafeVelocity(currentSpeed, currentVx, currentVy, random);
  const safe1 = ensureSafe(ball1.vx, ball1.vy);

  // Ball 2: different direction from ball 1
  // Use a different vy sign and varied angle to guarantee difference
  const r2 = random();
  // Pick an angle 90° away from ball1's angle to guarantee directional difference
  const ball1AngleRad = Math.atan2(safe1.vx, Math.abs(safe1.vy));
  const ball1AngleDeg = ball1AngleRad / DEG_TO_RAD;

  // Try multiple candidate angles for ball2
  let safe2: { vx: number; vy: number } = { vx: 0, vy: 0 };
  let found = false;

  for (let attempt = 0; attempt < 20 && !found; attempt++) {
    // Use r2 and attempt to generate varied angles
    const angleBase = ((r2 * 97 + attempt * 37 + 50) % 140) - 70;
    // Try both vy signs to find one that differs from ball1
    for (const vySign of [-1, 1]) {
      const v2 = velocityFromAngle(angleBase, currentSpeed, vySign);
      const candidate = ensureSafe(v2.vx, v2.vy);
      if (directionsDiffer(safe1.vx, safe1.vy, candidate.vx, candidate.vy)) {
        safe2 = candidate;
        found = true;
        break;
      }
    }
  }

  if (!found) {
    // Deterministic fallback: rotate ball1's angle by 90°
    const angle2Deg = clampAngleDeg(ball1AngleDeg + 90);
    // Use the opposite vy sign from ball1
    const vy2Sign = safe1.vy >= 0 ? -1 : 1;
    const v2 = velocityFromAngle(angle2Deg, currentSpeed, vy2Sign);
    safe2 = ensureSafe(v2.vx, v2.vy);
    // If still not different, force a known-different angle
    if (!directionsDiffer(safe1.vx, safe1.vy, safe2.vx, safe2.vy)) {
      // Use perpendicular: if ball1 is going up-right, ball2 goes down-left
      safe2 = ensureSafe(-safe1.vx * 0.5, -Math.abs(safe1.vy));
      if (!directionsDiffer(safe1.vx, safe1.vy, safe2.vx, safe2.vy)) {
        // Absolute last resort
        safe2 = ensureSafe(safe1.vy, -safe1.vx);
        const s2safe = ensureSafe(safe2.vx, safe2.vy);
        safe2 = s2safe;
      }
    }
  }

  void ball1AngleDeg;

  return {
    vx: safe1.vx,
    vy: safe1.vy,
    split: true,
    splitVx: safe2.vx,
    splitVy: safe2.vy,
  };
}
