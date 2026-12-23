// Landmark points of interest, built from the shared block kit.
//
// Every load-bearing part (legs, decks, parapets, stairs) is authored from the
// same box that the physics uses: the outer faces of the visible timber sit
// exactly on the collider faces, and walk surfaces keep their height and slope.
// Decoration (roof, bracing above head height, lantern, banners, cleats) is
// either out of reach or thinner than a few centimetres.
import * as THREE from 'three';
import type { LandmarkPoi } from '@shared/worldgen';
import { BlockBuilder, KIT, kitMaterial, type BlockSpec, type Vec3 } from './environment-kit';

// ---------------------------------------------------------------------------
// Shared helpers (also used by the wreck and the POI scenery)
// ---------------------------------------------------------------------------

const ONE = new THREE.Vector3(1, 1, 1);
const UP = new THREE.Vector3(0, 1, 0);

function composeMatrix(at: Vec3, rot: Vec3): THREE.Matrix4 {
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rot[0], rot[1], rot[2], 'YXZ'));
  return new THREE.Matrix4().compose(new THREE.Vector3(at[0], at[1], at[2]), q, ONE);
}

/** A placement frame for kit blocks: parts are authored in their own local space. */
export class KitFrame {
  constructor(readonly b: BlockBuilder, readonly matrix = new THREE.Matrix4()) {}

  /** Sub-frame at a local position with an Euler (YXZ) rotation. */
  child(at: Vec3, rot: Vec3 = [0, 0, 0]): KitFrame {
    return new KitFrame(this.b, this.matrix.clone().multiply(composeMatrix(at, rot)));
  }

  /** Local point → builder space. */
  point(p: Vec3): Vec3 {
    const v = new THREE.Vector3(p[0], p[1], p[2]).applyMatrix4(this.matrix);
    return [v.x, v.y, v.z];
  }

  /** Builder-space point → local. */
  local(p: Vec3): Vec3 {
    const v = new THREE.Vector3(p[0], p[1], p[2]).applyMatrix4(this.matrix.clone().invert());
    return [v.x, v.y, v.z];
  }

  block(spec: BlockSpec): this {
    const m = this.matrix.clone().multiply(composeMatrix(spec.at ?? [0, 0, 0], spec.rot ?? [0, 0, 0]));
    const pos = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
    m.decompose(pos, q, s);
    const e = new THREE.Euler().setFromQuaternion(q, 'YXZ');
    this.b.block({ ...spec, at: [pos.x, pos.y, pos.z], rot: [e.x, e.y, e.z] });
    return this;
  }

  /**
   * Beam from a to b (local points). The long axis is the block's local x, so
   * 'planks' grain runs along the beam; `size` is [height, depth] across it.
   */
  beam(from: Vec3, to: Vec3, size: readonly [number, number], spec: Omit<BlockSpec, 'size' | 'at' | 'rot'>, extend = 0): this {
    const a = new THREE.Vector3(...from), c = new THREE.Vector3(...to);
    const x = c.clone().sub(a);
    const length = x.length() + extend * 2;
    x.normalize();
    let z = x.clone().cross(UP);
    if (z.lengthSq() < 1e-6) z = x.clone().cross(new THREE.Vector3(1, 0, 0));
    z.normalize();
    const y = z.clone().cross(x).normalize();
    const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
    const e = new THREE.Euler().setFromQuaternion(q, 'YXZ');
    const mid = a.add(c).multiplyScalar(0.5);
    return this.block({ ...spec, size: [length, size[0], size[1]], at: [mid.x, mid.y, mid.z], rot: [e.x, e.y, e.z] });
  }

  /** A sagging rope (or chain) between two local points. */
  rope(from: Vec3, to: Vec3, sag: number, options: { segments?: number; width?: number; color?: THREE.ColorRepresentation } = {}): this {
    const segments = options.segments ?? 4;
    const width = options.width ?? 0.035;
    let prev: Vec3 = from;
    for (let i = 1; i <= segments; i++) {
      const t = i / segments;
      const next: Vec3 = [
        from[0] + (to[0] - from[0]) * t,
        from[1] + (to[1] - from[1]) * t - 4 * sag * t * (1 - t),
        from[2] + (to[2] - from[2]) * t,
      ];
      this.beam(prev, next, [width, width], { color: options.color ?? KIT.rope, bevel: 0, vary: 0.04 }, width * 0.4);
      prev = next;
    }
    return this;
  }
}

