// Island nature and small props, built from the shared block kit.
//
// Every model is one merged, non-indexed geometry of chamfered blocks. Like
// the islanders, the shapes are chunky and readable, with a crafted edge: bevels
// that catch the light, pixel patterns (bark, leaves, stone) up close, and dark
// ground contact at the base. Each family has several hand-tuned silhouettes,
// and every instance gets a subtle tint, so the forest never looks copy-pasted.
// All randomness is seeded: every client builds identical models.
import * as THREE from 'three';
import { BlockBuilder, KIT, kitMaterial, type BlockSpec, type KitPattern, type Vec3 } from './environment-kit';

export type EnvironmentModelKind =
  | 'tree_pine' | 'tree_broadleaf' | 'tree_palm'
  | 'rock_boulder' | 'rock_slab' | 'rock_cluster'
  | 'bush' | 'grass' | 'flowers' | 'stump' | 'rock_chips'
  | 'barrel' | 'torch' | 'spawn_marker';

/** Number of authored silhouettes per family (instances alternate between them). */
export const ENVIRONMENT_VARIANTS: Partial<Record<EnvironmentModelKind, number>> = {
  tree_pine: 3, tree_broadleaf: 4, tree_palm: 2, bush: 3,
  rock_boulder: 2, rock_slab: 2, rock_cluster: 2, barrel: 2,
};

const lerpColor = (a: number, b: number, t: number) => new THREE.Color(a).lerp(new THREE.Color(b), t);

/** Set while a distant-LOD geometry is being built. */
let buildingCoarse = false;
const kit = (seed: number) => new BlockBuilder(seed, { coarse: buildingCoarse });

// ---------------------------------------------------------------------------
// Shared building blocks
// ---------------------------------------------------------------------------

/**
 * A canopy "cloud": one large core cube with smaller cubes pushed out around
 * it and a few loose leaf tips. Lower cubes are darker, upper ones sunlit.
 */
function canopy(b: BlockBuilder, center: Vec3, radius: number, low: number, high: number,
  options: { cubes?: number; flatten?: number; tips?: number; pattern?: KitPattern; accent?: number; accentShare?: number } = {}): void {
  const [cx, cy, cz] = center;
  const flatten = options.flatten ?? 0.78;
  const pattern = options.pattern ?? 'leaves';
  const color = (y: number) => {
    const t = THREE.MathUtils.clamp((y - (cy - radius)) / (radius * 2), 0, 1);
    const c = lerpColor(low, high, t);
    if (options.accent !== undefined && b.rng() < (options.accentShare ?? 0.2)) c.lerp(new THREE.Color(options.accent), 0.65);
    return c;
  };
  const core = radius * 1.45;
  b.block({ size: [core, core * flatten, core], at: [cx, cy, cz], rot: [0, b.range(0, Math.PI / 2), 0],
    color: color(cy), pattern, bevel: core * 0.12, vary: 0.04 });
  const cubes = options.cubes ?? 6;
  for (let i = 0; i < cubes; i++) {
    const a = (i / cubes) * Math.PI * 2 + b.range(-0.3, 0.3);
    const up = i % 3 === 0 ? 0.45 : i % 3 === 1 ? -0.2 : 0.1;
    const s = radius * b.range(0.72, 1.0);
    const r = radius * b.range(0.62, 0.8);
    const y = cy + up * radius * flatten;
    b.block({ size: [s, s * flatten * b.range(0.85, 1.05), s], at: [cx + Math.cos(a) * r, y, cz + Math.sin(a) * r],
      rot: [b.range(-0.12, 0.12), b.range(0, Math.PI / 2), b.range(-0.12, 0.12)],
      color: color(y), pattern, bevel: s * 0.14, vary: 0.05 });
  }
  // A crown cube on top and loose leaf tips hanging from the rim.
  const top = radius * 0.85;
  b.block({ size: [top, top * flatten, top], at: [cx + b.range(-0.2, 0.2) * radius, cy + radius * flatten * 0.78, cz + b.range(-0.2, 0.2) * radius],
    rot: [0, b.range(0, Math.PI / 2), 0], color: color(cy + radius), pattern, bevel: top * 0.14 });
  const tips = options.tips ?? 5;
  for (let i = 0; i < tips; i++) {
    const a = b.range(0, Math.PI * 2);
    const s = radius * b.range(0.22, 0.34);
    const r = radius * b.range(0.95, 1.12);
    const y = cy - radius * flatten * b.range(0.15, 0.45);
    b.block({ size: [s, s, s], at: [cx + Math.cos(a) * r, y, cz + Math.sin(a) * r], rot: [0, a, 0],
      color: color(y - radius * 0.3), pattern, bevel: 0, detail: true });
  }
}

/** Square trunk built from stacked, slightly offset tapered segments. */
function trunk(b: BlockBuilder, base: Vec3, height: number, width: number, top: number,
  color: number, segments = 3, lean: readonly [number, number] = [0, 0], pattern: KitPattern = 'bark'): Vec3 {
  let [x, y, z] = base;
  let w = width;
  const seg = height / segments;
  for (let i = 0; i < segments; i++) {
    const t = (i + 1) / segments;
    const nextW = width + (top - width) * t;
    const dx = lean[0] * (t * t - (i / segments) ** 2), dz = lean[1] * (t * t - (i / segments) ** 2);
    b.block({ size: [w, seg + 0.04, w], at: [x, y + seg / 2, z], taper: nextW / w, shear: [dx, dz],
      rot: [0, (i % 2) * 0.12, 0], color, pattern, bevel: Math.min(0.05, w * 0.12), vary: 0.06, open: i === 0 });
    x += dx; z += dz; y += seg; w = nextW;
  }
  return [x, y, z];
}

