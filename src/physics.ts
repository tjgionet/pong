// J-19: no ball leaves a bumper at more than this angle from straight up or down
const MAX_BOUNCE_ANGLE_DEG = 45;

export function computeBounceAngle(offsetFraction: number): number {
  // Clamp to [-1, +1]
  const clamped = Math.max(-1, Math.min(1, offsetFraction));
  return clamped * MAX_BOUNCE_ANGLE_DEG;
}

/**
 * J-20: the angle of a return by the computer's bumper, wherever the ball lands on it:
 * that of a hit at a random place, so never more than the widest bounce.
 */
export function randomReturnAngle(random: () => number): number {
  return computeBounceAngle(random() * 2 - 1);
}
