/** Actor-local metres/second: +side is right, +forward points toward the muzzle. */
export function directionalWeights(side: number, forward: number) {
  const sum = Math.abs(side) + Math.abs(forward);
  if (sum < 1e-5) return { forward: 1, back: 0, left: 0, right: 0 };
  return { forward: Math.max(0, forward) / sum, back: Math.max(0, -forward) / sum,
    left: Math.max(0, -side) / sum, right: Math.max(0, side) / sum };
}

/** Diagonals retain a complete forward/backward step, rotated at the hips.
 * Only the outer 45 degrees interpolate toward an authored side step. */
export function directionalPose(side: number, forward: number) {
  const angle = Math.atan2(side, forward);
  const magnitude = Math.abs(angle);
  const sideWeight = Math.max(0, 1 - Math.abs(magnitude - Math.PI / 2) / (Math.PI / 4));
  const forwardWeight = magnitude <= Math.PI / 2 ? 1 - sideWeight : 0;
  const backWeight = magnitude > Math.PI / 2 ? 1 - sideWeight : 0;
  return {
    forward: forwardWeight, back: backWeight,
    left: side < 0 ? sideWeight : 0, right: side >= 0 ? sideWeight : 0,
    forwardYaw: -Math.max(-Math.PI / 4, Math.min(Math.PI / 4, angle)),
    backYaw: Math.sign(side) * Math.min(Math.PI / 4, Math.PI - magnitude),
  };
}