/** Root flare: four short wedge blocks around the trunk base. */
function roots(b: BlockBuilder, width: number, color: number, count = 4, yaw = 0.4): void {
  for (let i = 0; i < count; i++) {
    const a = yaw + (i / count) * Math.PI * 2;
    const r = width * 0.5;
    b.block({ size: [width * 0.42, 0.34, width * 0.75], at: [Math.cos(a) * r, 0.06, Math.sin(a) * r],
      rot: [0.5, -a + Math.PI / 2, 0], taper: [0.7, 0.4], color, pattern: 'bark', bevel: 0.03, vary: 0.08, detail: true });
  }
}

/**
 * Euler (kit order YXZ) for a block whose x axis points along `yaw`, pitched
 * up by `pitch`, then rolled about its own long axis by `roll`.
 */
const orientQ = new THREE.Quaternion(), orientE = new THREE.Euler();
const AXIS_X = new THREE.Vector3(1, 0, 0), AXIS_Y = new THREE.Vector3(0, 1, 0), AXIS_Z = new THREE.Vector3(0, 0, 1);
function orient(yaw: number, pitch: number, roll: number): Vec3 {
  orientQ.setFromAxisAngle(AXIS_Y, -yaw)
    .multiply(new THREE.Quaternion().setFromAxisAngle(AXIS_Z, pitch))
    .multiply(new THREE.Quaternion().setFromAxisAngle(AXIS_X, roll));
  orientE.setFromQuaternion(orientQ, 'YXZ');
  return [orientE.x, orientE.y, orientE.z];
}

/** Oriented block between two points (branches, poles, frond spines). */
function strut(b: BlockBuilder, from: Vec3, to: Vec3, w0: number, w1: number, spec: Omit<BlockSpec, 'size' | 'at' | 'rot'>): void {
  const a = new THREE.Vector3(...from), c = new THREE.Vector3(...to);
  const dir = c.clone().sub(a);
  const length = dir.length();
  const mid = a.clone().add(c).multiplyScalar(0.5);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  const e = new THREE.Euler().setFromQuaternion(q, 'YXZ');
  b.block({ ...spec, size: [w0, length, w0], at: [mid.x, mid.y, mid.z], rot: [e.x, e.y, e.z], taper: w1 / w0 });
}

// ---------------------------------------------------------------------------
// Trees
// ---------------------------------------------------------------------------

function pineTree(variant: number): THREE.BufferGeometry {
  const b = kit(0x5113 + variant * 97);
  // Tiers: [half-width, base height, thickness]
  const tiers: Array<[number, number, number]> = variant === 0
    ? [[2.05, 1.5, 0.62], [1.72, 2.5, 0.58], [1.38, 3.45, 0.55], [1.02, 4.35, 0.52], [0.66, 5.2, 0.5]]
    : variant === 1
      ? [[2.3, 1.3, 0.7], [1.86, 2.4, 0.64], [1.36, 3.45, 0.6], [0.86, 4.4, 0.55]]
      : [[1.6, 1.9, 0.55], [1.25, 3.0, 0.5], [0.92, 4.0, 0.48], [0.58, 4.9, 0.44]];
  const top = tiers[tiers.length - 1][1] + 1.3;
  roots(b, 0.5, KIT.barkDark, 4, 0.2);
  trunk(b, [0, -0.15, 0], top - 0.6, 0.46, 0.18, KIT.bark, 4);
  tiers.forEach(([half, y, thick], index) => {
    const t = index / (tiers.length - 1);
    const shade = lerpColor(KIT.pineDeep, KIT.pineLight, t * 0.85);
    const yaw = index * 0.785 + b.range(-0.12, 0.12);
    // Main skirt: a broad slab that narrows to a shoulder.
    b.block({ size: [half * 2, thick, half * 2], at: [0, y + thick / 2, 0], rot: [0, yaw, 0], taper: 0.58,
      color: shade, pattern: 'leaves', bevel: 0.08, vary: 0.04 });
    // Inner lift so tiers overlap like real fir layers.
    b.block({ size: [half * 1.15, thick * 0.9, half * 1.15], at: [0, y + thick * 1.1, 0], rot: [0, yaw + 0.785, 0], taper: 0.6,
      color: shade.clone().multiplyScalar(1.04), pattern: 'leaves', bevel: 0.06 });
    // Drooping branch ends at the four corners of the skirt, angled down and out.
    for (let k = 0; k < 4; k++) {
      const a = yaw + Math.PI / 4 + k * Math.PI / 2;
      const r = half * 1.08;
      const tip = half * 0.5;
      b.block({ size: [tip, thick * 0.55, tip * 0.8], at: [Math.cos(a) * r, y + thick * 0.08, Math.sin(a) * r],
        rot: [0, -a, -0.45], taper: [0.7, 0.8], color: lerpColor(KIT.pineDeep, KIT.snowless, 0.2 + t * 0.4),
        pattern: 'leaves', bevel: 0, vary: 0.06 });
    }
  });
  // Leader: two stacked narrowing blocks.
  const lastY = tiers[tiers.length - 1][1] + tiers[tiers.length - 1][2];
  b.block({ size: [0.5, 0.7, 0.5], at: [0, lastY + 0.45, 0], rot: [0, 0.4, 0], taper: 0.45, color: KIT.pineLight, pattern: 'leaves', bevel: 0.04 });
  b.block({ size: [0.2, 0.42, 0.2], at: [0, lastY + 0.98, 0], rot: [0, 0.2, 0], taper: 0.4, color: KIT.snowless, bevel: 0 });
  return b.build({ occlusion: 0.32, occlusionHeight: 1.2, topLift: 0.12 });
}

