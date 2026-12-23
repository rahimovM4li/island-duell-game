// The central plaza ("Sun Court"), built from the shared block kit.
//
// A sun-bleached sandstone ruin: a brick-paved inner court around a carved
// ring and a fire brazier, four slab processional paths out to the gates, and
// four quarters with their own story (sandy training yard, raised daises,
// supply depot under canvas, overgrown ruin). Every solid is generated from
// its gameplay proxy in `gen.centralStructures`: the visible outer box equals
// the collider (detail stays within a few centimetres), walk surfaces sit at
// the collider top and ramps share its slope. Purely visual dressing (floor,
// moss, grass, banners, rubble) stays flat, thin or tiny.
//
// Everything merges into two meshes with the shared kit material: the floor
// (receives shadows only) and the structures (cast + receive).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RUINS_FLOOR_HEIGHT } from '@shared/terrain';
import type { CentralStructure, WorldGen } from '@shared/worldgen';
import { BlockBuilder, KIT, kitMaterial, type BlockSpec, type KitPattern, type Vec3 } from './environment-kit';

type V3 = [number, number, number];
type Color = THREE.ColorRepresentation;

const FLOOR_Y = RUINS_FLOOR_HEIGHT;
/** Plaza paving sits 1.5 cm above the (flat) terrain walk level. */
const FLOOR_TOP = FLOOR_Y + 0.015;
const PLAZA_RADIUS = 17.45;

export const MOSS = { color: KIT.moss, pattern: 'grass' as const, threshold: 0.5 };
export const mix = (a: Color, b: Color, t: number): THREE.Color => new THREE.Color(a).lerp(new THREE.Color(b), t);
const MOSS_TONE = mix(KIT.moss, KIT.leafDeep, 0.5);

export function hashName(name: string): number {
  let h = 2166136261;
  for (let i = 0; i < name.length; i++) { h ^= name.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

/** Clumpy moss cushion on a top face (y = top): overlapping blobs, optional drips over one long edge. */
export function mossPad(k: KitPiece, x: number, top: number, z: number, w: number, d: number, lip: 1 | -1 | 0 = 0): void {
  const blobs = w * d > 0.25 ? 3 : 2;
  for (let i = 0; i < blobs; i++) {
    const sw = w * k.range(0.32, 0.6), sd = d * k.range(0.45, 0.85), h = k.range(0.03, 0.075);
    const c = mix(MOSS_TONE, i % 2 ? KIT.moss : KIT.leafDeep, k.range(0.0, 0.3));
    k.block({ size: [sw, h, sd], at: [x + k.range(-0.5, 0.5) * (w - sw), top + h / 2 - 0.012, z + k.range(-0.5, 0.5) * (d - sd)],
      rot: [0, k.range(-0.5, 0.5), 0], taper: 0.72, color: c, pattern: 'leaves', patternScale: 0.45, bevel: 0, open: true, vary: 0.06 });
  }
  if (lip) for (let i = 0; i < 1; i++) {
    const dw = k.range(0.1, 0.24), dh = k.range(0.08, 0.22);
    k.block({ size: [dw, dh, 0.025], at: [x + k.range(-0.4, 0.4) * w, top - dh / 2 + 0.01, z + lip * (d / 2 + 0.06)], taper: [0.6, 1],
      color: mix(MOSS_TONE, KIT.leafDeep, 0.3), pattern: 'leaves', patternScale: 0.45, bevel: 0 });
  }
}

// ---------------------------------------------------------------------------
// Kit helpers: polygons/prisms with proper pattern coordinates, and batching
// ---------------------------------------------------------------------------

interface UvFix {
  start: number; end: number; mode: 'planar' | 'side'; scale: number;
  ox: number; oz: number; tx: number; tz: number; u0: number; y0: number;
}

/** BlockBuilder plus convex polygons and prisms (round plinths, floor discs). */
export class KitPiece {
  readonly b: BlockBuilder;
  private fixes: UvFix[] = [];
  constructor(seed: number) { this.b = new BlockBuilder(seed); }
  range(a: number, b: number): number { return this.b.range(a, b); }
  chance(p: number): boolean { return this.b.rng() < p; }
  block(spec: BlockSpec): this { this.b.block(spec); return this; }

  /** Convex planar polygon facing `facing`; pattern projected onto world x/z ('planar') by default. */
  poly(points: V3[], color: Color, pattern: KitPattern, facing: V3, vary = 0.05, scale = 1): this {
    const p = points.map(q => new THREE.Vector3(...q));
    const n = p[1].clone().sub(p[0]).cross(p[2].clone().sub(p[0]));
    const ordered = n.dot(new THREE.Vector3(...facing)) < 0 ? [...points].reverse() : points;
    const tris: Vec3[] = [];
    for (let i = 1; i + 1 < ordered.length; i++) tris.push(ordered[0], ordered[i], ordered[i + 1]);
    const start = this.b.vertexCount;
    this.b.triangles(tris, color, pattern, vary);
    if (Math.abs(facing[1]) > 0.7) this.fixes.push({ start, end: this.b.vertexCount, mode: 'planar', scale, ox: 0, oz: 0, tx: 0, tz: 0, u0: 0, y0: 0 });
    return this;
  }

  /**
   * Polygonal prism standing on `at` (bottom centre). `r` is the mean radius:
   * flats and corners deviate equally, so it matches a cylinder collider to
   * about a centimetre with 24 sides.
   */
  prism(o: {
    at: V3; r: number; h: number; sides: number; rTop?: number; phase?: number;
    color: Color; pattern?: KitPattern; scale?: number; vary?: number;
    top?: { color: Color; pattern?: KitPattern; scale?: number } | false; bottom?: boolean;
  }): this {
    const fit = 2 / (1 + Math.cos(Math.PI / o.sides));
    const R0 = o.r * fit, R1 = (o.rTop ?? o.r) * fit;
    const [cx, y0, cz] = o.at, y1 = y0 + o.h;
    const pattern = o.pattern ?? 'none', scale = o.scale ?? 1;
    const ring = (R: number, y: number) => Array.from({ length: o.sides }, (_, i) => {
      const a = (o.phase ?? 0) + i / o.sides * Math.PI * 2;
      return [cx + Math.cos(a) * R, y, cz + Math.sin(a) * R] as V3;
    });
    const lo = ring(R0, y0), hi = ring(R1, y1);
    const chord = 2 * R0 * Math.sin(Math.PI / o.sides);
    for (let i = 0; i < o.sides; i++) {
      const j = (i + 1) % o.sides;
      const am = (o.phase ?? 0) + (i + 0.5) / o.sides * Math.PI * 2;
      const start = this.b.vertexCount;
      this.poly([lo[i], lo[j], hi[j], hi[i]], o.color, pattern, [Math.cos(am), 0, Math.sin(am)], o.vary ?? 0.04);
      const tx = lo[j][0] - lo[i][0], tz = lo[j][2] - lo[i][2], tl = Math.hypot(tx, tz) || 1;
      this.fixes.push({ start, end: this.b.vertexCount, mode: 'side', scale, ox: lo[i][0], oz: lo[i][2],
        tx: tx / tl, tz: tz / tl, u0: i * chord, y0 });
    }
    if (o.top !== false) {
      const top = o.top ?? { color: o.color, pattern };
      this.poly(hi, top.color, top.pattern ?? 'none', [0, 1, 0], 0.03, top.scale ?? scale);
    }
    if (o.bottom) this.poly(lo, o.color, 'none', [0, -1, 0], 0);
    return this;
  }

  build(options: { occlusion?: number; occlusionHeight?: number; topLift?: number } = {}): THREE.BufferGeometry {
    const g = this.b.build(options);
    const pos = g.getAttribute('position') as THREE.BufferAttribute;
    const uv = g.getAttribute('kitUv') as THREE.BufferAttribute;
    for (const f of this.fixes) {
      for (let v = f.start; v < f.end; v++) {
        const x = pos.getX(v), y = pos.getY(v), z = pos.getZ(v);
        if (f.mode === 'planar') uv.setXY(v, x / f.scale, z / f.scale);
        else uv.setXY(v, (f.u0 + (x - f.ox) * f.tx + (z - f.oz) * f.tz) / f.scale, (y - f.y0) / f.scale);
      }
    }
    uv.needsUpdate = true;
    return g;
  }
}

const ONE = new THREE.Vector3(1, 1, 1);

/** Collects transformed kit geometries and merges them into one mesh. */
export class KitBatch {
  private parts: THREE.BufferGeometry[] = [];
  /** Place `g`: optional pre-yaw (long-axis swap), then Euler(pitch, yaw, 0, 'YXZ') + translation. */
  add(g: THREE.BufferGeometry, at: V3 = [0, 0, 0], yaw = 0, pitch = 0, preYaw = 0): void {
    if (preYaw) g.applyMatrix4(new THREE.Matrix4().makeRotationY(preYaw));
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, yaw, 0, 'YXZ'));
    g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...at), q, ONE));
    this.parts.push(g);
  }
  get triangles(): number { return this.parts.reduce((n, g) => n + g.getAttribute('position').count / 3, 0); }
  mesh(name: string, cast: boolean, receive = true): THREE.Mesh | null {
    if (!this.parts.length) return null;
    const merged = mergeGeometries(this.parts)!;
    this.parts.forEach(g => g.dispose());
    this.parts = [];
    merged.computeBoundingBox();
    merged.computeBoundingSphere();
    const mesh = new THREE.Mesh(merged, kitMaterial());
    mesh.name = name;
    mesh.castShadow = cast;
    mesh.receiveShadow = receive;
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    return mesh;
  }
}

