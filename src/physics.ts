// J-19: no ball leaves a bumper at more than this angle from straight up or down
const MAX_BOUNCE_ANGLE_DEG = 45;

export function computeBounceAngle(offsetFraction: number): number {
  // Clamp to [-1, +1]
  const clamped = Math.max(-1, Math.min(1, offsetFraction));
  return clamped * MAX_BOUNCE_ANGLE_DEG;
}