function broadleafTree(variant: number): THREE.BufferGeometry {
  const b = kit(0xb40a + variant * 31);
  if (variant === 3) {
    // Birch: slim pale trunk with dark marks and an airy, light crown.
    roots(b, 0.36, KIT.stoneLight, 3, 0.9);
    const top = trunk(b, [0, -0.15, 0], 4.6, 0.34, 0.2, KIT.birch, 4, [0.25, -0.1], 'speckle');
    for (const [y, side] of [[0.9, 1], [1.7, -1], [2.5, 1], [3.3, -1], [4.0, 1]] as const) {
      b.block({ size: [0.16, 0.06, 0.06], at: [side * 0.13 + y * 0.04, y, 0.17 - y * 0.02], color: 0x2d2a26, bevel: 0, detail: true });
    }
    strut(b, [top[0] - 0.1, 3.2, top[2]], [-0.9, 4.3, 0.35], 0.14, 0.08, { color: KIT.birch, bevel: 0 });
    canopy(b, [top[0] + 0.1, 5.3, top[2]], 1.25, KIT.leaf, KIT.leafSun, { cubes: 5, flatten: 0.95 });
    canopy(b, [-0.95, 4.5, 0.4], 0.8, KIT.leaf, KIT.leafSun, { cubes: 4, tips: 3 });
    return b.build({ occlusion: 0.28, occlusionHeight: 1, topLift: 0.1 });
  }
  roots(b, 0.5, KIT.barkDark, 4, variant * 0.7);
  const height = variant === 1 ? 3.2 : 2.5;
  const lean: [number, number] = variant === 2 ? [-0.35, 0.2] : [0.18, -0.12];
  const top = trunk(b, [0, -0.15, 0], height, 0.5, 0.36, KIT.bark, 3, lean);
  const leafLow = variant === 2 ? KIT.autumnDeep : variant === 1 ? KIT.leafDeep : KIT.leafDeep;
  const leafHigh = variant === 2 ? KIT.flowerYellow : variant === 1 ? KIT.leaf : KIT.leafSun;
  if (variant === 1) {
    // Tall round tree: one large crown with a second crown layer above.
    canopy(b, [top[0], top[1] + 1.4, top[2]], 1.75, leafLow, leafHigh, { cubes: 7, flatten: 0.9, tips: 6 });
    canopy(b, [top[0] + 0.2, top[1] + 2.75, top[2] - 0.15], 1.05, leafLow, leafHigh, { cubes: 4, tips: 2 });
  } else {
    // Spreading oak: forked limbs carrying three crowns.
    const limbs: Array<[number, number, number, number]> = variant === 0
      ? [[1.35, 4.0, 0.3, 1.3], [-1.2, 3.85, -0.45, 1.25], [0.1, 4.6, 0.95, 1.15]]
      : [[1.15, 3.85, -0.6, 1.25], [-1.25, 3.7, 0.55, 1.2], [0.25, 4.55, 0.1, 1.2]];
    for (const [x, y, z, r] of limbs) {
      strut(b, top, [x * 0.75 + top[0] * 0.25, y - r * 0.45, z * 0.75 + top[2] * 0.25], 0.3, 0.17,
        { color: KIT.bark, pattern: 'bark', bevel: 0.03, vary: 0.06 });
      canopy(b, [x, y, z], r, leafLow, leafHigh,
        { cubes: 5, tips: 4, accent: variant === 2 ? KIT.bannerRed : undefined, accentShare: 0.18 });
    }
    canopy(b, [top[0], top[1] + 2.1, top[2]], 1.35, leafLow, leafHigh,
      { cubes: 5, tips: 3, accent: variant === 2 ? KIT.autumn : undefined, accentShare: 0.3 });
  }
  return b.build({ occlusion: 0.3, occlusionHeight: 1, topLift: 0.1 });
}

