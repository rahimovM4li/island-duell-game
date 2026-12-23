// Code-built stylised low-poly environment kit.
//
// Every model is a single merged, non-indexed geometry with per-facet vertex
// colours, so a whole forest batch is one instanced draw call and the facets
// read crisply at any distance. Shapes are chunky and slightly toy-like to sit
// next to the blocky player characters; the palette is warm and deliberately
// separated per family (teal firs, yellow-green oaks, fresh palms, warm stone).
// All randomness is seeded: the same model is produced on every client.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32, type Rng } from '@shared/rng';

export type EnvironmentModelKind =
  | 'tree_pine' | 'tree_broadleaf' | 'tree_palm'
  | 'rock_boulder' | 'rock_slab' | 'rock_cluster'
  | 'bush' | 'grass' | 'flowers' | 'stump' | 'rock_chips'
  | 'barrel' | 'torch' | 'spawn_marker';

/** Number of authored silhouettes per family (instances alternate between them). */
export const ENVIRONMENT_VARIANTS: Partial<Record<EnvironmentModelKind, number>> = {
  tree_pine: 2, tree_broadleaf: 2, tree_palm: 2, barrel: 2,
};

const SUN = new THREE.Vector3(0.55, 0.8, 0.35).normalize();
const c = (hex: number) => new THREE.Color(hex);

export const ENV_PALETTE = {
  pineDeep: c(0x1f5442), pineMid: c(0x2c6e50), pineLight: c(0x4b9461), pineTip: c(0x76b56c),
  oakShadow: c(0x4d7a2c), oakMid: c(0x5f9233), oakLight: c(0x8fbf45), oakSun: c(0xb8d35c),
  palmLeaf: c(0x3f8b3a), palmTip: c(0xa8c95a), palmSpine: c(0x2f6a2c),
  barkDark: c(0x6a4630), bark: c(0x84593a), barkLight: c(0xa8774a),
  palmBark: c(0x9d7d55), palmBarkDark: c(0x7b5d3b), coconut: c(0x5e4126),
  rockDark: c(0x6f6a62), rock: c(0x8f897d), rockLight: c(0xb9b1a0), rockWarm: c(0xa59782), moss: c(0x7d9b45),
  bushDark: c(0x3a6d33), bush: c(0x4b8b38), bushLight: c(0x7fb447), berry: c(0xc8423a),
  grassRoot: c(0x3f6f2a), grassMid: c(0x6c9c3a), grassTip: c(0xb7d066),
  cutWood: c(0xdcb57a), cutRing: c(0xb98a52),
  iron: c(0x33393d), ironLight: c(0x58636a), teal: c(0x2f7377), rust: c(0xa44a2e),
  banner: c(0xe5a43a), bannerDark: c(0xb5702a), cloth: c(0xf1e2bf),
} as const;

type FaceColor = (centroid: THREE.Vector3, normal: THREE.Vector3, rng: Rng) => THREE.Color;

interface Part {
  geometry: THREE.BufferGeometry;
  color: FaceColor;
}

const tmpA = new THREE.Vector3();
const tmpB = new THREE.Vector3();
const tmpC = new THREE.Vector3();
const tmpN = new THREE.Vector3();
const tmpCentroid = new THREE.Vector3();
const tmpColor = new THREE.Color();

/** Hash of a quantised position: duplicated vertices of one primitive move together. */
function positionHash(x: number, y: number, z: number, seed: number): number {
  let h = seed ^ 0x9e3779b9;
  for (const v of [x, y, z]) {
    h = Math.imul(h ^ Math.round(v * 1000), 0x85ebca6b);
    h ^= h >>> 13;
  }
  h = Math.imul(h, 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Crack-free organic jitter (applied before the primitive is split into facets). */
function jitter(geometry: THREE.BufferGeometry, amount: number, seed: number, vertical = 1): THREE.BufferGeometry {
  const pos = geometry.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    pos.setXYZ(i,
      x + (positionHash(x, y, z, seed) - 0.5) * 2 * amount,
      y + (positionHash(x, y, z, seed + 1) - 0.5) * 2 * amount * vertical,
      z + (positionHash(x, y, z, seed + 2) - 0.5) * 2 * amount);
  }
  return geometry;
}

function place(
  geometry: THREE.BufferGeometry,
  x = 0, y = 0, z = 0,
  rx = 0, ry = 0, rz = 0,
  sx = 1, sy = sx, sz = sx,
): THREE.BufferGeometry {
  const m = new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')),
    new THREE.Vector3(sx, sy, sz),
  );
  return geometry.applyMatrix4(m);
}

