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
 * Clamp an angle (in degrees from positive-y axis) so that the resulting
 * velocity is not within 20° of horizontal.
 * Horizontal means |vy|/speed < sin(20°), i.e. |angle from y-axis| > 70°.
 * We clamp |angle| to [20°, 70°] from y-axis, which keeps |vy|/speed >= sin(20°).
 *
 * The angle here is measured from the y-axis (0° = straight up or down).
 * We want |angle| in [20°, 70°] from pure-vertical.
 * That means: not too vertical (< 20°) is fine; too horizontal (> 70°) is clamped.
 *
 * Wait, let me reconsider:
 * - "closer than 20° to horizontal" means the angle from horizontal < 20°
 * - angle from horizontal = 90° - angle from vertical
 * - so angle from vertical > 70° is too horizontal
 * - we need angle from vertical in [0°, 70°] but actually need |vy|/speed >= sin(20°)
 * - sin(angle_from_horizontal) = |vy|/speed
 * - angle_from_horizontal >= 20° means |vy|/speed >= sin(20°)
 * - angle_from_horizontal = 90° - angle_from_vertical
 * - so angle_from_vertical <= 70° (not too horizontal)
 *
 * We define angle_from_vertical in [-90°, 90°]:
 *   vx = speed * sin(angle_from_vertical)
 *   vy = ±speed * cos(angle_from_vertical)
 *
 * For the constraint: |cos(angle_from_vertical)| >= sin(20°)
 * => angle_from_vertical in [-70°, 70°]
 * But we also want some minimum angle from vertical to allow direction change:
 * We allow angle_from_vertical in [-70°, 70°] but clamp to ensure not too horizontal.
 *
 * For the 20° minimum from horizontal:
 * We want angle_from_vertical in range where cos(angle) >= sin(20°) ≈ 0.342
 * cos(angle) >= 0.342 => |angle| <= 70°
 *
 * So safe range for angle from y-axis: [-70°, 70°]
 */
function safeAngleDeg(angleDeg: number): number {
  // angleDeg is angle from vertical (y-axis)
  // clamp to [-70, 70] to avoid too-horizontal
  // but also ensure |angle| >= some minimum so |vy|/speed stays safe
  // Actually we need |vy|/speed >= sin(20°), which means |cos(angleDeg_from_vertical)| >= sin(20°)
  // cos(70°) ≈ 0.342 = sin(20°), so |angleDeg| <= 70° is safe
  const clamped = Math.max(-70, Math.min(70, angleDeg));
  return clamped;
}

/**
 * Generate a random velocity with the given speed and a random angle,
 * ensuring |vy|/speed >= sin(20°) and the direction differs from the input.
 * The sign of vy is flipped from the input (bounced).
 */
function randomSafeVelocity(
  speed: number,
  currentVx: number,
  currentVy: number,
  random: () => number
): { vx: number; vy: number } {
  // Pick a random angle from vertical in [-70°, 70°] but with min 20° from vertical
  // to ensure we get a direction different from input.
  // We use the full safe range [-70°, 70°] and pick randomly.
  // The vy sign is reversed (bounce).

  // Generate angle in [-70°, 70°] range
  // Use random() to get a value in [0, 1), then map to [-70°, 70°]
  const r = random();
  // Map to [-70°, 70°] but avoid too-small values (keep >=20° from vertical not needed,
  // just need |vy|/speed >= sin(20°))
  // Avoid angle in (-20°, 20°) from vertical? No, that would be too-horizontal.
  // Wait: too-horizontal means |angle from horizontal| < 20°
  // = angle from vertical > 70°
  // So all angles in [-70°, 70°] are SAFE.
  // We want to map [0,1) to the safe angle range excluding a small band to
  // ensure direction differs.

  // Simple approach: pick angle in [-70°, 70°] uniformly
  const angleDeg = r * 140 - 70;  // in [-70, 70]

  // The outgoing vy is reversed from current direction
  const vySign = currentVy >= 0 ? -1 : 1;

  const angleRad = angleDeg * DEG_TO_RAD;
  const vx = speed * Math.sin(angleRad);
  const vy = vySign * speed * Math.cos(angleRad);

  void currentVx;
  return { vx, vy };
}