function palmTree(variant: number): THREE.BufferGeometry {
  const b = kit(0xa1 + variant * 17);
  const height = variant === 0 ? 5.5 : 4.9;
  const lean = variant === 0 ? 1.15 : -0.9;
  const segments = 9;
  const point = (t: number): Vec3 => [lean * t * t, height * t - 0.15, lean * 0.3 * t * t];
  // Ringed trunk: alternating segments, each slightly wider at its base.
  for (let i = 0; i < segments; i++) {
    const a = point(i / segments), c = point((i + 1) / segments);
    const w = 0.42 - (i / segments) * 0.14;
    strut(b, a, c, w, w * 0.82, { color: i % 2 ? KIT.palmBarkDark : KIT.palmBark, pattern: 'bark', bevel: 0.035, vary: 0.05 });
  }
  const crown = point(1);
  b.block({ size: [0.5, 0.38, 0.5], at: [crown[0], crown[1] + 0.05, crown[2]], rot: [0, 0.6, 0], color: KIT.palmBarkDark, pattern: 'thatch' });
  // Coconuts.
  for (let i = 0; i < 3; i++) {
    const a = i * 2.1 + 0.5;
    b.block({ size: [0.24, 0.26, 0.24], at: [crown[0] + Math.cos(a) * 0.3, crown[1] - 0.22, crown[2] + Math.sin(a) * 0.3],
      rot: [0, a, 0], color: 0x5c3f24, bevel: 0.05 });
  }
  // Fronds: an arching chain of broad, chunky leaf paddles. Each segment is a
  // flat spine plate with two leaflet plates hanging off its edges like a roof
  // (an inverted V), so the frond reads as one solid leaf from every angle.
  // An upper ring arches out; a lower, shorter ring fills the crown.
  const fronds = 10;
  for (let f = 0; f < fronds; f++) {
    const lower = f >= 6;
    const yaw = lower ? ((f - 6) / 4) * Math.PI * 2 + 0.4 + variant * 0.3 : (f / 6) * Math.PI * 2 + variant * 0.3 + b.range(-0.15, 0.15);
    const length = lower ? 1.8 + (f % 2) * 0.25 : 2.6 + (f % 3) * 0.3;
    const lift = lower ? 0.15 : f % 2 === 0 ? 0.85 : 0.5;
    const steps = lower ? 3 : 4;
    const baseY = crown[1] + (lower ? 0 : 0.15);
    let prev: Vec3 = [crown[0], baseY, crown[2]];
    const dry = f === 2 || f === 8;
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      const d = t * length;
      const h = lift * Math.sin(t * Math.PI * 0.8) - (lower ? 1.05 : 1.3) * t * t;
      const next: Vec3 = [crown[0] + Math.cos(yaw) * d, baseY + h, crown[2] + Math.sin(yaw) * d];
      const width = 0.95 * Math.sin(Math.min(1, 0.2 + t * 0.85) * Math.PI) + 0.24;
      const green = lerpColor(KIT.palm, KIT.palmLight, 0.2 + t * 0.65);
      if (dry && s >= steps - 1) green.lerp(new THREE.Color(KIT.palmDry), 0.65);
      const mid: Vec3 = [(prev[0] + next[0]) / 2, (prev[1] + next[1]) / 2, (prev[2] + next[2]) / 2];
      const len = Math.hypot(next[0] - prev[0], next[1] - prev[1], next[2] - prev[2]);
      const pitch = Math.atan2(next[1] - prev[1], Math.hypot(next[0] - prev[0], next[2] - prev[2]));
      // Spine plate.
      b.block({ size: [len * 1.08, 0.12, width * 0.42], at: mid, rot: orient(yaw, pitch, 0),
        color: green, pattern: 'leaves', bevel: 0, vary: 0.04, patternScale: 0.5 });
      // Leaflets: hang from both edges, rolled down around the spine.
      const sideX = -Math.sin(yaw), sideZ = Math.cos(yaw);
      for (const side of [-1, 1]) {
        const leaf = width * 0.42;
        const off = width * 0.21 + leaf * 0.42;
        b.block({ size: [len * 1.02, 0.09, leaf], at: [mid[0] + sideX * side * off, mid[1] - leaf * 0.3, mid[2] + sideZ * side * off],
          rot: orient(yaw, pitch, side * 0.62), color: green.clone().multiplyScalar(0.86),
          pattern: 'leaves', bevel: 0, vary: 0.05, patternScale: 0.5, detail: s === steps });
      }
      prev = next;
    }
  }
  return b.build({ occlusion: 0.25, occlusionHeight: 0.8, topLift: 0.06 });
}

// ---------------------------------------------------------------------------
// Rocks
// ---------------------------------------------------------------------------

const MOSS = { color: KIT.moss, pattern: 'grass' as const, threshold: 0.5 };

function boulder(variant: number): THREE.BufferGeometry {
  const b = kit(0x501 + variant * 11);
  const stone = variant ? KIT.stone : KIT.stoneDark;
  // A heavy, faceted base: tapered and sheared so no face is axis-aligned.
  b.block({ size: [2.2, 1.3, 1.8], at: [0, 0.52, 0], rot: [0.06, 0.35, -0.05], taper: [0.74, 0.8], shear: [0.12, -0.08],
    color: stone, pattern: 'stone', bevel: 0.18, open: true, top: variant === 0 ? MOSS : undefined });
  b.block({ size: [1.35, 0.85, 1.2], at: [0.2, 1.3, -0.12], rot: [-0.1, 0.95, 0.12], taper: 0.72, shear: [-0.1, 0.05],
    color: KIT.stoneLight, pattern: 'stone', bevel: 0.14, top: variant === 0 ? MOSS : undefined });
  b.block({ size: [1.0, 0.75, 0.95], at: [1.2, 0.27, 0.6], rot: [0.18, 0.4, 0.22], taper: 0.85, color: stone, pattern: 'stone', bevel: 0.12 });
  b.block({ size: [0.55, 0.4, 0.5], at: [-1.25, 0.12, -0.45], rot: [0.1, 0.7, 0.12], color: KIT.stoneLight, pattern: 'stone', bevel: 0.08 });
  if (variant === 1) {
    b.block({ size: [0.45, 0.32, 0.4], at: [-0.8, 1.12, 0.4], rot: [0.3, 0.2, 0.4], color: KIT.stoneLight, pattern: 'stone', bevel: 0.07 });
    b.block({ size: [0.32, 0.22, 0.3], at: [0.4, 0.07, -1.05], rot: [0.1, 1.1, 0], color: stone, pattern: 'stone', bevel: 0.05 });
  }
  return b.build({ occlusion: 0.32, occlusionHeight: 0.6 });
}