/** Prism/frustum standing on y0. */
function prism(rBottom: number, rTop: number, height: number, sides: number, y0 = 0, rotation = 0): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(rTop, rBottom, height, sides, 1);
  g.rotateY(rotation);
  g.translate(0, y0 + height / 2, 0);
  return g;
}

/** Oriented prism between two points (branches, poles). */
function strut(a: THREE.Vector3, b: THREE.Vector3, rA: number, rB: number, sides: number): THREE.BufferGeometry {
  const length = a.distanceTo(b);
  const g = new THREE.CylinderGeometry(rB, rA, length, sides, 1);
  g.translate(0, length / 2, 0);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
  g.applyQuaternion(q);
  g.translate(a.x, a.y, a.z);
  return g;
}

function blob(radius: number, detail: number, seed: number, rough = 0.16): THREE.BufferGeometry {
  return jitter(new THREE.IcosahedronGeometry(radius, detail), radius * rough, seed);
}

/** Lathe through (radius, y) points; used for drooping fir tiers. */
function lathe(profile: Array<[number, number]>, sides: number, rotation: number): THREE.BufferGeometry {
  return new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), sides, rotation);
}

/** Colour each facet once so faces read as crisp, hand-painted planes. */
function paintFaces(geometry: THREE.BufferGeometry, color: FaceColor, rng: Rng): THREE.BufferGeometry {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  g.deleteAttribute('uv');
  g.deleteAttribute('normal');
  g.computeVertexNormals();
  const pos = g.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i += 3) {
    tmpA.fromBufferAttribute(pos, i);
    tmpB.fromBufferAttribute(pos, i + 1);
    tmpC.fromBufferAttribute(pos, i + 2);
    tmpCentroid.copy(tmpA).add(tmpB).add(tmpC).multiplyScalar(1 / 3);
    tmpN.subVectors(tmpC, tmpB).cross(tmpA.sub(tmpB)).normalize();
    const col = color(tmpCentroid, tmpN, rng);
    for (let k = 0; k < 3; k++) {
      colors[(i + k) * 3] = col.r;
      colors[(i + k) * 3 + 1] = col.g;
      colors[(i + k) * 3 + 2] = col.b;
    }
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return g;
}

function build(parts: Part[], seed: number): THREE.BufferGeometry {
  const rng = mulberry32(seed);
  const painted = parts.map(part => paintFaces(part.geometry, part.color, rng));
  const merged = mergeGeometries(painted);
  if (!merged) throw new Error('Environment model parts could not be merged');
  painted.forEach(g => g.dispose());
  merged.computeBoundingBox();
  merged.computeBoundingSphere();
  merged.userData.assetShared = true;
  return merged;
}

// ---------- colour helpers ----------
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** Height gradient + sun-facing lift + small per-facet variance. */
function foliage(low: THREE.Color, high: THREE.Color, sun: THREE.Color, y0: number, y1: number, variance = 0.05): FaceColor {
  return (p, n, rng) => {
    const t = clamp01((p.y - y0) / (y1 - y0));
    tmpColor.copy(low).lerp(high, t);
    const lit = clamp01(n.dot(SUN));
    tmpColor.lerp(sun, lit * lit * 0.55 * (0.35 + t * 0.65));
    if (n.y < -0.35) tmpColor.multiplyScalar(0.88);
    return tmpColor.multiplyScalar(1 - variance + rng() * variance * 2);
  };
}

function solid(color: THREE.Color, variance = 0.04, topLift = 0.12): FaceColor {
  return (_p, n, rng) => {
    tmpColor.copy(color);
    if (n.y > 0.55) tmpColor.multiplyScalar(1 + topLift);
    return tmpColor.multiplyScalar(1 - variance + rng() * variance * 2);
  };
}

function rockColor(moss: number, y0: number): FaceColor {
  const P = ENV_PALETTE;
  return (p, n, rng) => {
    const up = n.y;
    if (up > 0.55) {
      tmpColor.copy(P.rockLight);
      if (rng() < moss) tmpColor.lerp(P.moss, 0.75);
    } else if (up > 0.05) {
      tmpColor.copy(P.rock).lerp(P.rockWarm, rng() * 0.6);
    } else {
      tmpColor.copy(P.rockDark).lerp(P.rock, rng() * 0.4);
    }
    // Contact darkening at the base.
    tmpColor.multiplyScalar(0.82 + clamp01((p.y - y0) / 0.6) * 0.18);
    return tmpColor.multiplyScalar(0.95 + rng() * 0.1);
  };
}