/** Box proxy in world space with its long side mapped to local x. */
export interface CoverBox { name: string; x: number; y: number; z: number; w: number; h: number; d: number; yaw: number; pitch?: number }

export interface Oriented { L: number; H: number; T: number; preYaw: number; yaw: number; face: 1 | -1 }

/** Long side → local x; `face` is the local z side that looks toward (tx, tz). */
export function orient(box: CoverBox, tx = 0, tz = 0): Oriented {
  const swap = box.d > box.w * 1.02 && !box.pitch;
  const preYaw = swap ? Math.PI / 2 : 0;
  const total = box.yaw + preYaw;
  const facing = Math.sin(total) * (tx - box.x) + Math.cos(total) * (tz - box.z);
  return { L: swap ? box.d : box.w, H: box.h, T: swap ? box.w : box.d, preYaw, yaw: box.yaw, face: facing >= 0 ? 1 : -1 };
}

// ---------------------------------------------------------------------------
// Shared dressing: banners, lanterns, rubble, grass
// ---------------------------------------------------------------------------

/** Hanging cloth banner on a wall face (plane |z| = zFace, side s); protrudes < 3 cm. */
export function banner(k: KitPiece, x: number, yTop: number, zFace: number, s: 1 | -1, w: number, h: number,
  cloth: number = KIT.bannerRed, trim: number = KIT.banner): void {
  const z = (off: number) => s * (zFace + off);
  k.block({ size: [w + 0.16, 0.05, 0.034], at: [x, yTop, z(0.017)], color: KIT.iron, pattern: 'metal', bevel: 0 });
  k.block({ size: [w, h, 0.02], at: [x, yTop - h / 2 - 0.02, z(0.012)], color: cloth, pattern: 'cloth', bevel: 0, vary: 0.03 });
  for (const e of [-1, 1]) k.block({ size: [0.05, h - 0.04, 0.006], at: [x + e * (w / 2 - 0.07), yTop - h / 2 - 0.02, z(0.024)], color: trim, bevel: 0 });
  // Sun emblem: disc and eight rays.
  const ey = yTop - h * 0.4;
  k.block({ size: [w * 0.26, w * 0.26, 0.008], at: [x, ey, z(0.027)], rot: [0, 0, Math.PI / 4], color: trim, bevel: 0 });
  for (let i = 0; i < 2; i++) {
    k.block({ size: [w * 0.62, 0.04, 0.005], at: [x, ey, z(0.025)], rot: [0, 0, Math.PI / 4 + i * Math.PI / 2], color: trim, bevel: 0 });
  }
  // Swallow-tail hem.
  const yb = yTop - h - 0.02, zc = z(0.012);
  for (const e of [-1, 1]) {
    k.poly([[x + e * w / 2, yb, zc], [x, yb, zc], [x + e * w / 4, yb - h * 0.16, zc]], cloth, 'none', [0, 0, s], 0.02);
  }
}

/** Wall sconce with a glowing lantern (small: night readability around the court). */
export function lantern(k: KitPiece, x: number, y: number, zFace: number, s: 1 | -1): void {
  const z = (off: number) => s * (zFace + off);
  k.block({ size: [0.14, 0.2, 0.03], at: [x, y + 0.02, z(0.015)], color: KIT.iron, bevel: 0, detail: true });
  k.block({ size: [0.04, 0.04, 0.2], at: [x, y + 0.16, z(0.1)], color: KIT.iron, bevel: 0, detail: true });
  k.block({ size: [0.17, 0.03, 0.17], at: [x, y - 0.1, z(0.2)], color: KIT.iron, bevel: 0, detail: true });
  k.block({ size: [0.12, 0.17, 0.12], at: [x, y, z(0.2)], color: KIT.lamp, glow: true, bevel: 0, detail: true });
  for (const [ex, ez] of [[1, 1], [-1, 1]]) {
    k.block({ size: [0.025, 0.19, 0.025], at: [x + ex * 0.07, y, z(0.2) + ez * 0.07], color: KIT.iron, bevel: 0, detail: true });
  }
  k.block({ size: [0.2, 0.05, 0.2], at: [x, y + 0.11, z(0.2)], taper: 0.5, color: KIT.iron, bevel: 0, detail: true });
}

/** Loose chips at the foot of a wall (decor around, kept below shin height). */
export function rubble(k: KitPiece, cx: number, ground: number, cz: number, spread: number, count: number, color: number): void {
  for (let i = 0; i < count; i++) {
    const s = k.range(0.09, 0.2);
    const a = k.range(0, Math.PI * 2), r = k.range(0, spread);
    k.block({ size: [s, s * 0.62, s * 0.85], at: [cx + Math.cos(a) * r, ground + s * 0.22, cz + Math.sin(a) * r],
      rot: [k.range(-0.3, 0.3), a, k.range(-0.3, 0.3)], taper: 0.75, color, pattern: 'stone', bevel: 0, vary: 0.08, detail: true });
  }
}

/** Grass clump: tapered, leaning blades (decor around walls and floor cracks). */
export function tuft(k: KitPiece, x: number, y: number, z: number, size = 1, blades = 3): void {
  blades = Math.min(blades, 4);
  for (let i = 0; i < blades; i++) {
    const a = i * 2.39996 + k.range(-0.3, 0.3), r = (0.04 + Math.sqrt(i / blades) * 0.2) * size;
    const h = k.range(0.22, 0.48) * size;
    k.block({ size: [k.range(0.09, 0.14) * size, h, 0.03], at: [x + Math.cos(a) * r, y + h / 2, z + Math.sin(a) * r],
      rot: [0, -a + Math.PI / 2 + k.range(-0.4, 0.4), 0], taper: [0.25, 1], shear: [0, k.range(0.05, 0.18) * size],
      color: mix(KIT.grass, KIT.grassTip, k.range(0.25, 0.85)), bevel: 0, open: true, vary: 0.06, detail: true });
  }
}

// ---------------------------------------------------------------------------
// Cover archetypes (centred on the collider box: x = length, y = height, z = thickness)
// ---------------------------------------------------------------------------

export type WallStyle = 'sandstone' | 'ruin' | 'concrete';
const WALL: Record<WallStyle, { body: Color; quoin: Color; cap: Color; plinth: Color; accent: Color; pattern: KitPattern; scale: number }> = {
  sandstone: { body: mix(KIT.sandstone, KIT.timberLight, 0.2), quoin: KIT.sandstoneLight, cap: mix(KIT.sandstoneLight, 0xffffff, 0.05), plinth: KIT.sandstoneDark,
    accent: KIT.sandstoneDark, pattern: 'brick', scale: 1.2 },
  ruin: { body: mix(KIT.stone, KIT.slate, 0.22), quoin: mix(KIT.stoneLight, KIT.sandstone, 0.3), cap: KIT.stoneLight, plinth: KIT.stoneDark,
    accent: KIT.stoneDark, pattern: 'brick', scale: 1.05 },
  concrete: { body: KIT.concrete, quoin: KIT.concreteDark, cap: KIT.concrete, plinth: KIT.concreteDark,
    accent: KIT.concreteDark, pattern: 'concrete', scale: 1.5 },
};

export interface WallOptions {
  style: WallStyle;
  /** Local z side facing the action (banner/lantern side). */
  face?: 1 | -1;
  banner?: boolean;
  lantern?: boolean;
  /** 0..1 amount of moss. */
  moss?: number;
  /** Local y of the ground (buried foundations); default: box bottom. */
  ground?: number;
  rubble?: boolean;
  pilasters?: boolean;
}