function slab(variant: number): THREE.BufferGeometry {
  // Stratified sandstone shelf: chunky stacked strata, offset like eroded steps.
  const b = kit(0x600 + variant * 7);
  // [width, height, centre y, x, z, yaw]; each stratum splits into two
  // weathered halves of different height, so layers read as rock, not boards.
  const layers: Array<[number, number, number, number, number, number]> = variant === 0
    ? [[2.3, 0.8, 0.3, 0, 0, 0.1], [1.75, 0.72, 1.02, 0.2, -0.1, 0.35], [1.0, 0.6, 1.62, -0.1, 0.1, 0.7]]
    : [[2.5, 0.72, 0.28, 0, 0, 0.3], [1.8, 0.66, 0.94, -0.28, 0.08, 0.18], [0.95, 0.55, 1.5, 0.3, -0.12, 0.6]];
  layers.forEach(([w, h, y, x, z, yaw], i) => {
    const last = i === layers.length - 1;
    const c = Math.cos(yaw), s = Math.sin(yaw);
    for (const half of [-1, 1]) {
      const hw = w * (half < 0 ? 0.56 : 0.46);
      const off = half * w * (half < 0 ? 0.22 : 0.27);
      const hh = h * (half < 0 ? 1 : 0.86);
      b.block({ size: [hw, hh, w * 0.82], at: [x + c * off, y - (h - hh) / 2, z - s * off],
        rot: [i * 0.03, yaw, (i % 2 ? 1 : -1) * 0.05 + half * 0.03], taper: 0.88, shear: [half * 0.06, 0.04],
        color: i % 2 ? KIT.sandstone : KIT.sandstoneDark, pattern: 'stone', bevel: 0.12, vary: 0.06, open: i === 0,
        top: last && variant === 0 ? MOSS : { color: KIT.sandstoneLight, pattern: 'stone' } });
    }
  });
  // Fallen chunk at the foot of the shelf.
  b.block({ size: [0.6, 0.4, 0.5], at: [1.35, 0.15, 0.55], rot: [0.15, 0.9, 0.2], color: KIT.sandstone, pattern: 'stone', bevel: 0.08 });
  return b.build({ occlusion: 0.28, occlusionHeight: 0.5 });
}

function cluster(variant: number): THREE.BufferGeometry {
  const b = kit(0x701 + variant * 5);
  const spireH = variant ? 1.9 : 2.5;
  b.block({ size: [1.0, spireH, 0.9], at: [-0.15, spireH / 2 - 0.1, 0], rot: [0.08, 0.3, 0.1], taper: 0.42, shear: [0.15, -0.05],
    color: KIT.stone, pattern: 'stone', bevel: 0.12, open: true });
  b.block({ size: [1.05, 0.9, 1.0], at: [0.78, 0.32, 0.38], rot: [0, 1.2, 0.15], taper: 0.7, color: KIT.stoneDark, pattern: 'stone', bevel: 0.12,
    top: variant === 0 ? MOSS : undefined });
  b.block({ size: [0.95, 0.65, 0.9], at: [-0.62, 0.22, 0.78], rot: [0.25, 2, 0], taper: 0.85, color: KIT.stoneLight, pattern: 'stone', bevel: 0.1,
    top: MOSS });
  b.block({ size: [0.55, 0.4, 0.5], at: [0.45, 0.12, -0.78], rot: [0.1, 0.5, 0], color: KIT.stone, pattern: 'stone', bevel: 0.07 });
  if (variant === 1) b.block({ size: [0.34, 0.6, 0.34], at: [0.4, 1.0, 0.25], rot: [0.2, 0.4, -0.25], taper: 0.4, color: KIT.stoneLight, pattern: 'stone', bevel: 0.05 });
  return b.build({ occlusion: 0.3, occlusionHeight: 0.6 });
}

function rockChips(): THREE.BufferGeometry {
  const b = kit(0x800);
  const spots: Array<[number, number, number]> = [[0, 0, 0.36], [0.45, 0.2, 0.24], [-0.38, 0.25, 0.26], [0.1, -0.42, 0.2], [-0.22, -0.22, 0.14]];
  spots.forEach(([x, z, s], i) => b.block({ size: [s, s * 0.6, s * 0.9], at: [x, s * 0.25, z], rot: [i * 0.2, i * 1.3, 0.1],
    color: i % 2 ? KIT.stoneLight : KIT.stone, pattern: 'stone', bevel: s * 0.15 }));
  return b.build({ occlusion: 0.2, occlusionHeight: 0.2 });
}

// ---------------------------------------------------------------------------
// Undergrowth
// ---------------------------------------------------------------------------