function barkColor(dark: THREE.Color, light: THREE.Color): FaceColor {
  return (p, n, rng) => {
    tmpColor.copy(dark).lerp(light, clamp01(n.dot(SUN) * 0.8 + 0.2) * 0.7 + rng() * 0.2);
    if (p.y < 0.35) tmpColor.multiplyScalar(0.85);
    return tmpColor;
  };
}

// ---------- trees ----------
function pineTree(variant: number): THREE.BufferGeometry {
  const P = ENV_PALETTE;
  const rng = mulberry32(0x5113 + variant * 97);
  const parts: Part[] = [];
  const trunk = prism(0.34, 0.16, 3.4, 6, 0, rng());
  // Root flare keeps the base planted on slopes.
  const flare = prism(0.46, 0.3, 0.45, 6, -0.12, 0.3);
  parts.push({ geometry: trunk, color: barkColor(P.barkDark, P.barkLight) });
  parts.push({ geometry: flare, color: barkColor(P.barkDark, P.bark) });
  const tiers = variant === 0
    ? [[2.25, 1.35, 2.3], [1.85, 2.55, 2.2], [1.4, 3.7, 2.0], [0.95, 4.75, 1.85], [0.5, 5.75, 1.45]]
    : [[2.05, 1.6, 2.4], [1.6, 2.95, 2.2], [1.15, 4.15, 2.1], [0.68, 5.3, 1.9]];
  const top = tiers[tiers.length - 1][1] + tiers[tiers.length - 1][2];
  tiers.forEach(([radius, base, height], index) => {
    const droop = 0.28 + radius * 0.08;
    // Skirt: under-cut, drooping rim, convex shoulder, sharp tip.
    const tier = lathe([
      [0.001, base + 0.18],
      [radius * 0.55, base + 0.05],
      [radius, base - droop],
      [radius * 0.66, base + height * 0.38],
      [radius * 0.3, base + height * 0.72],
      [0.001, base + height],
    ], 8, index * 0.39 + rng() * 0.3);
    jitter(tier, radius * 0.07, 41 + index + variant * 13, 0.6);
    parts.push({ geometry: tier, color: foliage(P.pineDeep, P.pineLight, P.pineTip, 1.1, top, 0.06) });
  });
  return build(parts, 0x91e + variant);
}

function broadleafTree(variant: number): THREE.BufferGeometry {
  const P = ENV_PALETTE;
  const rng = mulberry32(0xb40a + variant * 31);
  const parts: Part[] = [];
  const bark = barkColor(P.barkDark, P.barkLight);
  parts.push({ geometry: prism(0.36, 0.25, 2.7, 6, 0, 0.2), color: bark });
  parts.push({ geometry: prism(0.52, 0.34, 0.4, 6, -0.1, 0.7), color: bark });
  const fork = new THREE.Vector3(0, 2.6, 0);
  const branchEnds = variant === 0
    ? [new THREE.Vector3(1.05, 3.85, 0.25), new THREE.Vector3(-0.85, 3.95, -0.45), new THREE.Vector3(0.1, 4.3, 0.9)]
    : [new THREE.Vector3(0.95, 4.1, -0.5), new THREE.Vector3(-0.9, 3.7, 0.55)];
  for (const end of branchEnds) parts.push({ geometry: strut(fork, end, 0.22, 0.1, 5), color: bark });
  const lobes: Array<[number, number, number, number, number]> = variant === 0
    ? [[0, 4.75, 0, 1.75, 1], [1.35, 4.15, 0.35, 1.3, 0], [-1.25, 4.25, -0.45, 1.35, 0],
      [0.25, 4.05, 1.3, 1.2, 0], [-0.3, 3.95, -1.25, 1.15, 0], [0.5, 5.55, -0.3, 1.05, 0]]
    : [[0.1, 4.55, 0, 1.65, 1], [1.3, 4.25, -0.6, 1.3, 0], [-1.2, 4.0, 0.6, 1.3, 0],
      [-0.2, 5.4, 0.35, 1.15, 0], [0.4, 3.85, 1.0, 1.0, 0]];
  const top = 6.3;
  lobes.forEach(([x, y, z, r, detail], index) => {
    const lobe = blob(r, detail, 0x77 + index * 7 + variant * 101, detail ? 0.1 : 0.18);
    place(lobe, x, y, z, rng() * 0.5, rng() * Math.PI, 0, 1, 0.82, 1);
    parts.push({ geometry: lobe, color: foliage(P.oakShadow, P.oakLight, P.oakSun, 2.9, top, 0.05) });
  });
  return build(parts, 0xb1 + variant);
}

