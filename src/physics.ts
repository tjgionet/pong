// J-19: no ball leaves a bumper at more than this angle from straight up or down
const MAX_BOUNCE_ANGLE_DEG = 45;

export function computeBounceAngle(offsetFraction: number): number {
  // Clamp to [-1, +1]
  const clamped = Math.max(-1, Math.min(1, offsetFraction));
  return clamped * MAX_BOUNCE_ANGLE_DEG;
}

/**
 * J-20: the horizontal velocity of a return by the computer's bumper, wherever
 * on it the ball lands. `chance` is a random number in [0, 1). The result lies
 * between -verticalSpeed and +verticalSpeed, so the ball never leaves at more
 * than 45° from straight down.
 */
export function computerReturnVx(verticalSpeed: number, chance: number): number {
  return (chance * 2 - 1) * Math.abs(verticalSpeed);
}