/** Coursed masonry wall: plinth, brick body, alternating quoins, uneven cap stones, moss. */
export function masonryWall(seed: number, L: number, H: number, T: number, o: WallOptions): THREE.BufferGeometry {
  const k = new KitPiece(seed);
  const pal = WALL[o.style];
  const y0 = -H / 2, top = H / 2;
  const ground = Math.max(y0, o.ground ?? y0);
  const moss = o.moss ?? 0.35;
  const face = o.face ?? 1;
  const plinthTop = Math.min(top - 0.3, ground + Math.min(0.22, (top - ground) * 0.16));
  k.block({ size: [L, plinthTop - y0, T], at: [0, (y0 + plinthTop) / 2, 0], color: pal.plinth, pattern: 'stone', bevel: 0, open: true, vary: 0.04 });
  const concrete = o.style === 'concrete';
  const capH = concrete ? Math.min(0.24, (top - plinthTop) * 0.3) : Math.min(0.15, H * 0.12);
  const bodyTop = top - capH, bodyH = bodyTop - plinthTop;
  k.block({ size: [L - 0.05, bodyH, T - 0.05], at: [0, plinthTop + bodyH / 2, 0], color: pal.body, pattern: pal.pattern,
    patternScale: pal.scale, bevel: 0, vary: 0.03 });
  if (concrete) {
    // Formwork seams and a sandbag crown.
    for (let y = plinthTop + 0.42; y < bodyTop - 0.12; y += 0.42) {
      k.block({ size: [L - 0.07, 0.025, T - 0.035], at: [0, y, 0], color: KIT.concreteDark, bevel: 0 });
    }
    const n = Math.max(2, Math.round(L / 0.58)), seg = L / n;
    for (let i = 0; i < n; i++) {
      k.block({ size: [seg - 0.03, capH, T - 0.03], at: [-L / 2 + seg * (i + 0.5), top - capH / 2, 0], rot: [0, k.range(-0.02, 0.02), 0],
        color: mix(KIT.canvasDark, KIT.dirt, k.range(0, 0.35)), pattern: 'cloth', bevel: [0.07, 0.07, 0.05], vary: 0.05 });
    }
    // Rust streaks below the crown.
    for (let i = 0; i < 2; i++) {
      const x = k.range(-L / 2 + 0.3, L / 2 - 0.3), hh = k.range(0.3, 0.6);
      k.block({ size: [k.range(0.08, 0.16), hh, T - 0.044], at: [x, bodyTop - hh / 2 - 0.02, 0], color: KIT.concreteDark, pattern: 'concrete', bevel: 0 });
    }
  } else {
    // Alternating quoins frame both ends.
    const qH = bodyTop - plinthTop < 1.3 ? bodyTop - plinthTop : (bodyTop - plinthTop) / 2;
    for (const side of [-1, 1]) {
      let y = plinthTop, n = side > 0 ? 1 : 0;
      while (y < bodyTop - 0.06) {
        const h = Math.min(qH, bodyTop - y);
        const qw = Math.min(L * 0.3, n % 2 ? 0.3 : 0.44);
        k.block({ size: [qw, h - 0.014, T], at: [side * (L / 2 - qw / 2), y + h / 2, 0], color: pal.quoin, pattern: 'stone',
          bevel: 0.03, vary: 0.07, open: true });
        y += h; n++;
      }
    }
    if (o.pilasters && L > 2.2) {
      for (const px of [-L / 6, L / 6]) {
        k.block({ size: [0.34, bodyH - 0.02, T - 0.012], at: [px, plinthTop + bodyH / 2, 0], color: pal.quoin, pattern: 'stone', bevel: 0.03, vary: 0.05 });
      }
    }
    // Uneven cap stones: one sets the collider top, the others sag a little.
    const n = L > 3.3 ? 3 : L > 1.6 ? 2 : 1;
    const cuts = [0];
    for (let i = 1; i < n; i++) cuts.push(i / n + k.range(-0.08, 0.08));
    cuts.push(1);
    const tallest = Math.floor(k.range(0, n));
    for (let i = 0; i < n; i++) {
      const x0 = -L / 2 + cuts[i] * L, x1 = -L / 2 + cuts[i + 1] * L;
      const dip = i === tallest ? 0 : k.range(0.012, 0.05);
      const h = capH - dip;
      k.block({ size: [x1 - x0 - 0.012, h, T], at: [(x0 + x1) / 2, bodyTop + h / 2, 0], rot: [0, 0, k.range(-0.012, 0.012)],
        color: pal.cap, pattern: 'stone', bevel: 0.035, vary: 0.05, open: true });
      if (k.chance(moss)) mossPad(k, (x0 + x1) / 2 + k.range(-0.15, 0.15), bodyTop + h, 0, (x1 - x0) * k.range(0.4, 0.7), T * 0.8, k.chance(0.5) ? 1 : -1);
    }
    // Through-stones and repaired patches break up the brick field.
    const stones = L > 2.6 ? 1 : 0;
    for (let i = 0; i < stones; i++) {
      const w = k.range(0.36, 0.62), h = k.range(0.2, 0.34);
      const x = k.range(-L / 2 + 0.5 + w / 2, L / 2 - 0.5 - w / 2);
      if (L < 1.4 + w) break;
      k.block({ size: [w, h, T - 0.014], at: [x, plinthTop + k.range(0.25, 0.75) * bodyH, 0], color: pal.accent, pattern: 'stone', bevel: 0, vary: 0.06 });
    }
    // Moss creeping down from the cap.
    if (k.chance(moss + 0.25)) {
      const w = k.range(0.35, Math.min(0.8, L * 0.4)), h = k.range(0.2, Math.min(0.55, bodyH * 0.6));
      const s = k.chance(0.5) ? 1 : -1;
      k.block({ size: [w, h, 0.02], at: [k.range(-L / 2 + w / 2 + 0.3, L / 2 - w / 2 - 0.3), bodyTop - h / 2, s * (T / 2 - 0.016)],
        color: KIT.moss, pattern: 'leaves', patternScale: 0.5, bevel: 0, vary: 0.08 });
    }
  }
  const zFace = T / 2 - 0.025;
  if (o.banner && H > 1.7) banner(k, 0, bodyTop - 0.08, zFace, face, Math.min(0.72, L * 0.3), Math.min(1.3, bodyH * 0.62));
  if (o.lantern && H > 1.7) lantern(k, L * 0.33, bodyTop - 0.45, zFace, face);
  if (o.rubble !== false) {
    rubble(k, k.range(-L / 3, L / 3), ground, face * (T / 2 + 0.16), 0.25, k.chance(0.5) ? 2 : 1, pal.accent as number);
    if (k.chance(0.35)) tuft(k, -L / 2 + k.range(0.1, 0.4), ground, (k.chance(0.5) ? 1 : -1) * (T / 2 + 0.06), 0.9, 3);
  }
  return k.build({ occlusion: 0.3, occlusionHeight: ground - y0 + 0.45 });
}

export interface TimberOptions {
  sandbags?: boolean;
  /** Vertical palisade boards instead of horizontal planking. */
  palisade?: boolean;
  /** Painted training stripes on the top rail. */
  stripes?: boolean;
  ground?: number;
  face?: 1 | -1;
}