function palmTree(variant: number): THREE.BufferGeometry {
  const P = ENV_PALETTE;
  const parts: Part[] = [];
  const segments = 8;
  const height = variant === 0 ? 5.6 : 5.0;
  const lean = variant === 0 ? 1.05 : -0.8;
  const point = (t: number) => new THREE.Vector3(lean * t * t, height * t, lean * 0.25 * t * t);
  for (let i = 0; i < segments; i++) {
    const a = point(i / segments), b = point((i + 1) / segments);
    const r = 0.3 - (i / segments) * 0.11;
    // Each ring flares at its base: the classic stacked palm-trunk read.
    const ring = strut(a, b, r * 1.12, r * 0.86, 6);
    const tone = i % 2 === 0 ? P.palmBark : P.palmBarkDark;
    parts.push({ geometry: ring, color: barkColor(tone.clone().multiplyScalar(0.85), tone) });
  }
  const crown = point(1);
  parts.push({ geometry: place(blob(0.32, 0, 9), crown.x, crown.y + 0.05, crown.z), color: solid(P.palmBarkDark) });
  for (let i = 0; i < 3; i++) {
    const a = i * 2.1 + 0.4;
    parts.push({
      geometry: place(blob(0.2, 0, 20 + i, 0.08), crown.x + Math.cos(a) * 0.3, crown.y - 0.2, crown.z + Math.sin(a) * 0.3),
      color: solid(P.coconut, 0.06, 0.25),
    });
  }
  const fronds = 8;
  for (let f = 0; f < fronds; f++) {
    const yaw = (f / fronds) * Math.PI * 2 + variant * 0.2;
    const length = 2.7 + (f % 3) * 0.25;
    const lift = f % 2 === 0 ? 0.55 : 0.2;
    const pos: number[] = [];
    const steps = 4;
    const spine: THREE.Vector3[] = [];
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      spine.push(new THREE.Vector3(t * length, lift * Math.sin(t * Math.PI * 0.7) - 1.7 * t * t, 0));
    }
    for (let s = 0; s < steps; s++) {
      const t0 = s / steps, t1 = (s + 1) / steps;
      const w0 = 0.55 * Math.sin(Math.min(1, t0 * 1.25) * Math.PI) + 0.06, w1 = 0.55 * Math.sin(Math.min(1, t1 * 1.25) * Math.PI) * (s === steps - 1 ? 0 : 1) + 0.04;
      const a = spine[s], b = spine[s + 1];
      // V-folded leaf: raised spine, edges dropping to each side.
      for (const side of [-1, 1]) {
        const ea = new THREE.Vector3(a.x, a.y - w0 * 0.35, side * w0);
        const eb = new THREE.Vector3(b.x, b.y - w1 * 0.35, side * w1);
        const quad = side > 0 ? [a, ea, eb, a, eb, b] : [a, eb, ea, a, b, eb];
        for (const v of quad) pos.push(v.x, v.y, v.z);
        // Back face so a single-sided material still shows the underside.
        const back = side > 0 ? [a, eb, ea, a, b, eb] : [a, ea, eb, a, eb, b];
        for (const v of back) pos.push(v.x, v.y - 0.02, v.z);
      }
    }
    const frond = new THREE.BufferGeometry();
    frond.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    place(frond, crown.x, crown.y, crown.z, 0, yaw, 0);
    parts.push({
      geometry: frond,
      color: (p, n, rng) => {
        const d = Math.hypot(p.x - crown.x, p.z - crown.z) / length;
        tmpColor.copy(P.palmSpine).lerp(P.palmLeaf, clamp01(d * 2)).lerp(P.palmTip, clamp01(d - 0.45) * 1.4);
        if (n.y < 0) tmpColor.multiplyScalar(0.72);
        else tmpColor.lerp(P.palmTip, clamp01(n.dot(SUN)) * 0.25);
        return tmpColor.multiplyScalar(0.95 + rng() * 0.1);
      },
    });
  }
  return build(parts, 0xa1 + variant);
}

// ---------- rocks ----------
function boulder(): THREE.BufferGeometry {
  const main = blob(1, 0, 0x501, 0.2);
  place(main, 0, 0.55, 0, 0.2, 0.4, 0.1, 1.25, 0.82, 1.0);
  const side = blob(0.55, 0, 0x502, 0.22);
  place(side, 0.95, 0.24, 0.45, 0.4, 1.1, 0.3, 1, 0.75, 1);
  const pebble = blob(0.28, 0, 0x503, 0.2);
  place(pebble, -1.05, 0.1, -0.35, 0, 0.7, 0, 1, 0.7, 1);
  return build([
    { geometry: main, color: rockColor(0.45, -0.1) },
    { geometry: side, color: rockColor(0.2, -0.1) },
    { geometry: pebble, color: rockColor(0, -0.1) },
  ], 0x5a);
}