function bush(variant: number): THREE.BufferGeometry {
  const b = kit(0x900 + variant * 13);
  if (variant === 1) {
    // Fern / tropical shrub: broad leaf plates rising from a leafy core, then
    // bending over, so the plant reads as a lush, full rosette.
    const fronds = 9;
    for (let i = 0; i < fronds; i++) {
      const yaw = (i / fronds) * Math.PI * 2 + b.range(-0.15, 0.15);
      const len = b.range(0.8, 1.05);
      const c = Math.cos(yaw), s = Math.sin(yaw);
      const green = lerpColor(KIT.bush, KIT.leafLight, b.range(0.2, 0.75));
      const rise = i % 2 ? 0.75 : 0.55;
      b.block({ size: [len, 0.08, 0.5], at: [c * len * 0.42, 0.42 + rise * 0.35, s * len * 0.42], rot: [0, -yaw, rise],
        taper: [1, 0.8], color: green, pattern: 'leaves', bevel: 0, patternScale: 0.5 });
      b.block({ size: [len * 0.75, 0.07, 0.42], at: [c * len * 0.98, 0.5 + rise * 0.3, s * len * 0.98], rot: [0, -yaw, -0.45],
        taper: [0.5, 0.6], color: green.clone().multiplyScalar(1.1), pattern: 'leaves', bevel: 0, patternScale: 0.5 });
    }
    b.block({ size: [0.75, 0.6, 0.75], at: [0, 0.3, 0], rot: [0, 0.6, 0], taper: 0.7, color: KIT.bush, pattern: 'leaves', bevel: 0.08 });
    return b.build({ occlusion: 0.35, occlusionHeight: 0.7 });
  }
  canopy(b, [0, 0.82, 0], 0.88, KIT.bush, KIT.bushLight, { cubes: 6, flatten: 0.78, tips: 6 });
  // Accents make bushes (the hiding spots) recognisable at range.
  const accent = variant === 0 ? KIT.berry : KIT.flowerWhite;
  for (let i = 0; i < 9; i++) {
    const a = i * 2.39996 + b.range(-0.2, 0.2);
    const y = b.range(0.55, 1.35);
    const r = 1.02 - Math.abs(y - 0.85) * 0.45;
    b.block({ size: [0.12, 0.12, 0.12], at: [Math.cos(a) * r, y, Math.sin(a) * r], rot: [0, a, 0],
      color: i % 4 === 0 && variant === 2 ? KIT.flowerYellow : accent, bevel: 0, vary: 0.06 });
  }
  return b.build({ occlusion: 0.38, occlusionHeight: 0.8 });
}

/** Grass clump: tapered, leaning blades with a root-to-tip gradient (kept light for wind). */
function grass(): THREE.BufferGeometry {
  const b = kit(0xa11);
  const blades = 7;
  for (let i = 0; i < blades; i++) {
    const angle = i * 2.39996;
    const radius = 0.05 + Math.sqrt(i / blades) * 0.28;
    const h = b.range(0.42, 0.78);
    const lean = b.range(0.08, 0.24);
    b.block({
      size: [b.range(0.13, 0.18), h, 0.035], at: [Math.cos(angle) * radius, h / 2, Math.sin(angle) * radius],
      rot: [0, -angle + Math.PI / 2 + b.range(-0.4, 0.4), 0], taper: [0.25, 1], shear: [0, lean],
      color: lerpColor(KIT.grass, KIT.grassTip, b.range(0.3, 0.8)), bevel: 0, open: true, vary: 0.06,
    });
  }
  return b.build({ occlusion: 0.45, occlusionHeight: 0.6, topLift: 0.3 });
}

/** A tiny meadow patch: stems, leaves and pixel blossoms in the island's accent colours. */
function flowers(): THREE.BufferGeometry {
  const b = kit(0xf10);
  const heads = [KIT.flowerWhite, KIT.flowerYellow, KIT.flowerPink, KIT.flowerWhite, KIT.flowerBlue, KIT.flowerYellow];
  heads.forEach((head, i) => {
    const a = i * 2.39996, r = 0.1 + (i % 3) * 0.17;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    const h = b.range(0.28, 0.5);
    b.block({ size: [0.035, h, 0.035], at: [x, h / 2, z], color: KIT.grass, bevel: 0, open: true });
    b.block({ size: [0.14, 0.03, 0.06], at: [x + 0.06, h * 0.4, z], rot: [0, a, 0.4], color: KIT.leaf, bevel: 0 });
    // Plus-shaped blossom with a contrasting centre.
    b.block({ size: [0.17, 0.05, 0.07], at: [x, h, z], rot: [0, a, 0], color: head, bevel: 0 });
    b.block({ size: [0.07, 0.05, 0.17], at: [x, h, z], rot: [0, a, 0], color: head, bevel: 0 });
    b.block({ size: [0.07, 0.07, 0.07], at: [x, h + 0.02, z], rot: [0, a, 0], color: head === KIT.flowerYellow ? KIT.barkLight : KIT.flowerYellow, bevel: 0 });
  });
  return b.build({ occlusion: 0.3, occlusionHeight: 0.3 });
}

function stump(): THREE.BufferGeometry {
  const b = kit(0xa01);
  roots(b, 0.55, KIT.barkDark, 4, 0.3);
  b.block({ size: [0.62, 0.42, 0.62], at: [0, 0.17, 0], rot: [0, 0.3, 0], taper: 0.92, color: KIT.bark, pattern: 'bark', bevel: 0.05, open: true });
  b.block({ size: [0.54, 0.05, 0.54], at: [0, 0.4, 0], rot: [0, 0.3, 0], color: KIT.cutWood, pattern: 'rings', bevel: 0.02, patternScale: 0.54 });
  b.block({ size: [0.2, 0.18, 0.12], at: [0.12, 0.5, -0.12], rot: [0.2, 0.3, 0.3], color: KIT.cutWood, pattern: 'bark', bevel: 0 });
  return b.build({ occlusion: 0.3, occlusionHeight: 0.3 });
}

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