/** Timber barricade: end posts, plank infill, iron straps, diagonal braces, optional sandbag footing. */
export function timberBarricade(seed: number, L: number, H: number, T: number, o: TimberOptions = {}): THREE.BufferGeometry {
  const k = new KitPiece(seed);
  const y0 = -H / 2, top = H / 2;
  const ground = Math.max(y0, o.ground ?? y0);
  const postW = Math.min(0.2, L * 0.13);
  const railH = 0.14;
  for (const s of [-1, 1]) {
    k.block({ size: [postW, H, T], at: [s * (L / 2 - postW / 2), 0, 0], color: KIT.timberDark, pattern: 'bark', bevel: 0.03, open: true, vary: 0.06,
      top: { color: KIT.cutWood, pattern: 'rings' } });
  }
  let fillBottom = y0;
  if (o.sandbags) {
    const bagH = Math.min(0.34, (top - ground) * 0.28);
    const inner = L - 2 * postW;
    // Buried part below the visible bags.
    if (ground - y0 > 0.02) k.block({ size: [inner, ground - y0, T - 0.03], at: [0, (y0 + ground) / 2, 0], color: KIT.dirtDark, bevel: 0, open: true });
    const n0 = Math.max(2, Math.round(inner / 0.7)), seg = inner / n0;
    for (let row = 0; row < 1; row++) {
      for (let i = 0; i < n0 - row; i++) {
        const x = -inner / 2 + seg * (i + 0.5) + (row ? seg / 2 : 0);
        k.block({ size: [seg - 0.025, bagH, T - 0.02], at: [x, ground + bagH * (row + 0.5), 0], rot: [0, k.range(-0.02, 0.02), 0],
          color: mix(KIT.canvasDark, KIT.dirt, k.range(0, 0.4)), pattern: 'cloth', bevel: [0.07, 0.07, 0.05], vary: 0.04 });
      }
    }
    fillBottom = ground + bagH;
  }
  const fillTop = top - railH, fillH = fillTop - fillBottom;
  const fillL = L - 2 * postW + 0.02;
  if (o.palisade) {
    k.block({ size: [fillH, fillL, T - 0.05], at: [0, fillBottom + fillH / 2, 0], rot: [0, 0, Math.PI / 2], color: KIT.plank, pattern: 'planks',
      patternScale: 0.9, bevel: 0, vary: 0.04 });
  } else {
    k.block({ size: [fillL, fillH, T - 0.05], at: [0, fillBottom + fillH / 2, 0], color: KIT.plank, pattern: 'planks', bevel: 0, vary: 0.04 });
  }
  k.block({ size: [L, railH, T], at: [0, top - railH / 2, 0], color: KIT.timber, pattern: 'bark', bevel: 0.03, vary: 0.05, open: true,
    top: { color: KIT.timberLight, pattern: 'planks' } });
  if (o.stripes) {
    for (let i = 0; i < 4; i++) {
      const x = -L / 2 + postW + (i + 0.5) * (L - 2 * postW) / 4;
      if (i % 2 === 0) k.block({ size: [(L - 2 * postW) / 4 - 0.01, railH - 0.03, T + 0.004], at: [x, top - railH / 2 - 0.005, 0], color: KIT.bannerRed, bevel: 0 });
    }
  }
  // Iron straps wrap the planking; diagonal braces on both faces.
  for (const sx of [-1, 1]) {
    k.block({ size: [0.07, fillH, T - 0.018], at: [sx * L * 0.22, fillBottom + fillH / 2, 0], color: KIT.iron, pattern: 'metal', bevel: 0, patternScale: 0.4 });
  }
  const span = L - 2 * postW - 0.1;
  const diag = Math.hypot(span, fillH - 0.1), ang = Math.atan2(fillH - 0.1, span);
  for (const s of [-1, 1]) {
    k.block({ size: [diag, 0.12, 0.018], at: [0, fillBottom + fillH / 2, s * (T / 2 - 0.016)], rot: [0, 0, s * ang], color: KIT.timberDark, pattern: 'bark', bevel: 0 });
  }
  if (ground > y0 - 0.01) rubble(k, 0, ground, (o.face ?? 1) * (T / 2 + 0.18), 0.5, 1, KIT.stone);
  if (k.chance(0.3)) tuft(k, (k.chance(0.5) ? 1 : -1) * (L / 2 + 0.05), ground, 0, 0.8, 3);
  return k.build({ occlusion: 0.32, occlusionHeight: ground - y0 + 0.4 });
}

/** One supply crate (exact box) into `k`: plank body, edge battens, iron corners, stencil. */
export function crate(k: KitPiece, at: V3, w: number, h: number, d: number, paint: number = KIT.teal): void {
  const [cx, cy, cz] = at;
  const t = Math.min(0.08, w * 0.08, h * 0.1, d * 0.08);
  k.block({ size: [w - 0.05, h - 0.05, d - 0.05], at, color: KIT.plank, pattern: 'planks', patternScale: 0.7, bevel: 0, vary: 0.05 });
  const wood = KIT.timberDark;
  for (const a of [-1, 1]) for (const b2 of [-1, 1]) {
    k.block({ size: [w, t, t], at: [cx, cy + a * (h / 2 - t / 2), cz + b2 * (d / 2 - t / 2)], color: wood, pattern: 'bark', bevel: 0 });
    k.block({ size: [t, h - 2 * t, t], at: [cx + a * (w / 2 - t / 2), cy, cz + b2 * (d / 2 - t / 2)], color: wood, pattern: 'bark', bevel: 0 });
    k.block({ size: [t, t, d - 2 * t], at: [cx + a * (w / 2 - t / 2), cy + b2 * (h / 2 - t / 2), cz], color: wood, pattern: 'bark', bevel: 0 });
  }
  // Stencilled band on the long faces.
  k.block({ size: [w * 0.42, h * 0.2, d - 0.042], at: [cx, cy + h * 0.08, cz], color: paint, bevel: 0, vary: 0.03 });
}

/** Canvas tarp lashed over a crate top (top face at `topY`, local footprint w × d). */
export function tarp(k: KitPiece, cx: number, topY: number, cz: number, w: number, d: number, drape = 0.3): void {
  k.block({ size: [w - 0.02, 0.035, d + 0.03], at: [cx, topY + 0.017, cz], color: KIT.canvas, pattern: 'cloth', bevel: 0, vary: 0.04 });
  for (const s of [-1, 1]) {
    k.block({ size: [w - 0.04, drape, 0.02], at: [cx, topY - drape / 2 + 0.02, cz + s * (d / 2 + 0.005)], color: KIT.canvasDark, pattern: 'cloth', bevel: 0 });
  }
  for (const e of [-0.3, 0.3]) {
    k.block({ size: [0.035, 0.04, d + 0.05], at: [cx + e * w, topY + 0.04, cz], color: KIT.rope, bevel: 0 });
  }
}

/** Stacked crates filling the box exactly, canvas on top. */
export function crateStack(seed: number, L: number, H: number, T: number, ground = -H / 2): THREE.BufferGeometry {
  const k = new KitPiece(seed);
  const y0 = -H / 2;
  const visible = H / 2 - ground;
  const layers = visible > 1.35 ? 2 : 1;
  const cols = L > 2.2 ? 2 : 1;
  const buried = ground - y0;
  if (buried > 0.02) k.block({ size: [L, buried, T], at: [0, y0 + buried / 2, 0], color: KIT.dirtDark, bevel: 0, open: true });
  const lh = visible / layers;
  for (let l = 0; l < layers; l++) for (let c = 0; c < cols; c++) {
    const cw = L / cols;
    crate(k, [-L / 2 + cw * (c + 0.5), ground + lh * (l + 0.5), 0], cw, lh, T, [KIT.teal, KIT.rust, KIT.bannerRed][(l + c + seed) % 3]);
  }
  tarp(k, 0, H / 2, 0, L * 0.72, T, Math.min(0.35, lh * 0.4));
  return k.build({ occlusion: 0.3, occlusionHeight: buried + 0.4 });
}

// ---------------------------------------------------------------------------
// Plaza-specific pieces
// ---------------------------------------------------------------------------

function carvedBlock(seed: number, L: number, H: number, T: number, face: 1 | -1): THREE.BufferGeometry {
  // Two courses of big ashlar blocks with offset joints; one stone carries a carved sun relief.
  const k = new KitPiece(seed);
  const y0 = -H / 2;
  const plinth = 0.12;
  k.block({ size: [L, plinth, T], at: [0, y0 + plinth / 2, 0], color: KIT.sandstoneDark, pattern: 'stone', bevel: 0, open: true });
  const courseH = (H - plinth) / 2;
  for (let c = 0; c < 2; c++) {
    const cut = (c ? 0.62 : 0.38) + k.range(-0.08, 0.08);
    const pieces: Array<[number, number]> = [[-L / 2, L / 2]];
    if (c) k.block({ size: [0.025, courseH - 0.02, T + 0.004], at: [-L / 2 + cut * L, y0 + plinth + courseH * 1.5, 0], color: KIT.sandstoneDark, bevel: 0 });
    pieces.forEach(([a, b2], i) => {
      const inset = c === 1 && i === 1 ? k.range(0.005, 0.03) : 0;
      k.block({ size: [b2 - a - 0.016, courseH - 0.012 - inset, T - (c ? 0 : 0.02)], at: [(a + b2) / 2, y0 + plinth + courseH * (c + 0.5) - inset / 2, 0],
        color: mix(KIT.sandstone, c ? KIT.sandstoneLight : KIT.sandstoneDark, k.range(0.1, 0.5)), pattern: 'stone', patternScale: 1.5, bevel: 0.05, vary: 0.04, open: true });
    });
  }
  // Sun relief on the lower course, on both faces.
  const g = Math.min(0.34, courseH * 0.7), cx = k.range(-0.2, 0.2) * L;
  const cy = y0 + plinth + courseH * 0.5;
  k.block({ size: [g * 0.72, g * 0.72, T - 0.004], at: [cx, cy, 0], rot: [0, 0, Math.PI / 4], color: KIT.sandstoneLight, pattern: 'stone', bevel: 0 });
  for (let i = 0; i < 2; i++) k.block({ size: [g * 1.7, 0.035, T - 0.012], at: [cx, cy, 0], rot: [0, 0, Math.PI / 4 + i * Math.PI / 2], color: KIT.sandstoneDark, bevel: 0 });
  if (k.chance(0.35)) mossPad(k, k.range(-0.2, 0.2) * L, H / 2, 0, L * 0.45, T * 0.75, face);
  rubble(k, k.range(-L / 3, L / 3), y0, face * (T / 2 + 0.15), 0.2, 1, KIT.sandstoneDark);
  return k.build({ occlusion: 0.3, occlusionHeight: 0.4 });
}