function slab(): THREE.BufferGeometry {
  // Stratified sandstone shelf: stacked, offset, slightly tilted plates.
  const layers: Array<[number, number, number, number, number, number]> = [
    [1.15, 0.42, -0.05, 0, 0, 0.1],
    [0.98, 0.36, 0.37, 0.1, -0.08, 0.5],
    [0.72, 0.32, 0.7, -0.12, 0.1, 1.05],
  ];
  const parts: Part[] = layers.map(([r, h, y, x, z, rot], index) => {
    const g = prism(r, r * 0.9, h, 7, y, rot);
    jitter(g, 0.07, 0x600 + index, 0.5);
    place(g, x, 0, z, (index - 1) * 0.04, 0, (index % 2 ? 1 : -1) * 0.05, 1, 1, 0.78);
    return {
      geometry: g,
      color: (p, n, rng) => {
        const base = index % 2 === 0 ? ENV_PALETTE.rockWarm : ENV_PALETTE.rock;
        if (n.y > 0.6) tmpColor.copy(ENV_PALETTE.rockLight).lerp(ENV_PALETTE.moss, index === 2 && rng() < 0.4 ? 0.6 : 0);
        else tmpColor.copy(base).multiplyScalar(0.88 + clamp01(n.dot(SUN)) * 0.12);
        if (n.y < -0.3) tmpColor.multiplyScalar(0.7);
        return tmpColor.multiplyScalar(0.95 + rng() * 0.1);
      },
    };
  });
  return build(parts, 0x6a);
}

function cluster(): THREE.BufferGeometry {
  const spire = blob(0.7, 0, 0x701, 0.22);
  place(spire, -0.15, 0.62, 0, 0.12, 0.3, 0.14, 1, 1.35, 0.85);
  const mid = blob(0.6, 0, 0x702, 0.2);
  place(mid, 0.75, 0.32, 0.35, 0, 1.2, 0.2, 1.1, 0.8, 1);
  const low = blob(0.5, 0, 0x703, 0.2);
  place(low, -0.55, 0.2, 0.7, 0.3, 2, 0, 1.2, 0.6, 1);
  const chip = blob(0.3, 0, 0x704, 0.2);
  place(chip, 0.4, 0.12, -0.75, 0, 0.5, 0, 1, 0.7, 1);
  return build([
    { geometry: spire, color: rockColor(0.3, -0.1) },
    { geometry: mid, color: rockColor(0.35, -0.1) },
    { geometry: low, color: rockColor(0.1, -0.1) },
    { geometry: chip, color: rockColor(0, -0.1) },
  ], 0x7a);
}

function rockChips(): THREE.BufferGeometry {
  const parts: Part[] = [];
  const spots: Array<[number, number, number]> = [[0, 0, 0.3], [0.42, 0.18, 0.2], [-0.35, 0.25, 0.22], [0.1, -0.4, 0.17], [-0.2, -0.2, 0.12]];
  spots.forEach(([x, z, r], i) => {
    parts.push({ geometry: place(blob(r, 0, 0x800 + i, 0.25), x, r * 0.45, z, i, i * 1.3, 0, 1, 0.7, 1), color: rockColor(0, -0.05) });
  });
  return build(parts, 0x8a);
}

// ---------- undergrowth ----------
function bush(): THREE.BufferGeometry {
  const P = ENV_PALETTE;
  const parts: Part[] = [];
  const lobes: Array<[number, number, number, number, number]> = [
    [0, 0.95, 0, 0.82, 0], [0.62, 0.62, 0.2, 0.6, 0], [-0.6, 0.6, -0.15, 0.62, 0],
    [0.12, 0.58, 0.62, 0.55, 0], [-0.1, 0.6, -0.62, 0.55, 0], [0.3, 1.38, -0.15, 0.42, 0],
  ];
  lobes.forEach(([x, y, z, r, detail], i) => {
    parts.push({
      geometry: place(blob(r, detail, 0x900 + i, detail ? 0.1 : 0.17), x, y, z, i * 0.4, i * 1.1, 0, 1, 0.88, 1),
      color: foliage(P.bushDark, P.bushLight, P.oakSun, 0.15, 1.75, 0.06),
    });
  });
  // Clusters of berries make bushes (the hiding spots) recognisable at range.
  const rng = mulberry32(0x9b);
  for (let i = 0; i < 7; i++) {
    const a = i * 2.39996 + rng() * 0.3;
    const y = 0.55 + rng() * 0.85;
    const r = Math.sqrt(Math.max(0, 0.82 * 0.82 - (y - 0.95) ** 2)) * 0.95 + 0.25;
    parts.push({
      geometry: place(new THREE.OctahedronGeometry(0.05, 0), Math.cos(a) * r, y, Math.sin(a) * r),
      color: solid(P.berry, 0.08, 0.2),
    });
  }
  return build(parts, 0x9a);
}