/** 5×7 pixel glyphs for painted and carved lettering (only what the island needs). */
const GLYPHS: Record<string, string[]> = {
  A: ['.###.', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  B: ['####.', '#...#', '#...#', '####.', '#...#', '#...#', '####.'],
  C: ['.###.', '#...#', '#....', '#....', '#....', '#...#', '.###.'],
  D: ['####.', '#...#', '#...#', '#...#', '#...#', '#...#', '####.'],
  E: ['#####', '#....', '#....', '####.', '#....', '#....', '#####'],
  F: ['#####', '#....', '#....', '####.', '#....', '#....', '#....'],
  G: ['.###.', '#...#', '#....', '#.###', '#...#', '#...#', '.###.'],
  H: ['#...#', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  I: ['.###.', '..#..', '..#..', '..#..', '..#..', '..#..', '.###.'],
  K: ['#...#', '#..#.', '#.#..', '##...', '#.#..', '#..#.', '#...#'],
  L: ['#....', '#....', '#....', '#....', '#....', '#....', '#####'],
  N: ['#...#', '##..#', '#.#.#', '#..##', '#...#', '#...#', '#...#'],
  O: ['.###.', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  P: ['####.', '#...#', '#...#', '####.', '#....', '#....', '#....'],
  R: ['####.', '#...#', '#...#', '####.', '#.#..', '#..#.', '#...#'],
  S: ['.####', '#....', '#....', '.###.', '....#', '....#', '####.'],
  T: ['#####', '..#..', '..#..', '..#..', '..#..', '..#..', '..#..'],
  U: ['#...#', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  W: ['#...#', '#...#', '#...#', '#.#.#', '#.#.#', '##.##', '#...#'],
};

/** Width of a pixel-text line in glyph pixels. */
export function pixelTextColumns(text: string): number {
  return Math.max(0, text.length * 6 - 1);
}

/**
 * Raised pixel lettering, centred on the frame origin, reading along +x with
 * the letters standing `depth` proud of the z = 0 plane toward +z.
 */
export function pixelText(frame: KitFrame, text: string, px: number, depth: number, color: THREE.ColorRepresentation): void {
  const cols = pixelTextColumns(text);
  const x0 = -cols * px / 2;
  [...text.toUpperCase()].forEach((char, index) => {
    const glyph = GLYPHS[char];
    if (!glyph) return;
    glyph.forEach((row, r) => {
      let c = 0;
      while (c < row.length) {
        if (row[c] !== '#') { c++; continue; }
        let run = 1;
        while (c + run < row.length && row[c + run] === '#') run++;
        frame.block({
          size: [run * px, px, depth], at: [x0 + (index * 6 + c + run / 2) * px, (3 - r) * px, depth / 2],
          color, bevel: 0, vary: 0.02,
        });
        c += run;
      }
    });
  });
}

/** Darken vertices near the ground line (contact shadow baked into the vertex colours). */
export function groundShade(geometry: THREE.BufferGeometry, groundY: number, height: number, amount: number): void {
  const pos = geometry.getAttribute('position');
  const col = geometry.getAttribute('color');
  for (let i = 0; i < pos.count; i++) {
    const t = THREE.MathUtils.clamp((pos.getY(i) - groundY) / height, 0, 1);
    const k = 1 - amount * (1 - t * t * (3 - 2 * t));
    col.setXYZ(i, col.getX(i) * k, col.getY(i) * k, col.getZ(i) * k);
  }
  col.needsUpdate = true;
}

export function kitMesh(geometry: THREE.BufferGeometry, name: string): THREE.Mesh {
  const mesh = new THREE.Mesh(geometry, kitMaterial());
  mesh.name = name;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

export interface LocalPart {
  name: string;
  x: number; y: number; z: number;
  w: number; h: number; d: number;
  yaw: number; pitch: number;
}

/** POI structures in the landmark's own frame (as authored, before rootYaw). */
export function localStructures(poi: LandmarkPoi): LocalPart[] {
  const c = Math.cos(poi.rootYaw), s = Math.sin(poi.rootYaw);
  return poi.structures.map((p) => {
    const dx = p.x - poi.x, dz = p.z - poi.z;
    return {
      name: p.name,
      x: c * dx - s * dz, z: s * dx + c * dz,
      y: (p.yOffset ?? 0) + p.h / 2,
      w: p.w, h: p.h, d: p.d,
      yaw: p.rotY - poi.rootYaw, pitch: p.rotX ?? 0,
    };
  });
}

/** Frame of a (possibly pitched) part: origin at its centre, axes along its box. */
export function partFrame(f: KitFrame, p: LocalPart): KitFrame {
  return f.child([p.x, p.y, p.z], [p.pitch, p.yaw, 0]);
}

export const MOSS_TOP = { color: KIT.moss, pattern: 'grass' as const, threshold: 0.55 };

const mix = (a: number, b: number, t: number) => new THREE.Color(a).lerp(new THREE.Color(b), t);
const WEATHERED = mix(KIT.plank, KIT.stoneLight, 0.35);
const ROT = Math.PI / 2;

// ---------------------------------------------------------------------------
// Reusable timber pieces
// ---------------------------------------------------------------------------

/**
 * A plank-decked slab exactly filling a deck collider: a dark joist body with
 * individual chamfered boards flush with the top face.
 */
export function deckSlab(f: KitFrame, p: LocalPart, options: { boardsAlongZ?: boolean; board?: number; thickness?: number; split?: boolean; tones?: THREE.ColorRepresentation[] } = {}): void {
  const frame = partFrame(f, p);
  const t = Math.min(options.thickness ?? 0.09, p.h * 0.6);
  const alongZ = options.boardsAlongZ ?? p.d > p.w;
  const across = alongZ ? p.w : p.d;
  const length = alongZ ? p.d : p.w;
  frame.block({ size: [p.w, p.h - t, p.d], at: [0, -t / 2, 0], color: KIT.timberDark, pattern: 'planks', patternScale: 0.75, bevel: 0.03, vary: 0.04 });
  const n = Math.max(1, Math.round(across / (options.board ?? 0.27)));
  const bw = across / n;
  const rng = f.b.rng;
  const tones = options.tones ?? [KIT.plank, KIT.timberLight, WEATHERED, KIT.plank, KIT.timber];
  for (let i = 0; i < n; i++) {
    const offset = -across / 2 + bw * (i + 0.5);
    // Staggered butt joints, like a real deck.
    const cuts = options.split === false || length < 2.4 ? [0, 1] : [0, 0.32 + (i % 3) * 0.17, 1];
    for (let k = 0; k + 1 < cuts.length; k++) {
      const a = -length / 2 + length * cuts[k], c = -length / 2 + length * cuts[k + 1];
      const color = tones[Math.floor(rng() * tones.length)];
      const centre = (a + c) / 2;
      frame.block({
        size: [c - a, t, bw], at: alongZ ? [offset, p.h / 2 - t / 2, centre] : [centre, p.h / 2 - t / 2, offset],
        rot: alongZ ? [0, ROT, 0] : [0, 0, 0], color, pattern: 'planks', bevel: 0.018, vary: 0.07,
      });
    }
  }
}

/**
 * A cleated plank ramp filling a pitched walk-surface collider: two stringers,
 * boards laid across, and 3 cm cleats on the walking face.
 */
export function plankRamp(f: KitFrame, p: LocalPart, options: { cleat?: number; stringer?: number; cleats?: boolean } = {}): KitFrame {
  const frame = partFrame(f, p);
  const L = p.d, W = p.w, T = p.h;
  const s = options.stringer ?? 0.16;
  for (const side of [-1, 1]) {
    frame.block({ size: [L, T, s], at: [side * (W / 2 - s / 2), 0, 0], rot: [0, ROT, 0], color: KIT.timberDark, pattern: 'planks', patternScale: 0.6, bevel: 0.03 });
  }
  const inner = W - s * 2;
  frame.block({ size: [inner, T - 0.07, L], at: [0, -0.035, 0], color: mix(KIT.timberDark, KIT.barkDark, 0.4), bevel: 0, vary: 0.03 });
  frame.block({ size: [inner, 0.07, L], at: [0, T / 2 - 0.035, 0], color: KIT.plank, pattern: 'planks', patternScale: 0.5, bevel: 0, vary: 0.05 });
  if (options.cleats !== false) rampCleats(frame, p, options.cleat ?? 0.38, inner);
  return frame;
}

/** 3 cm cleats across the walking face of a ramp (in the ramp's own frame). */
export function rampCleats(frame: KitFrame, p: LocalPart, step = 0.38, inner = p.w - 0.32): void {
  for (let z = -p.d / 2 + 0.25; z < p.d / 2 - 0.12; z += step) {
    frame.block({ size: [inner - 0.04, 0.03, 0.07], at: [0, p.h / 2 + 0.012, z], color: KIT.timberLight, bevel: 0, vary: 0.08 });
  }
}

/** Vertical post + rail handrail along one edge of a ramp frame (rails stay outside the walk width). */
export function rampHandrail(f: KitFrame, ramp: KitFrame, p: LocalPart, side: number, options: { posts?: number; height?: number; rope?: boolean; from?: number; to?: number } = {}): void {
  const posts = options.posts ?? 4;
  const height = options.height ?? 0.95;
  const x = side * (p.w / 2 + 0.05);
  const from = options.from ?? -p.d / 2 + 0.35, to = options.to ?? p.d / 2 - 0.3;
  const tops: Vec3[] = [];
  for (let i = 0; i < posts; i++) {
    const s = from + (to - from) * (i / (posts - 1));
    const base = f.local(ramp.point([x, p.h / 2, s]));
    const top: Vec3 = [base[0], base[1] + height, base[2]];
    f.beam([base[0], base[1] - 0.22, base[2]], top, [0.075, 0.075], { color: KIT.timberDark, pattern: 'planks', patternScale: 0.4, bevel: 0 });
    tops.push(top);
  }
  for (let i = 1; i < tops.length; i++) {
    const a = tops[i - 1], c = tops[i];
    if (options.rope) f.rope([a[0], a[1] - 0.03, a[2]], [c[0], c[1] - 0.03, c[2]], 0.12, { segments: 3, width: 0.04 });
    else f.beam(a, c, [0.065, 0.075], { color: KIT.timber, pattern: 'planks', patternScale: 0.4, bevel: 0 }, 0.04);
  }
}

/** Small iron lantern hanging at `at` (top of the hanger). */
export function lantern(f: KitFrame, at: Vec3, drop = 0.35, scale = 1): void {
  const [x, y, z] = at;
  const s = scale;
  f.beam([x, y, z], [x, y - drop, z], [0.025, 0.025], { color: KIT.iron, bevel: 0 });
  const top = y - drop;
  f.block({ size: [0.24 * s, 0.08 * s, 0.24 * s], at: [x, top - 0.04 * s, z], taper: 0.5, color: KIT.iron, pattern: 'metal', bevel: 0.015 });
  f.block({ size: [0.16 * s, 0.24 * s, 0.16 * s], at: [x, top - 0.2 * s, z], color: KIT.lamp, glow: true, bevel: 0.02 });
  for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    f.block({ size: [0.03 * s, 0.28 * s, 0.03 * s], at: [x + dx * 0.095 * s, top - 0.2 * s, z + dz * 0.095 * s], color: KIT.iron, bevel: 0 });
  }
  f.block({ size: [0.22 * s, 0.05 * s, 0.22 * s], at: [x, top - 0.345 * s, z], color: KIT.iron, bevel: 0.012 });
}

/** A hanging cloth banner on a wall face: `frame` has +z pointing out of the wall. */
export function banner(frame: KitFrame, width: number, height: number, color: THREE.ColorRepresentation, trim: THREE.ColorRepresentation, emblem: THREE.ColorRepresentation): void {
  const t = 0.025;
  frame.block({ size: [width + 0.12, 0.07, 0.05], at: [0, 0, 0.03], color: KIT.timberDark, bevel: 0.01 });
  const body = height - width * 0.35;
  frame.block({ size: [width, body, t], at: [0, -body / 2 - 0.03, t / 2], color, pattern: 'cloth', patternScale: 0.5, bevel: 0, vary: 0.03 });
  // Swallow tail.
  const tail = width * 0.35;
  for (const side of [-1, 1]) {
    frame.block({ size: [width * 0.42, tail, t], at: [side * width * 0.29, -body - 0.03 - tail / 2, t / 2], color, pattern: 'cloth', patternScale: 0.5, bevel: 0 });
  }
  // Pale band and a diamond emblem.
  frame.block({ size: [width, 0.09, t + 0.006], at: [0, -0.2, t / 2], color: trim, bevel: 0 });
  frame.block({ size: [width * 0.38, width * 0.38, t + 0.01], at: [0, -body * 0.52, t / 2], rot: [0, 0, Math.PI / 4], color: emblem, bevel: 0 });
  frame.block({ size: [width * 0.16, width * 0.16, t + 0.016], at: [0, -body * 0.52, t / 2], rot: [0, 0, Math.PI / 4], color: trim, bevel: 0 });
}

// ---------------------------------------------------------------------------
// Watchtower ("Aussichtsposten")
// ---------------------------------------------------------------------------

function towerLeg(f: KitFrame, p: LocalPart): void {
  const bottom = p.y - p.h / 2;
  f.block({ size: [p.h, p.w, p.d], at: [p.x, p.y, p.z], rot: [0, 0, ROT], color: mix(KIT.timberDark, KIT.timber, 0.3), pattern: 'planks', patternScale: 0.55, bevel: 0.05, vary: 0.04 });
  // Stone footing reaches below the slope so the leg never floats.
  f.block({ size: [p.w + 0.06, 1.3, p.d + 0.06], at: [p.x, bottom - 0.33, p.z], rot: [0, 0.04, 0], color: KIT.stone, pattern: 'stone', bevel: 0.05, top: MOSS_TOP });
  for (const y of [2.35, p.y + p.h / 2 - 0.58]) {
    f.block({ size: [p.w + 0.04, 0.12, p.d + 0.04], at: [p.x, y, p.z], color: KIT.iron, pattern: 'metal', patternScale: 0.4, bevel: 0.015 });
  }
}

/** X-bracing in a vertical plane: `along` is the axis the face runs along. */
function braceFace(f: KitFrame, fixed: number, axis: 'x' | 'z', half: number, low: number, high: number, girt = true): void {
  const pt = (u: number, y: number, out = 0): Vec3 => axis === 'x' ? [u, y, fixed + out] : [fixed + out, y, u];
  const outward = Math.sign(fixed) || 1;
  if (girt) f.beam(pt(-half, low), pt(half, low), [0.2, 0.16], { color: KIT.timber, pattern: 'planks', patternScale: 0.6, bevel: 0.025 });
  f.beam(pt(-half + 0.05, low + 0.1, 0.05 * outward), pt(half - 0.05, high, 0.05 * outward), [0.18, 0.11], { color: KIT.timber, pattern: 'planks', patternScale: 0.6, bevel: 0.02 });
  f.beam(pt(half - 0.05, low + 0.1, -0.05 * outward), pt(-half + 0.05, high, -0.05 * outward), [0.18, 0.11], { color: KIT.timberLight, pattern: 'planks', patternScale: 0.6, bevel: 0.02 });
  // Iron plate where the braces cross.
  const mid = pt(0, (low + 0.1 + high) / 2, 0.11 * outward);
  f.block({ size: axis === 'x' ? [0.2, 0.2, 0.03] : [0.03, 0.2, 0.2], at: mid, rot: axis === 'x' ? [0, 0, Math.PI / 4] : [Math.PI / 4, 0, 0], color: KIT.iron, bevel: 0 });
}

function towerRailing(f: KitFrame, p: LocalPart, deckTop: number): void {
  const top = p.y + p.h / 2;
  const side = Math.sign(p.x) || 1;
  // Kick board and cap rail run the full parapet length.
  f.block({ size: [p.d, 0.14, p.w], at: [p.x, deckTop + 0.07, p.z], rot: [0, ROT, 0], color: KIT.timberDark, pattern: 'planks', patternScale: 0.6, bevel: 0.02 });
  f.block({ size: [p.d, 0.1, p.w], at: [p.x, top - 0.05, p.z], rot: [0, ROT, 0], color: KIT.timberLight, pattern: 'planks', patternScale: 0.6, bevel: 0.025 });
  // Vertical boards between kick board and cap.
  const n = Math.round(p.d / 0.2);
  const bw = p.d / n;
  const boardLow = deckTop + 0.14, boardHigh = top - 0.1;
  for (let i = 0; i < n; i++) {
    const z = p.z - p.d / 2 + bw * (i + 0.5);
    const h = boardHigh - boardLow;
    f.block({ size: [h, p.w - 0.05, bw - 0.012], at: [p.x, boardLow + h / 2, z], rot: [0, 0, ROT],
      color: i % 3 === 0 ? KIT.timberLight : i % 3 === 1 ? KIT.timber : WEATHERED, pattern: 'planks', patternScale: 0.45, bevel: 0, vary: 0.06 });
  }
  // Inner rail and posts (full parapet height, inside the collider).
  f.block({ size: [p.d - 0.1, 0.09, 0.07], at: [p.x - side * (p.w / 2 - 0.035), deckTop + 0.62, p.z], rot: [0, ROT, 0], color: KIT.timberDark, bevel: 0.012 });
  for (const z of [p.z - p.d / 2 + 0.09, p.z, p.z + p.d / 2 - 0.09]) {
    f.block({ size: [p.h, p.w, 0.18], at: [p.x, p.y, z], rot: [0, 0, ROT], color: KIT.timberDark, pattern: 'planks', patternScale: 0.5, bevel: 0.02 });
  }
}

function towerRoof(f: KitFrame, posts: Array<[number, number]>, deckTop: number, eave: number): void {
  // Corner posts rise from the parapets to the eave plates.
  for (const [x, z] of posts) {
    const h = eave - deckTop;
    f.block({ size: [h, 0.2, 0.2], at: [x, deckTop + h / 2, z], rot: [0, 0, ROT], color: KIT.timberDark, pattern: 'planks', patternScale: 0.5, bevel: 0.025 });
  }
  const xs = posts.map(p => p[0]), zs = posts.map(p => p[1]);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minZ = Math.min(...zs), maxZ = Math.max(...zs);
  const plateY = eave + 0.1;
  for (const z of [minZ, maxZ]) f.beam([minX - 0.2, plateY, z], [maxX + 0.2, plateY, z], [0.2, 0.22], { color: KIT.timber, pattern: 'planks', patternScale: 0.6, bevel: 0.025 });
  for (const x of [minX, maxX]) f.beam([x, plateY + 0.02, minZ - 0.2], [x, plateY + 0.02, maxZ + 0.2], [0.2, 0.22], { color: KIT.timber, pattern: 'planks', patternScale: 0.6, bevel: 0.025 });
  // Knee braces under the plates.
  for (const [x, z] of posts) {
    const sx = -Math.sign(x), sz = -Math.sign(z);
    f.beam([x, eave - 0.65, z], [x + sx * 0.6, eave, z], [0.11, 0.11], { color: KIT.timber, bevel: 0.012 });
    f.beam([x, eave - 0.65, z], [x, eave, z + sz * 0.6], [0.11, 0.11], { color: KIT.timber, bevel: 0.012 });
  }
  // Hip rafters (seen from the deck) meeting under the crown.
  const roofBase = plateY + 0.11;
  for (const [x, z] of posts) f.beam([x * 1.12, roofBase, z * 1.12], [0, roofBase + 1.7, 0], [0.13, 0.13], { color: KIT.timberDark, bevel: 0.015 });
  // Stepped shingle roof: each course slopes in, leaving a lit ledge.
  const halfX = (maxX - minX) / 2 + 0.75;
  const tiers = 7;
  let y = roofBase;
  for (let i = 0; i < tiers; i++) {
    const s = (halfX - i * 0.5) * 2;
    const h = i === 0 ? 0.3 : 0.44;
    const color = i === 0 ? mix(KIT.roofRed, KIT.barkDark, 0.3) : i % 2 ? KIT.roofRed : mix(KIT.roofRed, KIT.bannerRed, 0.35);
    f.block({ size: [s, h, s], at: [0, y + h / 2, 0], taper: (s - 0.5) / s, color, pattern: 'shingle', patternScale: 0.55, bevel: 0.05, vary: 0.04 });
    y += h * 0.86;
  }
  // Rafter tails under the eave.
  for (let k = -2; k <= 2; k++) {
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const u = k * (halfX * 0.38);
      const x = dx ? dx * (halfX - 0.25) : u, z = dz ? dz * (halfX - 0.25) : u;
      f.block({ size: dx ? [0.5, 0.1, 0.1] : [0.1, 0.1, 0.5], at: [x, roofBase - 0.03, z], color: KIT.timberDark, bevel: 0, detail: true });
    }
  }
  // Crown cap, brass finial and the pennant pole.
  f.block({ size: [0.9, 0.3, 0.9], at: [0, y + 0.13, 0], taper: 0.7, color: KIT.timberDark, pattern: 'planks', patternScale: 0.5, bevel: 0.04 });
  f.block({ size: [0.26, 0.26, 0.26], at: [0, y + 0.42, 0], rot: [0, Math.PI / 4, 0], color: KIT.brass, pattern: 'metal', patternScale: 0.4, bevel: 0.07 });
  const poleTop = y + 2.75;
  f.beam([0, y + 0.4, 0], [0, poleTop, 0], [0.09, 0.09], { color: KIT.timberDark, bevel: 0.015 });
  f.block({ size: [0.14, 0.14, 0.14], at: [0, poleTop + 0.05, 0], color: KIT.brass, bevel: 0.03 });
  // Swallow-tail pennant streaming along +x.
  const py = poleTop - 0.45;
  f.block({ size: [1.25, 0.66, 0.04], at: [0.68, py, 0], rot: [0, 0, -0.06], color: KIT.bannerRed, pattern: 'cloth', patternScale: 0.5, bevel: 0 });
  f.block({ size: [0.62, 0.27, 0.04], at: [1.55, py + 0.17, 0], rot: [0, 0, -0.14], color: KIT.bannerRed, pattern: 'cloth', patternScale: 0.5, bevel: 0 });
  f.block({ size: [0.62, 0.27, 0.04], at: [1.52, py - 0.2, 0], rot: [0, 0, -0.02], color: KIT.bannerRed, pattern: 'cloth', patternScale: 0.5, bevel: 0 });
  f.block({ size: [1.25, 0.1, 0.05], at: [0.68, py, 0], rot: [0, 0, -0.06], color: KIT.canvas, bevel: 0 });
}

/**
 * The lookout: four squared legs on stone footings with X-bracing above head
 * height, a plank deck with board parapets, a stepped shingle roof, a signal
 * bell, a lantern, banners and a cleated stair. Local frame: authored +Z faces
 * the main stair; the model is placed at the POI with rotation.y = rootYaw.
 */
export function buildWatchtower(poi: LandmarkPoi): THREE.Group {
  const parts = localStructures(poi).filter(p => p.name.startsWith('tower_'));
  const get = (name: string) => parts.find(p => p.name === name);
  const b = new BlockBuilder(0x7a7e5);
  const f = new KitFrame(b);

  const legs = parts.filter(p => p.name.startsWith('tower_post'));
  legs.forEach(p => towerLeg(f, p));
  const decks = parts.filter(p => p.name.startsWith('tower_deck') || p.name === 'tower_stair_landing');
  const deckTop = decks.length ? Math.max(...decks.map(p => p.y + p.h / 2)) : 5.49;
  const deckBottom = decks.length ? Math.min(...decks.map(p => p.y - p.h / 2)) : 5.04;
  for (const p of decks) deckSlab(f, p, { boardsAlongZ: p.name === 'tower_deck_left' || p.name === 'tower_deck_right' });

  // Frame under the deck and bracing above head height (players walk beneath).
  if (legs.length === 4) {
    const lx = Math.max(...legs.map(p => Math.abs(p.x)));
    const lz = Math.max(...legs.map(p => Math.abs(p.z)));
    const deckHalf = Math.max(...decks.map(p => Math.abs(p.x) + p.w / 2), lx + 0.6);
    const beamY = deckBottom - 0.11;
    const beam = { color: KIT.timber, pattern: 'planks' as const, patternScale: 0.6, bevel: 0.025 };
    for (const x of [-lx, lx]) f.beam([x, beamY, -deckHalf], [x, beamY, deckHalf], [0.22, 0.24], beam);
    f.beam([-deckHalf, beamY - 0.02, -lz], [deckHalf, beamY - 0.02, -lz], [0.22, 0.24], beam);
    // Front: the stair rises through the middle, so only short headers.
    for (const side of [-1, 1]) f.beam([side * 1.3, beamY - 0.02, lz], [side * deckHalf, beamY - 0.02, lz], [0.22, 0.24], beam);
    braceFace(f, -lx, 'z', lz, 2.35, beamY - 0.12);
    braceFace(f, lx, 'z', lz, 2.35, beamY - 0.12);
    braceFace(f, -lz, 'x', lx, 2.35, beamY - 0.12);
    for (const side of [-1, 1]) {
      // Front knee braces stay clear of the stair (|x| > 1.3).
      f.beam([side * lx, beamY - 1.0, lz], [side * 1.4, beamY - 0.1, lz], [0.15, 0.12], { color: KIT.timber, bevel: 0.015 });
      // Outriggers carry the deck overhang.
      for (const z of [-lz, lz]) {
        f.beam([side * lx, beamY - 0.75, z], [side * (deckHalf - 0.08), beamY - 0.05, z], [0.13, 0.12], { color: KIT.timberLight, bevel: 0.015 });
      }
    }
  }

  // Board parapets on the two railing colliders; corner posts carry the roof.
  const railings = parts.filter(p => p.name.startsWith('tower_railing'));
  railings.forEach(p => towerRailing(f, p, deckTop));
  const eave = deckTop + 3.3;
  if (railings.length === 2) {
    const corners: Array<[number, number]> = [];
    for (const p of railings) for (const z of [p.z - p.d / 2 + 0.1, p.z + p.d / 2 - 0.1]) corners.push([p.x, z]);
    towerRoof(f, corners, deckTop, eave);
    const rx = Math.max(...railings.map(p => Math.abs(p.x) + p.w / 2));
    const rz = Math.max(...railings.map(p => p.d / 2 - 0.1));
    // Banners hang on the outer parapet faces (2 cm proud).
    for (const p of railings) {
      const side = Math.sign(p.x) || 1;
      banner(f.child([side * (rx + 0.005), deckTop + 1.12, p.z], [0, side * ROT, 0]), 0.95, 2.25,
        side > 0 ? KIT.bannerRed : KIT.teal, KIT.canvas, KIT.banner);
    }
    // Signal lantern under the crown and a bell on the rear plate.
    lantern(f, [0, eave + 0.2, 0], 0.55, 1.35);
    // Corner lanterns on iron brackets, outside the parapets (night beacons).
    for (const side of [-1, 1]) {
      const px = side * (rx - 0.11), y = deckTop + 2.35;
      f.beam([px, y, rz], [side * (rx + 0.28), y, rz], [0.05, 0.05], { color: KIT.iron, bevel: 0 });
      f.beam([px, y - 0.35, rz], [side * (rx + 0.12), y - 0.02, rz], [0.04, 0.04], { color: KIT.iron, bevel: 0 });
      lantern(f, [side * (rx + 0.25), y, rz], 0.12, 1.0);
    }
    const bellZ = -rz;
    f.block({ size: [0.55, 0.1, 0.12], at: [0, eave - 0.06, bellZ], color: KIT.timberDark, bevel: 0.015 });
    f.block({ size: [0.36, 0.38, 0.36], at: [0, eave - 0.34, bellZ], taper: 0.55, color: KIT.brass, pattern: 'metal', patternScale: 0.4, bevel: 0.06 });
    f.block({ size: [0.42, 0.06, 0.42], at: [0, eave - 0.55, bellZ], color: mix(KIT.brass, KIT.rust, 0.3), bevel: 0.03 });
    f.rope([0, eave - 0.56, bellZ], [0.08, eave - 1.05, bellZ + 0.02], 0.02, { segments: 2, width: 0.03 });
    // Name board under the front eave.
    const board = f.child([0, eave - 0.62, rz + 0.13], [0, 0, 0]);
    for (const x of [-0.95, 0.95]) board.beam([x, 0.25, 0], [x, 0.64, -0.02], [0.03, 0.03], { color: KIT.iron, bevel: 0 });
    board.block({ size: [2.5, 0.52, 0.07], at: [0, 0, 0], color: KIT.timberDark, pattern: 'planks', patternScale: 0.5, bevel: 0.02 });
    board.block({ size: [2.36, 0.4, 0.02], at: [0, 0, 0.04], color: mix(KIT.teal, KIT.iron, 0.25), bevel: 0 });
    pixelText(board.child([0, 0, 0.05]), 'AUSSICHT', 0.044, 0.018, KIT.canvas);
  }

  // Main stair: cleated plank ramp with handrails and a short trestle near the foot.
  const stair = get('tower_stair_ramp');
  if (stair) {
    const ramp = plankRamp(f, stair);
    for (const side of [-1, 1]) rampHandrail(f, ramp, stair, side, { posts: 4 });
    for (const s of [stair.d / 2 - 2.2, stair.d / 2 - 0.9]) {
      ramp.block({ size: [stair.w + 0.12, 0.16, 0.2], at: [0, -stair.h / 2 - 0.08, s], color: KIT.timberDark, bevel: 0.02 });
      for (const side of [-1, 1]) {
        const top = f.local(ramp.point([side * 0.72, -stair.h / 2 - 0.16, s]));
        f.beam([top[0], -0.9, top[2]], top, [0.16, 0.16], { color: KIT.timberDark, pattern: 'planks', patternScale: 0.5, bevel: 0.02 });
      }
    }
    const foot = f.local(ramp.point([0, 0, stair.d / 2]));
    f.block({ size: [stair.w + 0.3, 0.5, 0.7], at: [foot[0], foot[1] - 0.22, foot[2] + 0.15], rot: [0, 0.03, 0], color: KIT.stone, pattern: 'stone', bevel: 0.05, top: MOSS_TOP });
  }

  const geometry = b.build({ occlusion: 0, topLift: 0.04 });
  groundShade(geometry, -0.1, 1.0, 0.32);
  geometry.name = 'poi-watchtower-kit';
  const root = new THREE.Group();
  root.name = 'poi-watchtower';
  root.add(kitMesh(geometry, 'poi-watchtower-body'));
  return root;
}