function brokenPillar(seed: number, W: number, H: number, D: number, face: 1 | -1): THREE.BufferGeometry {
  // Square chamfered column on a stepped base; capital sets the collider top.
  const k = new KitPiece(seed);
  const y0 = -H / 2;
  const baseH = 0.22, capH = 0.26;
  k.block({ size: [W, baseH, D], at: [0, y0 + baseH / 2, 0], color: KIT.sandstoneDark, pattern: 'stone', bevel: 0.04, open: true });
  k.block({ size: [W - 0.08, 0.1, D - 0.08], at: [0, y0 + baseH + 0.05, 0], color: KIT.sandstone, pattern: 'stone', bevel: 0 });
  const shaftH = H - baseH - 0.1 - capH;
  const chamfer = Math.min(W, D) * 0.16;
  const drums = 1;
  for (let i = 0; i < drums; i++) {
    const h = shaftH / drums;
    k.block({ size: [W - 0.01, h - 0.012, D - 0.01], at: [0, y0 + baseH + 0.1 + h * (i + 0.5), 0], rot: [0, k.range(-0.02, 0.02), 0],
      color: i % 2 ? KIT.sandstone : mix(KIT.sandstone, KIT.sandstoneLight, 0.4), pattern: 'stone', bevel: [chamfer, 0.02, chamfer], vary: 0.05, open: true });
  }
  k.block({ size: [W, capH, D], at: [0, H / 2 - capH / 2, 0], color: KIT.sandstoneLight, pattern: 'stone', bevel: 0.04, open: true });
  mossPad(k, -W * 0.15, H / 2, 0, W * 0.6, D * 0.7, 1);
  k.block({ size: [W * 0.55, 0.08, D * 0.55], at: [W * 0.08, H / 2 + 0.03, -D * 0.06], rot: [0.1, 0.5, 0.06], color: KIT.sandstoneLight, pattern: 'stone', bevel: 0, detail: true });
  // Moss up one side, banners front and back.
  k.block({ size: [0.02, shaftH * 0.4, W * 0.5], at: [-(W / 2 - 0.004), y0 + baseH + shaftH * 0.25, 0], color: KIT.moss, pattern: 'leaves', patternScale: 0.5, bevel: 0 });
  banner(k, 0, H / 2 - capH - 0.04, D / 2 - 0.005, (-face) as 1 | -1, W * 0.62, shaftH * 0.62);
  rubble(k, 0, y0, face * (D / 2 + 0.25), 0.35, 1, KIT.sandstoneDark);
  return k.build({ occlusion: 0.3, occlusionHeight: 0.5 });
}

function platformDais(seed: number, W: number, H: number, D: number): THREE.BufferGeometry {
  const k = new KitPiece(seed);
  const y0 = -H / 2;
  const slabH = 0.09;
  k.block({ size: [W, 0.16, D], at: [0, y0 + 0.08, 0], color: KIT.sandstoneDark, pattern: 'stone', bevel: 0, open: true });
  const bodyH = H - 0.16 - slabH;
  k.block({ size: [W - 0.04, bodyH, D - 0.04], at: [0, y0 + 0.16 + bodyH / 2, 0], color: KIT.sandstone, pattern: 'brick', patternScale: 1.5, bevel: 0 });
  // Corner blocks.
  for (const sx of [-1, 1]) for (const sz of [1]) {
    k.block({ size: [0.42, bodyH - 0.01, 0.42], at: [sx * (W / 2 - 0.21), y0 + 0.16 + bodyH / 2, sz * (D / 2 - 0.21)], color: KIT.sandstoneLight, pattern: 'stone', bevel: 0.03 });
  }
  // Flagstone top: exact tiling of the walk surface.
  const nx = Math.max(2, Math.round(W / 2)), nz = 2;
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
    const sw = W / nx, sd = D / nz;
    const worn = k.chance(0.25);
    k.block({ size: [sw, slabH, sd], at: [-W / 2 + sw * (i + 0.5), H / 2 - slabH / 2, -D / 2 + sd * (j + 0.5)],
      color: worn ? KIT.sandstoneLight : mix(KIT.sandstone, KIT.sandstoneLight, k.range(0.2, 0.7)), pattern: 'stone', patternScale: 1.3, bevel: 0.025, vary: 0.05, open: true });
    if (k.chance(0.12)) mossPad(k, -W / 2 + sw * (i + 0.5), H / 2, -D / 2 + sd * (j + 0.5), sw * 0.5, sd * 0.5);
  }
  for (let i = 0; i < 2; i++) tuft(k, k.range(-W / 2, W / 2), y0, (k.chance(0.5) ? 1 : -1) * (D / 2 + 0.06), 0.9, 3);
  return k.build({ occlusion: 0.3, occlusionHeight: 0.45 });
}

function stairStep(seed: number, W: number, H: number, D: number): THREE.BufferGeometry {
  // Step block; the tread is worn into a slight dip in the middle.
  const k = new KitPiece(seed);
  const y0 = -H / 2, tread = 0.07;
  k.block({ size: [W - 0.03, H - tread, D - 0.03], at: [0, y0 + (H - tread) / 2, 0], color: KIT.sandstoneDark, pattern: 'brick', patternScale: 1.3, bevel: 0, open: true });
  const side = W * 0.27;
  for (const s of [-1, 1]) k.block({ size: [side, tread, D], at: [s * (W / 2 - side / 2), H / 2 - tread / 2, 0], color: KIT.sandstone, pattern: 'stone', bevel: 0.025, open: true });
  k.block({ size: [W - 2 * side, tread - 0.012, D - 0.01], at: [0, H / 2 - tread / 2 - 0.006, 0], color: mix(KIT.sandstoneLight, 0xffffff, 0.1), pattern: 'stone', bevel: 0, open: true });
  return k.build({ occlusion: 0.25, occlusionHeight: 0.3 });
}

function rampDeck(seed: number, W: number, H: number, D: number): THREE.BufferGeometry {
  // Plank ramp on two stringers; deck top is the collider top.
  const k = new KitPiece(seed);
  k.block({ size: [W - 0.16, H, D], color: KIT.plank, pattern: 'planks', bevel: 0.01, vary: 0.04 });
  for (const s of [-1, 1]) {
    k.block({ size: [0.08, H, D], at: [s * (W / 2 - 0.04), 0, 0], color: KIT.timberDark, pattern: 'bark', bevel: 0 });
    k.block({ size: [0.12, 0.18, D - 0.1], at: [s * (W / 2 - 0.2), -H / 2 - 0.09, 0], color: KIT.timberDark, pattern: 'bark', bevel: 0 });
  }
  for (const z of [-D / 3, 0, D / 3]) {
    k.block({ size: [W - 0.2, 0.014, 0.05], at: [0, H / 2 + 0.007, z], color: KIT.iron, pattern: 'metal', bevel: 0 });
  }
  return k.build({ occlusion: 0.15, occlusionHeight: 0.2 });
}