/** Grass blades use a vertical colour gradient (root → sunlit tip) and stay smooth-shaded for wind. */
function grass(): THREE.BufferGeometry {
  const P = ENV_PALETTE;
  const positions: number[] = [];
  const colors: number[] = [];
  const rng = mulberry32(0xa11);
  const blades = 9;
  for (let i = 0; i < blades; i++) {
    const angle = i * 2.39996;
    const radius = 0.05 + Math.sqrt(i / blades) * 0.32;
    const cx = Math.cos(angle) * radius, cz = Math.sin(angle) * radius;
    const facing = angle + Math.PI / 2 + (rng() - 0.5) * 0.8;
    const width = 0.07 + rng() * 0.04;
    const height = 0.55 + rng() * 0.5;
    const lean = 0.12 + rng() * 0.2;
    const fx = Math.cos(facing) * width, fz = Math.sin(facing) * width;
    const ox = Math.cos(angle) * lean, oz = Math.sin(angle) * lean;
    const root: [number, number, number][] = [[cx - fx, 0, cz - fz], [cx + fx, 0, cz + fz]];
    const mid: [number, number, number][] = [
      [cx - fx * 0.7 + ox * 0.35, height * 0.5, cz - fz * 0.7 + oz * 0.35],
      [cx + fx * 0.7 + ox * 0.35, height * 0.5, cz + fz * 0.7 + oz * 0.35],
    ];
    const tip: [number, number, number] = [cx + ox, height, cz + oz];
    // Both windings: blades are lit from either side without a double-sided
    // material flipping the (upward-biased) normals into darkness.
    const front = [root[0], root[1], mid[1], root[0], mid[1], mid[0], mid[0], mid[1], tip];
    const tris = [...front, ...[root[1], root[0], mid[1], mid[1], root[0], mid[0], mid[1], mid[0], tip]];
    const tint = 0.92 + rng() * 0.16;
    for (const v of tris) {
      positions.push(...v);
      const t = v[1] / 1.05;
      tmpColor.copy(P.grassRoot).lerp(P.grassMid, clamp01(t * 1.8)).lerp(P.grassTip, clamp01(t * 1.6 - 0.6));
      tmpColor.multiplyScalar(tint);
      colors.push(tmpColor.r, tmpColor.g, tmpColor.b);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  g.computeVertexNormals();
  // Upward-biased normals: blades read lit from every side instead of black.
  const normals = g.attributes.normal;
  for (let i = 0; i < normals.count; i++) {
    tmpN.fromBufferAttribute(normals, i);
    tmpN.y = Math.abs(tmpN.y) + 0.9;
    tmpN.normalize();
    normals.setXYZ(i, tmpN.x, tmpN.y, tmpN.z);
  }
  g.computeBoundingSphere();
  g.userData.assetShared = true;
  return g;
}

/** A tiny mixed meadow patch: stems + chunky petals in the island's accent colours. */
function flowers(): THREE.BufferGeometry {
  const P = ENV_PALETTE;
  const parts: Part[] = [];
  const heads = [c(0xf4ecd2), c(0xf2c53d), c(0xf4ecd2), c(0xe77a8f), c(0xf2c53d), c(0x9d8ce0)];
  const rng = mulberry32(0xf10);
  heads.forEach((head, i) => {
    const a = i * 2.39996, r = 0.1 + (i % 3) * 0.16;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    const h = 0.28 + rng() * 0.22;
    parts.push({ geometry: strut(new THREE.Vector3(x, 0, z), new THREE.Vector3(x + 0.03, h, z), 0.018, 0.012, 3), color: solid(P.grassMid, 0.05, 0) });
    // Flattened octahedron: an 8-facet chunky blossom.
    const petal = new THREE.OctahedronGeometry(0.085, 0);
    parts.push({ geometry: place(petal, x + 0.03, h + 0.01, z, 0.2, rng() * 3, 0.15, 1, 0.4, 1), color: solid(head, 0.04, 0.05) });
  });
  return build(parts, 0xf1);
}

function stump(): THREE.BufferGeometry {
  const P = ENV_PALETTE;
  const parts: Part[] = [];
  const body = prism(0.42, 0.34, 0.4, 7, 0, 0.2);
  jitter(body, 0.03, 0xa01, 0.3);
  parts.push({
    geometry: body,
    color: (p, n, rng) => (n.y > 0.7
      ? tmpColor.copy(P.cutWood).lerp(P.cutRing, rng() * 0.5)
      : tmpColor.copy(P.bark).lerp(P.barkLight, rng() * 0.4)),
  });
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 2 + 0.4;
    parts.push({
      geometry: strut(new THREE.Vector3(Math.cos(a) * 0.25, 0.18, Math.sin(a) * 0.25),
        new THREE.Vector3(Math.cos(a) * 0.62, -0.04, Math.sin(a) * 0.62), 0.11, 0.04, 4),
      color: barkColor(P.barkDark, P.bark),
    });
  }
  return build(parts, 0xa1);
}

// ---------- props ----------
function barrel(variant: number): THREE.BufferGeometry {
  const P = ENV_PALETTE;
  const paint = variant === 0 ? P.teal : P.rust;
  const parts: Part[] = [];
  parts.push({ geometry: lathe([[0.001, 0], [0.33, 0], [0.38, 0.22], [0.39, 0.48], [0.38, 0.74], [0.33, 0.96], [0.001, 0.96]], 10, 0), color: (p, n, rng) => {
    if (n.y > 0.7) return tmpColor.copy(P.ironLight).multiplyScalar(0.9 + rng() * 0.15);
    tmpColor.copy(paint).multiplyScalar(0.85 + clamp01(n.dot(SUN)) * 0.25);
    if (rng() < 0.12) tmpColor.lerp(P.rust, 0.6);
    return tmpColor;
  } });
  for (const y of [0.2, 0.74]) parts.push({ geometry: prism(0.405, 0.405, 0.06, 10, y), color: solid(P.iron, 0.05, 0.2) });
  return build(parts, 0xb1 + variant);
}

function torch(): THREE.BufferGeometry {
  const P = ENV_PALETTE;
  const parts: Part[] = [];
  parts.push({ geometry: prism(0.1, 0.065, 2.3, 6, 0, 0.3), color: barkColor(P.barkDark, P.barkLight) });
  for (const y of [0.9, 1.9]) parts.push({ geometry: prism(0.095, 0.095, 0.07, 6, y), color: solid(P.iron, 0.04, 0.2) });
  // Iron fire basket the night flames sit in.
  parts.push({ geometry: lathe([[0.06, 2.22], [0.2, 2.3], [0.24, 2.58], [0.2, 2.6], [0.17, 2.33], [0.04, 2.28]], 8, 0), color: solid(P.iron, 0.06, 0.3) });
  parts.push({ geometry: place(blob(0.16, 0, 0xc01, 0.2), 0, 2.42, 0, 0, 0, 0, 1, 0.6, 1), color: solid(c(0x4a3020), 0.1, 0) });
  // Cairn footing.
  for (let i = 0; i < 4; i++) {
    const a = i * 1.7;
    parts.push({ geometry: place(blob(0.2, 0, 0xc10 + i, 0.25), Math.cos(a) * 0.22, 0.08, Math.sin(a) * 0.22, 0, a, 0, 1, 0.65, 1), color: rockColor(0.2, -0.1) });
  }
  return build(parts, 0xc1);
}

function spawnMarker(): THREE.BufferGeometry {
  const P = ENV_PALETTE;
  const parts: Part[] = [];
  parts.push({ geometry: prism(0.09, 0.065, 3.2, 6, 0), color: barkColor(P.barkDark, P.barkLight) });
  parts.push({ geometry: place(blob(0.13, 0, 0xd01, 0.1), 0, 3.25, 0), color: solid(P.banner, 0.03, 0.1) });
  parts.push({ geometry: strut(new THREE.Vector3(0, 2.95, 0), new THREE.Vector3(1.3, 2.95, 0), 0.035, 0.035, 4), color: barkColor(P.barkDark, P.bark) });
  // Swallow-tail banner with a pale chevron, two-sided via thickness.
  const banner = new THREE.Shape();
  banner.moveTo(0, 0); banner.lineTo(1.2, 0); banner.lineTo(1.2, -0.95); banner.lineTo(0.6, -0.68); banner.lineTo(0, -0.95); banner.closePath();
  const cloth = new THREE.ExtrudeGeometry(banner, { depth: 0.035, bevelEnabled: false });
  place(cloth, 0.08, 2.92, -0.0175);
  parts.push({ geometry: cloth, color: (p, n, rng) => tmpColor.copy(p.y > 2.5 ? P.banner : P.bannerDark).multiplyScalar(0.95 + rng() * 0.08) });
  const chevron = new THREE.Shape();
  chevron.moveTo(0.25, -0.22); chevron.lineTo(0.95, -0.22); chevron.lineTo(0.6, -0.48); chevron.closePath();
  const mark = new THREE.ExtrudeGeometry(chevron, { depth: 0.05, bevelEnabled: false });
  place(mark, 0.08, 2.92, -0.025);
  parts.push({ geometry: mark, color: solid(P.cloth, 0.02, 0) });
  for (let i = 0; i < 5; i++) {
    const a = i * 1.26 + 0.3;
    parts.push({ geometry: place(blob(0.24, 0, 0xd10 + i, 0.25), Math.cos(a) * 0.3, 0.1, Math.sin(a) * 0.3, 0, a, 0, 1, 0.6, 1), color: rockColor(0.25, -0.1) });
  }
  return build(parts, 0xd1);
}

// ---------- shared resources ----------
const geometryCache = new Map<string, THREE.BufferGeometry>();
const BUILDERS: Record<EnvironmentModelKind, (variant: number) => THREE.BufferGeometry> = {
  tree_pine: pineTree, tree_broadleaf: broadleafTree, tree_palm: palmTree,
  rock_boulder: boulder, rock_slab: slab, rock_cluster: cluster,
  bush, grass, flowers, stump, rock_chips: rockChips,
  barrel, torch, spawn_marker: spawnMarker,
};

export function environmentGeometry(kind: EnvironmentModelKind, variant = 0): THREE.BufferGeometry {
  const key = `${kind}:${variant}`;
  let geometry = geometryCache.get(key);
  if (!geometry) {
    geometry = BUILDERS[kind](variant);
    geometry.name = `env-${kind}-${variant}`;
    geometryCache.set(key, geometry);
  }
  return geometry;
}

let facetMaterial: THREE.MeshLambertMaterial | null = null;
let bladeMaterial: THREE.MeshLambertMaterial | null = null;

/** One flat-shaded vertex-colour material for the whole kit (shared across matches). */
export function environmentMaterial(kind: EnvironmentModelKind = 'tree_pine'): THREE.MeshLambertMaterial {
  if (kind === 'grass') {
    bladeMaterial ??= new THREE.MeshLambertMaterial({ name: 'env-grass', vertexColors: true });
    bladeMaterial.userData.assetShared = true;
    return bladeMaterial;
  }
  facetMaterial ??= new THREE.MeshLambertMaterial({ name: 'env-facets', vertexColors: true, flatShading: true });
  facetMaterial.userData.assetShared = true;
  return facetMaterial;
}

export function createEnvironmentInstances(kind: EnvironmentModelKind, count: number, variant = 0): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(environmentGeometry(kind, variant), environmentMaterial(kind), count);
  mesh.name = `env-${kind}-${variant}`;
  mesh.userData.environmentKind = kind;
  mesh.castShadow = kind !== 'grass' && kind !== 'flowers';
  mesh.receiveShadow = true;
  return mesh;
}