function barrel(variant: number): THREE.BufferGeometry {
  const b = kit(0xb1 + variant);
  if (variant === 0) {
    // Teal oil drum: a heavily chamfered (octagonal) block with steel rings.
    b.block({ size: [0.74, 0.96, 0.74], at: [0, 0.48, 0], color: KIT.teal, pattern: 'metal', bevel: [0.2, 0.03, 0.2], open: true, patternScale: 0.5 });
    for (const y of [0.22, 0.74]) b.block({ size: [0.78, 0.06, 0.78], at: [0, y, 0], color: KIT.iron, bevel: [0.21, 0.01, 0.21] });
    b.block({ size: [0.14, 0.04, 0.14], at: [0.16, 0.97, 0.1], color: KIT.ironLight, bevel: 0.02 });
    b.block({ size: [0.3, 0.2, 0.02], at: [0, 0.5, 0.372], color: KIT.flowerYellow, bevel: 0 });
  } else {
    // Wooden cask: octagonal staves bulging at the middle, three iron hoops.
    for (const [y, h, taper] of [[0.25, 0.5, 1.1], [0.72, 0.46, 0.9]] as const) {
      b.block({ size: [0.7, h, 0.7], at: [0, y, 0], taper, color: KIT.timber, pattern: 'bark', bevel: [0.19, 0.01, 0.19], open: y < 0.5, patternScale: 0.5 });
    }
    for (const y of [0.12, 0.49, 0.86]) {
      const r = y === 0.49 ? 0.8 : 0.74;
      b.block({ size: [r, 0.05, r], at: [0, y, 0], color: KIT.iron, bevel: [r * 0.27, 0.01, r * 0.27] });
    }
    b.block({ size: [0.58, 0.03, 0.58], at: [0, 0.955, 0], color: KIT.cutWood, pattern: 'rings', bevel: [0.16, 0.005, 0.16], patternScale: 0.58 });
  }
  return b.build({ occlusion: 0.25, occlusionHeight: 0.3 });
}

function torch(): THREE.BufferGeometry {
  const b = kit(0xc1);
  // Stone cairn footing.
  for (let i = 0; i < 5; i++) {
    const a = i * 1.26 + 0.2;
    b.block({ size: [0.32, 0.24, 0.28], at: [Math.cos(a) * 0.24, 0.1, Math.sin(a) * 0.24], rot: [0.1, a, 0.1],
      color: i % 2 ? KIT.stone : KIT.stoneLight, pattern: 'stone', bevel: 0.05 });
  }
  b.block({ size: [0.16, 2.3, 0.16], at: [0, 1.15, 0], rot: [0, 0.3, 0], taper: 0.75, color: KIT.timberDark, pattern: 'bark', bevel: 0.025 });
  for (const y of [0.9, 1.85]) b.block({ size: [0.19, 0.07, 0.19], at: [0, y, 0], rot: [0, 0.3, 0], color: KIT.iron, bevel: 0.02 });
  // Open iron fire basket: corner bars and two rims, embers and flame visible.
  b.block({ size: [0.36, 0.05, 0.36], at: [0, 2.26, 0], color: KIT.iron, bevel: 0.02 });
  for (const [x, z] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    b.block({ size: [0.04, 0.38, 0.04], at: [x * 0.19, 2.45, z * 0.19], rot: [z * 0.18, 0, -x * 0.18], color: KIT.iron, bevel: 0 });
  }
  for (const y of [2.42, 2.62]) {
    for (let k = 0; k < 4; k++) {
      const a = k * Math.PI / 2;
      const r = y > 2.5 ? 0.25 : 0.21;
      b.block({ size: [0.03, 0.03, r * 2], at: [Math.cos(a) * r, y, Math.sin(a) * r], rot: [0, -a, 0], color: KIT.iron, bevel: 0 });
    }
  }
  b.block({ size: [0.3, 0.14, 0.3], at: [0, 2.34, 0], rot: [0, 0.5, 0], color: KIT.timberDark, pattern: 'bark', bevel: 0.02 });
  b.block({ size: [0.24, 0.16, 0.24], at: [0, 2.45, 0], rot: [0, 0.2, 0], color: KIT.ember, glow: true, bevel: 0.03 });
  b.block({ size: [0.14, 0.2, 0.14], at: [0.02, 2.6, -0.01], rot: [0, 0.8, 0], taper: 0.4, color: KIT.lamp, glow: true, bevel: 0 });
  return b.build({ occlusion: 0.25, occlusionHeight: 0.4 });
}