function trainingTarget(seed: number, W: number, H: number, D: number, legDrop: number): THREE.BufferGeometry {
  // Straw butt with a painted face on two thin legs (the board is the collider).
  const k = new KitPiece(seed);
  k.block({ size: [W - 0.06, H - 0.06, D - 0.02], color: KIT.palmDry, pattern: 'thatch', patternScale: 0.6, bevel: 0.03 });
  for (const s of [-1, 1]) {
    k.block({ size: [W, 0.06, D], at: [0, s * (H / 2 - 0.03), 0], color: KIT.timberDark, pattern: 'bark', bevel: 0 });
    k.block({ size: [0.06, H - 0.12, D], at: [s * (W / 2 - 0.03), 0, 0], color: KIT.timberDark, pattern: 'bark', bevel: 0 });
  }
  const rings: Array<[number, number]> = [[0.8, KIT.flowerWhite], [0.52, KIT.bannerRed], [0.22, KIT.flowerYellow]];
  rings.forEach(([f, color], i) => {
    const s = Math.min(W, H) * f;
    k.block({ size: [s, s, D - 0.016 + i * 0.006], at: [0, 0.04, 0], color, pattern: 'cloth', bevel: [s * 0.29, s * 0.29, 0.002], vary: 0.02 });
  });
  const legH = legDrop + 0.12;
  for (const s of [-1, 1]) {
    k.block({ size: [0.09, legH, 0.09], at: [s * (W / 2 - 0.14), -H / 2 - legH / 2 + 0.12, 0], rot: [0, 0, s * 0.05], color: KIT.timberDark, pattern: 'bark', bevel: 0 });
    k.block({ size: [0.22, 0.12, 0.22], at: [s * (W / 2 - 0.14 + legH * 0.05 / 2), -H / 2 - legDrop + 0.06, 0], color: KIT.stone, pattern: 'stone', bevel: 0 });
  }
  k.block({ size: [W - 0.2, 0.06, 0.05], at: [0, -H / 2 - legDrop * 0.45, 0], color: KIT.timber, pattern: 'bark', bevel: 0 });
  return k.build({ occlusion: 0.2, occlusionHeight: 0.3 });
}

function boulderBox(seed: number, W: number, H: number, D: number, moss: boolean): THREE.BufferGeometry {
  // Rock filling its box collider: heavy chamfers trim only the corners.
  const k = new KitPiece(seed);
  const y0 = -H / 2;
  const tone = k.chance(0.5) ? KIT.stone : mix(KIT.stone, KIT.stoneDark, 0.5);
  const top = moss ? MOSS : { color: KIT.stoneLight, pattern: 'stone' as const };
  const lowH = H * 0.7;
  k.block({ size: [W, lowH, D], at: [0, y0 + lowH / 2, 0], taper: [0.9, 0.88], color: tone, pattern: 'stone', bevel: Math.min(0.16, H * 0.14), open: true, vary: 0.05, top });
  const uh = H - lowH + 0.06;
  k.block({ size: [W * 0.7, uh, D * 0.72], at: [k.range(-0.06, 0.06) * W, H / 2 - uh / 2, k.range(-0.05, 0.05) * D], rot: [0, k.range(-0.12, 0.12), 0],
    taper: 0.82, color: KIT.stoneLight, pattern: 'stone', bevel: Math.min(0.12, uh * 0.3), top });
  if (H > 1) k.block({ size: [W * 0.36, H * 0.42, D * 0.42], at: [W * 0.3, y0 + H * 0.21, D * 0.27], rot: [0, 0.3, 0], taper: 0.8, color: KIT.stoneDark, pattern: 'stone', bevel: 0.07 });
  rubble(k, -W * 0.55, y0, D * 0.35, 0.25, 1, KIT.stone);
  if (moss && k.chance(0.5)) tuft(k, W * 0.45, y0, -D * 0.5, 0.9, 3);
  return k.build({ occlusion: 0.32, occlusionHeight: 0.5 });
}

function ringBlock(seed: number, L: number, H: number, T: number): THREE.BufferGeometry {
  // Carved ring stone: darker footing course and a carved sun rune facing out.
  const k = new KitPiece(seed);
  k.block({ size: [L, H * 0.42, T], at: [0, -H * 0.29, 0], color: KIT.sandstoneDark, pattern: 'stone', patternScale: 1.2, bevel: 0, open: true, vary: 0.04 });
  k.block({ size: [L, H * 0.58, T], at: [0, H * 0.21, 0], color: mix(KIT.sandstone, KIT.sandstoneLight, 0.45), pattern: 'stone', patternScale: 1.2, bevel: 0.045, vary: 0.04, open: true });
  const g = H * 0.5;
  for (let i = 0; i < 2; i++) k.block({ size: [g * 1.5, 0.03, 0.012], at: [0, H * 0.21, T / 2 - 0.004], rot: [0, 0, Math.PI / 4 + i * Math.PI / 2], color: KIT.sandstoneDark, bevel: 0 });
  k.block({ size: [g * 0.45, g * 0.45, 0.016], at: [0, H * 0.21, T / 2 - 0.002], rot: [0, 0, Math.PI / 4], color: KIT.brass, pattern: 'metal', patternScale: 0.3, bevel: 0 });
  if (k.chance(0.25)) mossPad(k, L * 0.2, H / 2, 0, L * 0.4, T * 0.6, -1);
  return k.build({ occlusion: 0.2, occlusionHeight: 0.2 });
}

// ---------------------------------------------------------------------------
// Floor, ring and brazier (world space)
// ---------------------------------------------------------------------------

/** Quarter identity by polar angle: training yard (+x/−z), dais (+x/+z), supply (−x/+z), ruin (−x/−z). */
function quarter(a: number): 'training' | 'dais' | 'supply' | 'ruin' {
  if (a < -Math.PI / 2) return 'ruin';
  if (a < 0) return 'training';
  if (a < Math.PI / 2) return 'dais';
  return 'supply';
}