export function createEnvironmentModel(kind: EnvironmentModelKind, variant = 0): THREE.Mesh {
  const mesh = new THREE.Mesh(environmentGeometry(kind, variant), environmentMaterial(kind));
  mesh.name = `env-${kind}`;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.userData.environmentModel = kind;
  return mesh;
}

/** Subtle deterministic per-instance tint so a forest never looks copy-pasted. */
export function environmentTint(kind: EnvironmentModelKind, id: number, out: THREE.Color): THREE.Color {
  const r = positionHash(id, kind.length, 0, 0x7117);
  const s = positionHash(id, kind.length, 1, 0x7118);
  if (kind.startsWith('rock')) return out.setRGB(0.94 + r * 0.1, 0.94 + r * 0.09, 0.93 + s * 0.08);
  if (kind === 'tree_broadleaf') {
    // A few warm, sun-bleached canopies give the forest rhythm.
    if (r > 0.86) return out.setRGB(1.18, 1.02, 0.62);
    return out.setRGB(0.9 + s * 0.14, 0.94 + r * 0.1, 0.88 + s * 0.08);
  }
  if (kind === 'tree_pine') return out.setRGB(0.9 + r * 0.12, 0.95 + s * 0.08, 0.95 + r * 0.1);
  return out.setRGB(0.92 + r * 0.12, 0.95 + s * 0.08, 0.92 + r * 0.08);
}
