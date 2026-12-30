// src/obstacleCollision.ts
// J-13: Obstacle collision effects: random direction, speed-up, and ball split (90s+)
// J-19: no ball leaves at more than 45° from straight up or down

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

interface Velocity {
  vx: number;
  vy: number;
}

const MAX_ANGLE_DEG = 45;
const DEG_TO_RAD = Math.PI / 180;

/** A velocity at `angleDeg` from vertical, going down (vySign +1) or up (-1). */
function velocityAt(speed: number, angleDeg: number, vySign: number): Velocity {
  const angleRad = angleDeg * DEG_TO_RAD;
  return { vx: speed * Math.sin(angleRad), vy: vySign * speed * Math.cos(angleRad) };
}

/** Maps r in [0,1) to an angle in [-45°, 45°] from vertical. */
function velocityFromR(speed: number, r: number, vySign: number): Velocity {
  return velocityAt(speed, r * 2 * MAX_ANGLE_DEG - MAX_ANGLE_DEG, vySign);
}

/**
 * The game keeps a ball's vertical speed through a hit, so the horizontal speed
 * may not be larger than that, or the ball would leave at more than 45°.
 */
function limitVx(vx: number, incomingVy: number): number {
  const limit = Math.abs(incomingVy);
  return Math.max(-limit, Math.min(limit, vx));
}

/**
 * Apply obstacle collision logic and return the result.
 * Every outcome turns the hitting ball back vertically, so its direction always changes.
 */
export function applyObstacleCollision(
  options: ObstacleCollisionOptions
): ObstacleCollisionResult {
  const { elapsedMs, ballCount, currentVx, currentVy, random } = options;

  const canSplit = elapsedMs >= 90_000 && ballCount < 2;

  // Outcomes, equally likely:
  //   - split possible: direction change, speed-up, split
  //   - otherwise: direction change, speed-up
  const r = random();
  const outcome = canSplit
    ? (r < 1 / 3 ? 'dirChange' : r < 2 / 3 ? 'speedUp' : 'split')
    : (r < 0.5 ? 'dirChange' : 'speedUp');

  const speed = Math.hypot(currentVx, currentVy);
  const outSign = currentVy >= 0 ? -1 : 1;
  const newSpeed = outcome === 'speedUp' ? speed * 1.2 : speed;
  const first = velocityFromR(newSpeed, random(), outSign);
  const vx = limitVx(first.vx, currentVy);

  if (outcome !== 'split') {
    return { vx, vy: first.vy, split: false };
  }

  // The second ball goes the other way vertically, so the two differ.
  const second = velocityAt(speed, MAX_ANGLE_DEG, -outSign);
  return {
    vx,
    vy: first.vy,
    split: true,
    splitVx: limitVx(second.vx, currentVy),
    splitVy: second.vy,
  };
}