function buildFloor(floor: KitPiece, decor: KitPiece): void {
  const y = FLOOR_TOP;
  const up: V3 = [0, 1, 0];
  const pt = (r: number, a: number, h = y): V3 => [Math.cos(a) * r, h, Math.sin(a) * r];
  // Inner court: brick paving in light sandstone.
  const N = 56, seg = (i: number) => i / N * Math.PI * 2 - Math.PI;
  const courtBands = [3.5, 5.9, 8.4];
  for (let band = 0; band < courtBands.length - 1; band++) {
    for (let i = 0; i < N; i++) {
      const a0 = seg(i), a1 = seg(i + 1);
      const c = mix(mix(KIT.sandstoneDark, KIT.dirt, 0.18), KIT.sandstone, floor.range(0.1, 0.24));
      floor.poly([pt(courtBands[band], a0), pt(courtBands[band], a1), pt(courtBands[band + 1], a1), pt(courtBands[band + 1], a0)], c, 'brick', up, 0.03, 0.9);
    }
  }
  // Dark border ring.
  for (let i = 0; i < N; i++) {
    const a0 = seg(i), a1 = seg(i + 1);
    floor.poly([pt(8.4, a0), pt(8.4, a1), pt(9.0, a1), pt(9.0, a0)], mix(KIT.stoneDark, KIT.sandstoneDark, 0.35), 'stone', up, 0.06, 0.6);
  }
  // Outer field: each quarter has its own ground.
  const bands = [9.0, 11.8, 14.6, PLAZA_RADIUS];
  for (let band = 0; band < bands.length - 1; band++) {
    for (let i = 0; i < N; i++) {
      const a0 = seg(i), a1 = seg(i + 1);
      const q = quarter((a0 + a1) / 2);
      const edge = band / (bands.length - 2);
      let color: THREE.Color, pattern: KitPattern = 'cobble';
      if (q === 'training') { color = mix(KIT.sand, KIT.dirt, floor.range(0.26, 0.38)); pattern = 'sand'; }
      else if (q === 'ruin') color = mix(mix(KIT.cobble, KIT.sandstoneDark, 0.3), KIT.moss, floor.range(0.08, 0.25 + edge * 0.25));
      else if (q === 'supply') color = mix(mix(KIT.cobble, KIT.sandstoneDark, 0.3), KIT.dirtDark, floor.range(0.15, 0.4));
      else color = mix(mix(KIT.cobble, KIT.dirt, 0.15), KIT.sandstoneDark, floor.range(0.3, 0.6));
      floor.poly([pt(bands[band], a0), pt(bands[band], a1), pt(bands[band + 1], a1), pt(bands[band + 1], a0)], color, pattern, up, 0.03, 0.9);
    }
  }

  // Processional paths of big slabs out to the four gates.
  for (let p = 0; p < 4; p++) {
    const yaw = p * Math.PI / 2;
    const dir = [Math.sin(yaw), Math.cos(yaw)], side = [Math.cos(yaw), -Math.sin(yaw)];
    let r = 3.95;
    let row = 0;
    while (r < 16.7) {
      const len = Math.min(16.75 - r, floor.range(0.8, 1.15));
      const split = row % 3 === 1 ? floor.range(-0.5, 0.5) : null;
      const pieces: Array<[number, number]> = split === null ? [[-1.3, 1.3]] : [[-1.3, split - 0.03], [split + 0.03, 1.3]];
      for (const [s0, s1] of pieces) {
        if (r > 9 && floor.chance(0.08)) continue; // missing slab
        const cs = (s0 + s1) / 2, cr = r + len / 2;
        const lighten = floor.range(0, 1);
        floor.block({ size: [s1 - s0, 0.045, len - 0.05], at: [dir[0] * cr + side[0] * cs, FLOOR_Y + 0.03 - 0.0225, dir[1] * cr + side[1] * cs],
          rot: [0, yaw + floor.range(-0.012, 0.012), 0], color: mix(KIT.sandstone, KIT.sandstoneLight, lighten * 0.6), pattern: 'stone', patternScale: 1.4,
          bevel: 0, open: true, vary: 0.04 });
      }
      r += len; row++;
    }
  }
  // Kerb stones around the rim, with a few broken gaps.
  const kerbs = 28;
  for (let i = 0; i < kerbs; i++) {
    const a = (i + 0.5) / kerbs * Math.PI * 2;
    const onPath = [0, Math.PI / 2, Math.PI, Math.PI * 1.5].some(p => Math.abs(Math.atan2(Math.sin(a - p), Math.cos(a - p))) < 0.12);
    const broken = !onPath && floor.chance(0.13);
    if (broken) {
      decor.block({ size: [0.7, 0.18, 0.4], at: [Math.cos(a) * 17.2, FLOOR_Y + 0.05, Math.sin(a) * 17.2], rot: [0.15, -a + Math.PI / 2 + 0.4, 0.1],
        color: KIT.sandstoneDark, pattern: 'stone', bevel: 0.04 });
      tuft(decor, Math.cos(a) * 17.0, FLOOR_Y, Math.sin(a) * 17.0, 1.1, 4);
      continue;
    }
    const len = 2 * Math.PI * 17.15 / kerbs - 0.06;
    floor.block({ size: [len, 0.27, 0.6], at: [Math.cos(a) * 17.15, FLOOR_Y + 0.03 - 0.135, Math.sin(a) * 17.15], rot: [0, -a + Math.PI / 2, 0],
      color: mix(KIT.sandstoneDark, KIT.sandstone, floor.range(0, 0.6)), pattern: 'stone', patternScale: 1.3, bevel: 0, open: true, vary: 0.05 });
    if (floor.chance(0.2)) mossPad(decor, Math.cos(a) * 17.15, FLOOR_Y + 0.03, Math.sin(a) * 17.15, 0.8, 0.4);
  }
  // Grass along the outside of the kerb, moss and drifted sand on the floor.
  for (let i = 0; i < 14; i++) {
    const a = decor.range(-Math.PI, Math.PI), r = decor.range(17.55, 18.1);
    tuft(decor, Math.cos(a) * r, FLOOR_Y, Math.sin(a) * r, decor.range(0.9, 1.3), 3);
  }
  for (let i = 0; i < 26; i++) {
    const a = decor.range(-Math.PI, Math.PI);
    const q = quarter(a);
    const r = decor.range(9.3, 16.6);
    const nearPath = [0, Math.PI / 2, Math.PI, -Math.PI / 2, -Math.PI].some(p => Math.abs(Math.sin(a - p)) * r < 1.6 && Math.cos(a - p) > 0);
    if (nearPath) continue;
    const moss = q === 'ruin' || (q !== 'training' && decor.chance(0.5));
    const cx = Math.cos(a) * r, cz = Math.sin(a) * r;
    for (let j = 0; j < 3; j++) {
      const s = decor.range(0.25, 0.6);
      decor.block({ size: [s, 0.014, s * decor.range(0.5, 0.9)], at: [cx + decor.range(-0.45, 0.45), FLOOR_TOP + 0.003 + j * 0.001, cz + decor.range(-0.45, 0.45)],
        rot: [0, decor.range(0, Math.PI), 0], color: moss ? mix(MOSS_TONE, KIT.grass, decor.range(0, 0.5)) : mix(KIT.sand, KIT.sandWet, decor.range(0, 0.6)),
        pattern: moss ? 'leaves' : 'sand', patternScale: 0.5, bevel: 0, open: true, vary: 0.05 });
    }
    if (moss && decor.chance(0.6)) tuft(decor, cx, FLOOR_TOP, cz, decor.range(0.6, 1.0), 3);
  }
  // Scattered pebbles in the training sand.
  for (let i = 0; i < 10; i++) {
    const a = decor.range(-Math.PI / 2 + 0.25, -0.25), r = decor.range(9.5, 16.5);
    const s = decor.range(0.08, 0.16);
    decor.block({ size: [s, s * 0.5, s * 0.8], at: [Math.cos(a) * r, FLOOR_TOP + s * 0.2, Math.sin(a) * r], rot: [0, a * 3, 0.1],
      color: KIT.stoneLight, pattern: 'stone', bevel: 0 });
  }
}

function buildCylinder(k: KitPiece, s: Extract<CentralStructure, { shape: 'cylinder' }>): void {
  const y0 = s.y - s.h / 2;
  if (s.name.includes('Brazier')) {
    // Octagonal fire pedestal of big ashlar blocks with a bright rim.
    k.prism({ at: [s.x, y0, s.z], r: s.radius, h: s.h - 0.1, sides: 16, phase: Math.PI / 16, color: KIT.sandstone, pattern: 'brick', scale: 1.4 });
    k.prism({ at: [s.x, y0 + s.h - 0.1, s.z], r: s.radius, h: 0.1, sides: 16, phase: Math.PI / 16, color: KIT.sandstoneLight, pattern: 'stone',
      top: { color: KIT.stoneDark, pattern: 'stone' } });
    // Iron fire bowl, ember bed, charred logs and a stacked flame (decor above the collider).
    const top = s.y + s.h / 2;
    for (let i = 0; i < 4; i++) {
      const a = i * Math.PI / 2 + Math.PI / 4;
      k.block({ size: [0.14, 0.3, 0.14], at: [s.x + Math.cos(a) * 0.62, top + 0.12, s.z + Math.sin(a) * 0.62], rot: [0, -a, 0.35], color: KIT.iron, pattern: 'metal', bevel: 0 });
    }
    k.prism({ at: [s.x, top + 0.06, s.z], r: 0.62, rTop: 0.98, h: 0.38, sides: 12, color: KIT.iron, pattern: 'metal', scale: 0.5, top: false, bottom: true });
    k.prism({ at: [s.x, top + 0.42, s.z], r: 1.0, h: 0.06, sides: 12, color: KIT.ironLight, pattern: 'metal', scale: 0.5,
      top: { color: KIT.iron, pattern: 'metal' } });
    k.prism({ at: [s.x, top + 0.3, s.z], r: 0.86, h: 0.13, sides: 12, color: KIT.ember, top: { color: KIT.ember, pattern: 'speckle' } });
    // Glow: re-add the ember disc top as self-lit blocks.
    for (let i = 0; i < 5; i++) {
      const a = i * 1.26;
      k.block({ size: [0.3, 0.1, 0.24], at: [s.x + Math.cos(a) * 0.42, top + 0.47, s.z + Math.sin(a) * 0.42], rot: [0, a, 0.1], color: KIT.ember, glow: true, bevel: 0 });
    }
    for (let i = 0; i < 4; i++) {
      const a = i * Math.PI / 2 + 0.3;
      k.block({ size: [1.15, 0.16, 0.16], at: [s.x, top + 0.52, s.z], rot: [0.12 * (i % 2 ? 1 : -1), a, 0.22], color: KIT.barkDark, pattern: 'bark', bevel: 0 });
    }
    const hot = mix(KIT.ember, KIT.flowerYellow, 0.55);
    for (let i = 0; i < 6; i++) {
      const a = i / 6 * Math.PI * 2 + 0.2, r = 0.36, h = 0.75 + (i % 3) * 0.18;
      k.block({ size: [0.36, h, 0.36], at: [s.x + Math.cos(a) * r, top + 0.48 + h / 2, s.z + Math.sin(a) * r], rot: [Math.sin(a) * 0.16, a, -Math.cos(a) * 0.16],
        taper: 0.12, color: KIT.ember, glow: true, bevel: 0, vary: 0.04 });
    }
    for (let i = 0; i < 3; i++) {
      const a = i / 3 * Math.PI * 2 + 0.9, r = 0.16, h = 1.15 + i * 0.12;
      k.block({ size: [0.36, h, 0.36], at: [s.x + Math.cos(a) * r, top + 0.5 + h / 2, s.z + Math.sin(a) * r], rot: [Math.sin(a) * 0.08, a, -Math.cos(a) * 0.08],
        taper: 0.15, color: hot, glow: true, bevel: 0, vary: 0.03 });
    }
    k.block({ size: [0.3, 1.55, 0.3], at: [s.x, top + 0.5 + 0.78, s.z], rot: [0, 0.4, 0], taper: 0.1, color: KIT.flowerYellow, glow: true, bevel: 0 });
    // Sparks.
    for (let i = 0; i < 4; i++) {
      const a = i * 1.9 + 0.3;
      k.block({ size: [0.06, 0.06, 0.06], at: [s.x + Math.cos(a) * 0.45, top + 2.0 + i * 0.16, s.z + Math.sin(a) * 0.45], rot: [0.6, a, 0.6], color: hot, glow: true, bevel: 0 });
    }
    return;
  }
  if (s.name.includes('Upper')) {
    k.prism({ at: [s.x, y0, s.z], r: s.radius, h: s.h, sides: 24, color: KIT.sandstoneDark, pattern: 'stone',
      top: { color: mix(KIT.stone, KIT.sandstoneDark, 0.5), pattern: 'cobble', scale: 0.7 } });
    return;
  }
  // Ring base: big ashlar drum with a lighter tread.
  k.prism({ at: [s.x, y0, s.z], r: s.radius, h: s.h - 0.06, sides: 24, color: KIT.sandstone, pattern: 'brick', scale: 1.3, top: false });
  k.prism({ at: [s.x, y0 + s.h - 0.06, s.z], r: s.radius, h: 0.06, sides: 24, color: KIT.sandstoneLight, pattern: 'stone',
    top: { color: KIT.sandstoneLight, pattern: 'brick', scale: 0.8 } });
}

