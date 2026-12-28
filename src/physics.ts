export function computeBounceAngle(offsetFraction: number): number {
  // Clamp to [-1, +1]
  const clamped = Math.max(-1, Math.min(1, offsetFraction));
  return clamped * 70;
}