/**
 * Generate a velocity that is guaranteed to differ from the input direction
 * by more than 1°, using the random function.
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

  // Try up to 10 times to get a different direction
  for (let attempt = 0; attempt < 10; attempt++) {
    const result = randomSafeVelocity(speed, currentVx, currentVy, random);
    const outSpeed = Math.hypot(result.vx, result.vy);
    if (outSpeed < 1e-9) continue;
    const outNx = result.vx / outSpeed;
    const outNy = result.vy / outSpeed;
    const dot = inNx * outNx + inNy * outNy;
    // Different means dot < cos(1°)
    if (dot < Math.cos(1 * DEG_TO_RAD)) {
      return result;
    }
  }

  // Fallback: reverse the y component and add a slight x offset
  const vySign = currentVy >= 0 ? -1 : 1;
  // Use a 45° angle to ensure difference
  const angleDeg = 45;
  const angleRad = angleDeg * DEG_TO_RAD;
  return {
    vx: speed * Math.sin(angleRad),
    vy: vySign * speed * Math.cos(angleRad),
  };
}

/**
 * Speed-up outcome: increase speed by 20% and pick a safe direction.
 * Direction is changed (bounced off obstacle).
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
 * Ensure a velocity has |vy|/speed >= sin(20°).
 */
function ensureSafe(vx: number, vy: number): { vx: number; vy: number } {
  const speed = Math.hypot(vx, vy);
  if (speed < 1e-9) {
    // Degenerate: return a safe upward velocity
    return { vx: 0, vy: speed > 0 ? speed : 1 };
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

  // split outcome
  const speed = Math.hypot(currentVx, currentVy);

  // Ball 1: random safe direction
  const ball1 = randomDifferentSafeVelocity(speed, currentVx, currentVy, random);
  const safe1 = ensureSafe(ball1.vx, ball1.vy);

  // Ball 2: different direction from ball 1
  // We generate a direction that differs from ball1's direction
  // by using the opposite y sign and a different x
  const r2 = random();
  // Pick an angle that differs from ball1's angle by at least 1°
  const ball1Speed = Math.hypot(safe1.vx, safe1.vy);
  const ball1Nx = ball1Speed > 1e-9 ? safe1.vx / ball1Speed : 0;
  const ball1Ny = ball1Speed > 1e-9 ? safe1.vy / ball1Speed : 1;

  // Generate ball2 velocity with opposite vy sign from ball1 to ensure difference
  // Try multiple angles to find one that differs from ball1
  let safe2 = { vx: 0, vy: 0 };
  let found = false;

  for (let attempt = 0; attempt < 20; attempt++) {
    // Use different random values for each attempt
    const angle2Deg = ((r2 * 97 + attempt * 37) % 140) - 70;  // in [-70, 70]
    const angle2Rad = angle2Deg * DEG_TO_RAD;
    // Use opposite vy sign from ball1 to maximize difference
    const vy2Sign = safe1.vy >= 0 ? -1 : 1;
    const rawVx2 = speed * Math.sin(angle2Rad);
    const rawVy2 = vy2Sign * speed * Math.cos(angle2Rad);
    const candidate = ensureSafe(rawVx2, rawVy2);

    const cSpeed = Math.hypot(candidate.vx, candidate.vy);
    if (cSpeed < 1e-9) continue;
    const cNx = candidate.vx / cSpeed;
    const cNy = candidate.vy / cSpeed;
    const dot = ball1Nx * cNx + ball1Ny * cNy;
    if (dot < Math.cos(1 * DEG_TO_RAD)) {
      safe2 = candidate;
      found = true;
      break;
    }
  }

  if (!found) {
    // Fallback: use opposite angle of ball1
    const angle1Deg = Math.atan2(safe1.vx, Math.abs(safe1.vy)) / DEG_TO_RAD;
    const angle2Deg = safeAngleDeg(-angle1Deg + 90);  // 90° away
    const angle2Rad = angle2Deg * DEG_TO_RAD;
    const vy2Sign = safe1.vy >= 0 ? -1 : 1;
    const rawVx2 = speed * Math.sin(angle2Rad);
    const rawVy2 = vy2Sign * speed * Math.cos(angle2Rad);
    safe2 = ensureSafe(rawVx2, rawVy2);
  }

  return {
    vx: safe1.vx,
    vy: safe1.vy,
    split: true,
    splitVx: safe2.vx,
    splitVy: safe2.vy,
  };
}