// ---------------------------------------------------------------------------
// Assembly
// ---------------------------------------------------------------------------

function boxOf(s: Extract<CentralStructure, { shape: 'box' }>): CoverBox {
  return { name: s.name, x: s.x, y: s.y, z: s.z, w: s.w, h: s.h, d: s.d, yaw: s.rotY, pitch: s.rotX };
}

function buildBox(batch: KitBatch, decor: KitPiece, s: Extract<CentralStructure, { shape: 'box' }>): void {
  const box = boxOf(s);
  const seed = hashName(s.name);
  const name = s.name;
  const o = orient(box);
  const at: V3 = [s.x, s.y, s.z];
  const place = (g: THREE.BufferGeometry, ori: Oriented = o) => batch.add(g, at, ori.yaw, s.rotX, ori.preYaw);

  if (name.endsWith('_Ramp')) {
    batch.add(rampDeck(seed, s.w, s.h, s.d), at, s.rotY, s.rotX);
    // Posts under the stringers, down to the paving.
    const m = new THREE.Matrix4().compose(new THREE.Vector3(...at), new THREE.Quaternion().setFromEuler(new THREE.Euler(s.rotX, s.rotY, 0, 'YXZ')), ONE);
    for (const t of [-0.15, 0.2]) for (const sx of [-1, 1]) {
      const p = new THREE.Vector3(sx * (s.w / 2 - 0.2), -s.h / 2 - 0.16, t * s.d).applyMatrix4(m);
      const gap = p.y - FLOOR_Y;
      if (gap < 0.18) continue;
      decor.block({ size: [0.11, gap, 0.11], at: [p.x, FLOOR_Y + gap / 2, p.z], rot: [0, s.rotY, 0], color: KIT.timberDark, pattern: 'bark', bevel: 0 });
    }
    return;
  }
  if (name.startsWith('Platform_') && name.includes('_Step_')) { batch.add(stairStep(seed, s.w, s.h, s.d), at, s.rotY); return; }
  if (name.startsWith('Platform_')) { batch.add(platformDais(seed, s.w, s.h, s.d), at, s.rotY); return; }
  if (name.startsWith('Central_Ring_Block')) { batch.add(ringBlock(seed, s.w, s.h, s.d), at, s.rotY); return; }
  if (name.startsWith('Prop_Crate')) {
    const k = new KitPiece(seed);
    crate(k, [0, 0, 0], s.w, s.h, s.d, [KIT.teal, KIT.rust, KIT.bannerRed, KIT.teal][seed % 4]);
    if (name.endsWith('_04')) tarp(k, 0, s.h / 2, 0, s.w * 0.85, s.d, 0.32);
    batch.add(k.build({ occlusion: 0.25, occlusionHeight: 0.3 }), at, s.rotY);
    return;
  }
  if (name.startsWith('Training_Target')) {
    batch.add(trainingTarget(seed, s.w, s.h, s.d, s.y - s.h / 2 - FLOOR_Y), at, s.rotY);
    return;
  }
  if (name.startsWith('Nature_')) {
    const rock = orient(box);
    place(boulderBox(seed, rock.L, rock.H, rock.T, !name.includes('Rock_3') && seed % 3 !== 0), rock);
    return;
  }
  if (name.includes('_Marker')) {
    place(brokenPillar(seed, o.L, o.H, o.T, o.face));
    return;
  }
  if (name.startsWith('Cover_Low_Central')) { place(carvedBlock(seed, o.L, o.H, o.T, o.face)); return; }
  if (name.includes('Training')) {
    const high = s.h > 1.6;
    place(timberBarricade(seed, o.L, o.H, o.T, { palisade: high, stripes: !high, face: o.face }));
    return;
  }
  if (name.includes('Supply')) {
    if (name.includes('Medium')) place(crateStack(seed, o.L, o.H, o.T));
    else place(timberBarricade(seed, o.L, o.H, o.T, { sandbags: true, palisade: s.h > 1.6, face: o.face }));
    return;
  }
  if (name.startsWith('Cover_High_Outer')) {
    place(masonryWall(seed, o.L, o.H, o.T, { style: 'sandstone', face: o.face, banner: name.endsWith('_01'), lantern: name.endsWith('_01'), moss: name.endsWith('_01') ? 0.3 : 0.7 }));
    return;
  }
  if (name.includes('Ruins')) {
    place(masonryWall(seed, o.L, o.H, o.T, { style: 'ruin', face: o.face, moss: 0.7 }));
    return;
  }
  if (name.startsWith('Cover_')) {
    place(masonryWall(seed, o.L, o.H, o.T, { style: 'sandstone', face: o.face, moss: 0.3 }));
    return;
  }
  // Unknown proxy: plain sandstone block so nothing solid is ever invisible.
  const k = new KitPiece(seed);
  k.block({ size: [s.w, s.h, s.d], color: KIT.sandstone, pattern: 'stone', bevel: 0.03 });
  batch.add(k.build(), at, s.rotY, s.rotX);
}

export interface CentralIslandStats { triangles: number; floorTriangles: number; meshes: number; byKind: Record<string, number> }

/** Kit-built middle island: every collider proxy (except Combat_/Poi_) gets its matching model. */
export function buildCentralIsland(gen: WorldGen): THREE.Group {
  const root = new THREE.Group();
  root.name = 'middle-island';
  const floorBatch = new KitBatch(), structures = new KitBatch();
  const floor = new KitPiece(0xce17a1), decor = new KitPiece(0xdec0a1), ring = new KitPiece(0x5017e1);
  buildFloor(floor, decor);
  const byKind: Record<string, number> = {};
  for (const s of gen.centralStructures) {
    if (/^(Combat_|Poi_)/.test(s.name)) continue;
    const before = structures.triangles + decor.b.vertexCount / 3;
    if (s.shape === 'cylinder') buildCylinder(ring, s);
    else buildBox(structures, decor, s);
    const kind = s.name.replace(/_\d+.*$/, '').replace(/_(East|West|North|South|NorthWest|SouthEast|NE|NW|SE|SW)\b.*$/, '');
    byKind[kind] = (byKind[kind] ?? 0) + structures.triangles + decor.b.vertexCount / 3 - before;
  }
  floorBatch.add(floor.build({ occlusion: 0 }));
  floorBatch.add(decor.build({ occlusion: 0.35, occlusionHeight: 0.3 }));
  structures.add(ring.build({ occlusion: 0.25, occlusionHeight: 0.35 }));
  const floorTriangles = floorBatch.triangles, structureTriangles = structures.triangles;
  const floorMesh = floorBatch.mesh('middle-island-floor', false, true);
  const structureMesh = structures.mesh('middle-island-structures', true, true);
  for (const mesh of [floorMesh, structureMesh]) if (mesh) root.add(mesh);
  root.userData.middleIsland = true;
  root.userData.stats = { triangles: floorTriangles + structureTriangles, floorTriangles, meshes: root.children.length, byKind } satisfies CentralIslandStats;
  return root;
}