function spawnMarker(): THREE.BufferGeometry {
  const b = kit(0xd1);
  for (let i = 0; i < 6; i++) {
    const a = i * 1.05 + 0.3;
    b.block({ size: [0.36, 0.26, 0.3], at: [Math.cos(a) * 0.32, 0.1, Math.sin(a) * 0.32], rot: [0.1, a, 0.05],
      color: i % 2 ? KIT.stone : KIT.sandstone, pattern: 'stone', bevel: 0.05 });
  }
  b.block({ size: [0.16, 3.3, 0.16], at: [0, 1.65, 0], taper: 0.8, color: KIT.timberDark, pattern: 'bark', bevel: 0.025 });
  b.block({ size: [0.24, 0.24, 0.24], at: [0, 3.36, 0], rot: [0, 0.78, 0], color: KIT.brass, pattern: 'metal', bevel: 0.05 });
  b.block({ size: [1.4, 0.08, 0.08], at: [0.7, 2.98, 0], color: KIT.timber, bevel: 0.015 });
  // Pennant: a blocky swallow-tail banner with a pale stripe.
  b.block({ size: [1.18, 0.62, 0.04], at: [0.7, 2.63, 0], color: KIT.banner, pattern: 'cloth', bevel: 0, patternScale: 0.5 });
  b.block({ size: [0.5, 0.36, 0.04], at: [0.36, 2.16, 0], color: KIT.banner, pattern: 'cloth', bevel: 0, patternScale: 0.5 });
  b.block({ size: [0.5, 0.36, 0.04], at: [1.04, 2.16, 0], color: KIT.banner, pattern: 'cloth', bevel: 0, patternScale: 0.5 });
  b.block({ size: [1.2, 0.1, 0.05], at: [0.7, 2.5, 0], color: KIT.canvas, bevel: 0 });
  return b.build({ occlusion: 0.25, occlusionHeight: 0.4 });
}

// ---------------------------------------------------------------------------
// Shared resources
// ---------------------------------------------------------------------------
const geometryCache = new Map<string, THREE.BufferGeometry>();
const BUILDERS: Record<EnvironmentModelKind, (variant: number) => THREE.BufferGeometry> = {
  tree_pine: pineTree, tree_broadleaf: broadleafTree, tree_palm: palmTree,
  rock_boulder: boulder, rock_slab: slab, rock_cluster: cluster,
  bush, grass, flowers, stump, rock_chips: rockChips,
  barrel, torch, spawn_marker: spawnMarker,
};

/** Kinds that get a coarse distant LOD (the only heavy, numerous models). */
export const LOD_KINDS: ReadonlySet<EnvironmentModelKind> = new Set(['tree_pine', 'tree_broadleaf', 'tree_palm']);

/** lod 0 = full detail, lod 1 = coarse silhouette (no chamfers or ornaments). */
export function environmentGeometry(kind: EnvironmentModelKind, variant = 0, lod = 0): THREE.BufferGeometry {
  const coarse = lod > 0 && LOD_KINDS.has(kind);
  const key = `${kind}:${variant}:${coarse ? 1 : 0}`;
  let geometry = geometryCache.get(key);
  if (!geometry) {
    buildingCoarse = coarse;
    try {
      geometry = BUILDERS[kind](variant);
    } finally {
      buildingCoarse = false;
    }
    geometry.name = `env-${kind}-${variant}${coarse ? '-lod1' : ''}`;
    geometry.userData.assetShared = true;
    geometryCache.set(key, geometry);
  }
  return geometry;
}

/** One shared kit material for the whole environment (kept for API compatibility). */
export function environmentMaterial(_kind: EnvironmentModelKind = 'tree_pine'): THREE.MeshLambertMaterial {
  return kitMaterial();
}

export function createEnvironmentInstances(kind: EnvironmentModelKind, count: number, variant = 0, lod = 0): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(environmentGeometry(kind, variant, lod), environmentMaterial(kind), count);
  mesh.name = `env-${kind}-${variant}${lod ? '-lod1' : ''}`;
  mesh.userData.environmentKind = kind;
  mesh.castShadow = kind !== 'grass' && kind !== 'flowers';
  mesh.receiveShadow = true;
  return mesh;
}

export function createEnvironmentModel(kind: EnvironmentModelKind, variant = 0): THREE.Mesh {
  const mesh = new THREE.Mesh(environmentGeometry(kind, variant), environmentMaterial(kind));
  mesh.name = `env-${kind}`;
  mesh.castShadow = kind !== 'grass' && kind !== 'flowers';
  mesh.receiveShadow = true;
  mesh.userData.environmentModel = kind;
  return mesh;
}

/** Hash of an id: stable per-instance variation. */
function idHash(id: number, salt: number): number {
  let h = Math.imul(id ^ salt, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Subtle deterministic per-instance tint so a forest never looks copy-pasted. */
export function environmentTint(kind: EnvironmentModelKind, id: number, out: THREE.Color): THREE.Color {
  const r = idHash(id, kind.length * 31 + 7);
  const s = idHash(id, kind.length * 17 + 3);
  if (kind.startsWith('rock')) return out.setRGB(0.93 + r * 0.12, 0.93 + r * 0.1, 0.92 + s * 0.09);
  if (kind === 'tree_broadleaf') return out.setRGB(0.9 + s * 0.16, 0.93 + r * 0.12, 0.88 + s * 0.08);
  if (kind === 'tree_pine') return out.setRGB(0.9 + r * 0.12, 0.94 + s * 0.1, 0.94 + r * 0.1);
  if (kind === 'tree_palm') return out.setRGB(0.95 + r * 0.1, 0.96 + s * 0.08, 0.92 + r * 0.06);
  return out.setRGB(0.92 + r * 0.12, 0.95 + s * 0.08, 0.92 + r * 0.08);
}
