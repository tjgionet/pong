export function computeBounceAngle(offsetFraction: number): number {
  // Clamp to [-1, +1]
  const clamped = Math.max(-1, Math.min(1, offsetFraction));
  return clamped * 70;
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
