// Shared art kit for every environment asset.
//
// The islanders are built from chunky, chamfered blocks. The world uses the
// same vocabulary: each prop is merged from chamfered blocks. Every block
// carries a vertex colour (palette tone, sun-facing lift, ground occlusion)
// and a tiny 16 px "pixel" pattern (bark, planks, bricks, leaves …) sampled
// from one procedurally generated atlas. One shared material and one texture
// serve the whole island, so a forest of instanced trees still costs a single
// draw call per silhouette.
import * as THREE from 'three';
import { mulberry32, type Rng } from '@shared/rng';

/** World size of one pattern tile (16 texels): 1 m, i.e. one "pixel" ≈ 6 cm. */
export const KIT_TILE_SIZE = 1;

export type KitPattern =
  | 'none' | 'leaves' | 'bark' | 'stone' | 'brick' | 'planks' | 'metal' | 'sand'
  | 'grass' | 'shingle' | 'thatch' | 'cloth' | 'concrete' | 'cobble' | 'rings' | 'speckle';

const PATTERN_INDEX: Record<KitPattern, number> = {
  none: 0, leaves: 1, bark: 2, stone: 3, brick: 4, planks: 5, metal: 6, sand: 7,
  grass: 8, shingle: 9, thatch: 10, cloth: 11, concrete: 12, cobble: 13, rings: 14, speckle: 15,
};

/** Atlas tile of a pattern, for geometry built outside BlockBuilder (terrain). */
export const kitTileIndex = (pattern: KitPattern): number => PATTERN_INDEX[pattern];

/** Atlas value scale: stored byte / 255 * ATLAS_GAIN = brightness multiplier. */
const ATLAS_GAIN = 1.6;
const TEX = 16;

// ---------------------------------------------------------------------------
// Pattern atlas (pure data: works in Node tests without a DOM)
// ---------------------------------------------------------------------------

type PatternFn = (x: number, y: number, rng: Rng, cache: Float32Array) => number;

const hash2 = (x: number, y: number, seed: number) => {
  let h = Math.imul(x + 374761393 * (seed + 1), 668265263) ^ Math.imul(y + 1442695041, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

/** Each generator returns a brightness multiplier around 1 for texel (x, y), y down. */
const PATTERNS: Record<Exclude<KitPattern, 'none'>, PatternFn> = {
  leaves: (x, y) => {
    // Clumped leaf blobs with dark gaps and bright sun specks.
    const cx = Math.floor(x / 2), cy = Math.floor(y / 2);
    const clump = hash2(cx, cy, 11);
    const fine = hash2(x, y, 12);
    if (clump < 0.16) return 0.7 + fine * 0.06;
    if (fine > 0.9) return 1.17;
    return 0.92 + clump * 0.14 + (fine - 0.5) * 0.05;
  },
  bark: (x, y) => {
    // Vertical fibres, deep crevices every few texels, a few knots.
    const column = hash2(x, 0, 21);
    const crevice = (x + Math.floor(hash2(0, Math.floor(y / 5), 22) * 3)) % 5 === 0;
    const knot = Math.hypot(x - 10.5, y - 6.5) < 1.6;
    if (knot) return 0.74;
    if (crevice) return 0.72 + hash2(x, y, 23) * 0.06;
    return 0.93 + column * 0.12 + (hash2(x, y, 24) - 0.5) * 0.06;
  },
  stone: (x, y) => {
    // Mottled 2×2 cells plus two hairline cracks.
    const cell = hash2(Math.floor(x / 2), Math.floor(y / 2), 31);
    const crackA = Math.abs(y - (4 + x * 0.45)) < 0.5 && x > 2 && x < 11;
    const crackB = Math.abs(x - (12 - y * 0.3)) < 0.5 && y > 8 && y < 15;
    if (crackA || crackB) return 0.74;
    return 0.92 + cell * 0.14 + (hash2(x, y, 32) - 0.5) * 0.05;
  },
  brick: (x, y) => {
    // 8×4 texel bricks (50×25 cm), staggered courses, recessed mortar.
    const row = Math.floor(y / 4);
    const offset = row % 2 ? 4 : 0;
    const col = Math.floor((x + offset) / 8);
    if (y % 4 === 3 || (x + offset) % 8 === 7) return 0.72;
    const tone = hash2(col, row, 41);
    const edgeLight = y % 4 === 0 ? 1.05 : 1;
    return (0.9 + tone * 0.16 + (hash2(x, y, 42) - 0.5) * 0.04) * edgeLight;
  },
  planks: (x, y) => {
    // 4-texel boards with dark gaps, long grain and nail heads at the ends.
    const board = Math.floor(y / 4);
    if (y % 4 === 3) return 0.66;
    const tone = hash2(board, 0, 51);
    const grain = hash2(Math.floor(x / 3), y, 52);
    const nail = (x === 1 || x === 14) && y % 4 === 1;
    if (nail) return 0.6;
    return 0.9 + tone * 0.14 + (grain - 0.5) * 0.07 + (y % 4 === 0 ? 0.04 : 0);
  },
  metal: (x, y) => {
    // Riveted panels with a seam and a faint brushed streak.
    if (x === 0 || y === 0) return 0.76;
    if ((x === 2 || x === 13) && (y === 2 || y === 13)) return 1.22;
    return 0.97 + (hash2(x, Math.floor(y / 4), 61) - 0.5) * 0.08;
  },
  sand: (x, y) => {
    const v = hash2(x, y, 71);
    return v > 0.93 ? 1.12 : v < 0.08 ? 0.86 : 0.97 + (v - 0.5) * 0.06;
  },
  grass: (x, y) => {
    // Speckled turf: light blade tips and dark roots.
    const v = hash2(x, y, 81);
    const blade = hash2(x, Math.floor(y / 3), 82) > 0.78;
    if (blade) return 1.12;
    return v < 0.12 ? 0.84 : 0.95 + v * 0.08;
  },
  shingle: (x, y) => {
    // Overlapping roof tiles: light upper lip, shadowed lower edge.
    const row = Math.floor(y / 4);
    const offset = row % 2 ? 2 : 0;
    const tile = Math.floor((x + offset) / 4);
    const v = y % 4;
    const tone = hash2(tile, row, 91);
    const edge = (x + offset) % 4 === 3 ? 0.84 : 1;
    return (v === 0 ? 1.1 : v === 3 ? 0.74 : 0.94 + tone * 0.1) * edge;
  },
  thatch: (x, y) => {
    const strand = hash2(x, Math.floor(y / 6 + hash2(x, 0, 101) * 2), 102);
    const band = y % 8 === 7 ? 0.76 : 1;
    return (0.86 + strand * 0.24) * band;
  },
  cloth: (x, y) => ((x + y) % 2 === 0 ? 1.03 : 0.95) * (0.97 + hash2(x >> 2, y >> 2, 111) * 0.06),
  concrete: (x, y) => {
    const pore = hash2(x, y, 121) > 0.95 ? 0.8 : 1;
    const stain = 0.94 + hash2(x >> 3, y >> 2, 122) * 0.1;
    return pore * stain * (y === 15 ? 0.85 : 1);
  },
  cobble: (x, y) => {
    // Rounded cobbles on a 4-texel grid with dark joints.
    const cx = Math.floor((x + (Math.floor(y / 4) % 2) * 2) / 4), cy = Math.floor(y / 4);
    const lx = ((x + (cy % 2) * 2) % 4) - 1.5, ly = (y % 4) - 1.5;
    const r = Math.hypot(lx, ly);
    if (r > 1.9) return 0.68;
    return (0.92 + hash2(cx, cy, 131) * 0.18) * (ly < 0 ? 1.06 : 0.96);
  },
  rings: (x, y) => {
    // Sawn log end: concentric growth rings.
    const r = Math.hypot(x - 7.5, y - 7.5);
    if (r > 7.2) return 0.7;
    return Math.floor(r) % 2 ? 0.92 : 1.06;
  },
  speckle: (x, y) => {
    const v = hash2(x, y, 141);
    return v > 0.9 ? 1.1 : v < 0.1 ? 0.88 : 1;
  },
};

let atlas: THREE.DataTexture | null = null;

/** 64×64 atlas of 4×4 pattern tiles; tile 0 is neutral. */
export function kitAtlas(): THREE.DataTexture {
  if (atlas) return atlas;
  const size = TEX * 4;
  const data = new Uint8Array(size * size * 4);
  const rng = mulberry32(0x5eed);
  const cache = new Float32Array(TEX * TEX);
  for (const [name, index] of Object.entries(PATTERN_INDEX)) {
    const fn = name === 'none' ? null : PATTERNS[name as Exclude<KitPattern, 'none'>];
    const ox = (index % 4) * TEX, oy = Math.floor(index / 4) * TEX;
    for (let y = 0; y < TEX; y++) {
      for (let x = 0; x < TEX; x++) {
        const value = fn ? fn(x, y, rng, cache) : 1;
        // Row 0 of a DataTexture is v = 0; flip so patterns are authored top-down.
        const p = ((oy + (TEX - 1 - y)) * size + ox + x) * 4;
        const byte = Math.max(0, Math.min(255, Math.round((value / ATLAS_GAIN) * 255)));
        data[p] = data[p + 1] = data[p + 2] = byte;
        data[p + 3] = 255;
      }
    }
  }
  atlas = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  atlas.name = 'environment-kit-atlas';
  atlas.magFilter = THREE.NearestFilter;
  atlas.minFilter = THREE.NearestFilter;
  atlas.generateMipmaps = false;
  atlas.needsUpdate = true;
  atlas.userData.assetShared = true;
  return atlas;
}

// ---------------------------------------------------------------------------
// Shared material
// ---------------------------------------------------------------------------

const kitUniforms = {
  kitAtlas: { value: null as THREE.Texture | null },
  /** Pattern contrast fades out between these view depths (avoids shimmer). */
  kitFade: { value: new THREE.Vector2(26, 70) },
  kitGlow: { value: 1 },
};

/** Night/torch glow strength for 'glow' blocks (set by the lighting rig). */
export function setKitGlow(strength: number): void {
  kitUniforms.kitGlow.value = strength;
}

function patchKitShader(shader: THREE.WebGLProgramParametersWithUniforms): void {
  kitUniforms.kitAtlas.value = kitAtlas();
  Object.assign(shader.uniforms, kitUniforms);
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', `#include <common>
      attribute float kitTile;
      attribute vec2 kitUv;
      varying float vKitTile;
      varying vec2 vKitUv;
      varying float vKitDepth;`)
    .replace('#include <project_vertex>', `#include <project_vertex>
      vKitTile = kitTile;
      vKitUv = kitUv;
      vKitDepth = -mvPosition.z;`);
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>
      uniform sampler2D kitAtlas;
      uniform vec2 kitFade;
      uniform float kitGlow;
      varying float vKitTile;
      varying vec2 vKitUv;
      varying float vKitDepth;`)
    .replace('#include <color_fragment>', `#include <color_fragment>
      float kitPattern = mod(vKitTile + 0.5, 16.0) - 0.5;
      if (kitPattern > 0.5) {
        vec2 kitCell = vec2(mod(kitPattern, 4.0), floor(kitPattern / 4.0 + 0.01));
        vec2 kitLocal = clamp(fract(vKitUv), 0.5 / 16.0, 15.5 / 16.0);
        float kitDetail = texture2D(kitAtlas, (kitCell + kitLocal) * 0.25).r * ${ATLAS_GAIN.toFixed(2)};
        float kitNear = 1.0 - smoothstep(kitFade.x, kitFade.y, vKitDepth);
        diffuseColor.rgb *= mix(1.0, kitDetail, kitNear);
      }`)
    .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      if (vKitTile > 15.5) totalEmissiveRadiance += diffuseColor.rgb * kitGlow;`);
}

let sharedMaterial: THREE.MeshLambertMaterial | null = null;

/** The one material every kit-built asset shares. */
export function kitMaterial(): THREE.MeshLambertMaterial {
  if (sharedMaterial) return sharedMaterial;
  sharedMaterial = new THREE.MeshLambertMaterial({ name: 'environment-kit', vertexColors: true });
  sharedMaterial.onBeforeCompile = patchKitShader;
  sharedMaterial.customProgramCacheKey = () => 'environment-kit-v1';
  sharedMaterial.userData.assetShared = true;
  return sharedMaterial;
}

// ---------------------------------------------------------------------------
// Chamfered block builder
// ---------------------------------------------------------------------------

export type Vec3 = readonly [number, number, number];

export interface BlockSpec {
  /** Full width, height, depth before taper. */
  size: Vec3;
  /** Centre of the block. */
  at?: Vec3;
  /** Euler rotation (order YXZ), radians. */
  rot?: Vec3;
  color: THREE.ColorRepresentation;
  pattern?: KitPattern;
  /** Self-lit (lanterns, embers, windows at night). */
  glow?: boolean;
  /** Absolute chamfer (or per-axis [x, y, z] insets); default 12 % of the smallest side, capped at 6 cm. */
  bevel?: number | readonly [number, number, number];
  /** Scale of the top face in x/z (trunks, spires, roofs). */
  taper?: number | readonly [number, number];
  /** Offset of the top face in x/z (leaning blocks). */
  shear?: readonly [number, number];
  /** Colour variance of this block, default 0.05. */
  vary?: number;
  /** Skip faces pointing straight down (resting on ground; saves triangles). */
  open?: boolean;
  /** Pattern scale multiplier (2 = pattern twice as large). */
  patternScale?: number;
  /** Different colour/pattern on upward faces (moss, turf, snow-like caps). */
  top?: { color: THREE.ColorRepresentation; pattern?: KitPattern; threshold?: number };
  /** Small ornament: dropped from the coarse (distant LOD) build. */
  detail?: boolean;
}

const tmpV = new THREE.Vector3();
const tmpN = new THREE.Vector3();
const tmpE = new THREE.Euler();
const tmpQ = new THREE.Quaternion();
const tmpM = new THREE.Matrix4();
const tmpNM = new THREE.Matrix3();
const tmpCol = new THREE.Color();
const SUN = new THREE.Vector3(0.45, 0.85, 0.3).normalize();

/**
 * Accumulates blocks into one non-indexed geometry: position, normal, color,
 * kitUv (pattern coordinates, in tiles) and kitTile (pattern index; +16 = glow).
 */
export class BlockBuilder {
  private pos: number[] = [];
  private nor: number[] = [];
  private col: number[] = [];
  private uv: number[] = [];
  private tile: number[] = [];
  readonly rng: Rng;
  /** Coarse build for distant LOD: no chamfers, no detail blocks, same rng stream. */
  readonly coarse: boolean;

  constructor(seed: number, options: { coarse?: boolean } = {}) {
    this.rng = mulberry32(seed);
    this.coarse = options.coarse ?? false;
  }

  get vertexCount(): number {
    return this.pos.length / 3;
  }

  /** Random number in [a, b). */
  range(a: number, b: number): number {
    return a + this.rng() * (b - a);
  }

  block(spec: BlockSpec): this {
    const [w, h, d] = spec.size;
    const hx = w / 2, hy = h / 2, hz = d / 2;
    // Per-axis chamfer inset: [x, y, z]. A large x/z and tiny y inset gives an
    // octagonal prism (barrels, posts) instead of a pillowy box.
    const requested = spec.bevel ?? Math.min(0.06, Math.min(w, h, d) * 0.12);
    const [rx, ry, rz] = typeof requested === 'number' ? [requested, requested, requested] : requested;
    const ex = this.coarse ? 0 : Math.min(rx, hx * 0.45);
    const ey = this.coarse ? 0 : Math.min(ry, hy * 0.45);
    const ez = this.coarse ? 0 : Math.min(rz, hz * 0.45);
    const e = Math.max(ex, ey, ez);
    const taper = typeof spec.taper === 'number' ? [spec.taper, spec.taper] : spec.taper ?? [1, 1];
    const shear = spec.shear ?? [0, 0];
    const vary = spec.vary ?? 0.05;
    const base = tmpCol.set(spec.color).clone();
    const jitter = 1 - vary + this.rng() * vary * 2;
    // Tiny hue drift keeps neighbouring blocks from reading as one flat plane.
    base.offsetHSL((this.rng() - 0.5) * vary * 0.25, 0, 0).multiplyScalar(jitter);
    const tileIndex = PATTERN_INDEX[spec.pattern ?? 'none'] + (spec.glow ? 16 : 0);
    const topBase = spec.top ? new THREE.Color(spec.top.color).multiplyScalar(1 - vary + this.rng() * vary * 2) : null;
    // Random draws above happen either way, so coarse and fine builds match.
    if (this.coarse && spec.detail) return this;
    const pscale = (spec.patternScale ?? 1) * KIT_TILE_SIZE;
    // Shape a local vertex: taper and shear the upper half.
    const shape = (x: number, y: number, z: number, out: THREE.Vector3) => {
      const t = (y + hy) / (2 * hy || 1);
      const sx = 1 + (taper[0] - 1) * t, sz = 1 + (taper[1] - 1) * t;
      return out.set(x * sx + shear[0] * t, y, z * sz + shear[1] * t);
    };
    // 24 chamfer vertices: for each corner, one point on each adjacent face.
    const corner = (sx: number, sy: number, sz: number, axis: 0 | 1 | 2): [number, number, number] => [
      sx * (axis === 0 ? hx : hx - ex), sy * (axis === 1 ? hy : hy - ey), sz * (axis === 2 ? hz : hz - ez),
    ];
    const polys: Array<{ pts: Array<[number, number, number]>; kind: 'face' | 'edge' | 'corner'; axis: number }> = [];
    // Main faces.
    for (const axis of [0, 1, 2] as const) {
      for (const s of [-1, 1]) {
        const pts: Array<[number, number, number]> = [];
        for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
          const sgn: [number, number, number] = axis === 0 ? [s, a, b] : axis === 1 ? [a, s, b] : [a, b, s];
          pts.push(corner(sgn[0], sgn[1], sgn[2], axis));
        }
        polys.push({ pts, kind: 'face', axis });
      }
    }
    if (e > 1e-4) {
      // Edge bevels: between two faces along the third axis.
      for (const [a1, a2] of [[0, 1], [0, 2], [1, 2]] as const) {
        const a3 = 3 - a1 - a2;
        for (const s1 of [-1, 1]) for (const s2 of [-1, 1]) {
          const pts: Array<[number, number, number]> = [];
          for (const s3 of [-1, 1]) {
            const sg = [0, 0, 0];
            sg[a1] = s1; sg[a2] = s2; sg[a3] = s3;
            pts.push(corner(sg[0], sg[1], sg[2], a1 as 0 | 1 | 2));
            pts.push(corner(sg[0], sg[1], sg[2], a2 as 0 | 1 | 2));
          }
          // Order: a1(s3-), a2(s3-), a2(s3+), a1(s3+)
          polys.push({ pts: [pts[0], pts[1], pts[3], pts[2]], kind: 'edge', axis: a3 });
        }
      }
      // Corner triangles.
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
        polys.push({ pts: [corner(sx, sy, sz, 0), corner(sx, sy, sz, 1), corner(sx, sy, sz, 2)], kind: 'corner', axis: 1 });
      }
    }
    const at = spec.at ?? [0, 0, 0];
    const rot = spec.rot ?? [0, 0, 0];
    tmpQ.setFromEuler(tmpE.set(rot[0], rot[1], rot[2], 'YXZ'));
    tmpM.compose(tmpV.set(at[0], at[1], at[2]), tmpQ, new THREE.Vector3(1, 1, 1));
    tmpNM.getNormalMatrix(tmpM);
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
    const centroid = new THREE.Vector3();
    for (const poly of polys) {
      const pts = poly.pts.map(p => shape(p[0], p[1], p[2], new THREE.Vector3()));
      // Outward direction: the centroid of the unshaped polygon, seen from the
      // box centre. (Taper and shear tilt faces but never turn them inside out.)
      centroid.set(0, 0, 0);
      poly.pts.forEach(p => centroid.add(tmpV.set(p[0], p[1], p[2])));
      // Fan triangulation with outward winding.
      a.copy(pts[0]); b.copy(pts[1]); c.copy(pts[2]);
      tmpN.subVectors(b, a).cross(c.clone().sub(a)).normalize();
      if (tmpN.dot(centroid) < 0) pts.reverse();
      a.copy(pts[0]); b.copy(pts[1]); c.copy(pts[2]);
      tmpN.subVectors(b, a).cross(c.clone().sub(a)).normalize();
      if (spec.open && poly.kind === 'face' && tmpN.y < -0.9) continue;
      // World-space normal for shading decisions.
      const wn = tmpN.clone().applyMatrix3(tmpNM).normalize();
      const shade = this.shade(wn, poly.kind);
      const capped = spec.top && wn.y > (spec.top.threshold ?? 0.55);
      const color = (capped ? topBase! : base).clone().multiplyScalar(shade);
      const faceTile = capped ? PATTERN_INDEX[spec.top!.pattern ?? 'grass'] : tileIndex;
      // Pattern projection: drop the dominant local axis.
      const ax = Math.abs(tmpN.x), ay = Math.abs(tmpN.y), az = Math.abs(tmpN.z);
      const project = (p: THREE.Vector3): [number, number] => {
        if (ay >= ax && ay >= az) return [(p.x + hx) / pscale, (p.z + hz) / pscale];
        if (ax >= az) return [(p.z + hz) / pscale, (p.y + hy) / pscale];
        return [(p.x + hx) / pscale, (p.y + hy) / pscale];
      };
      for (let i = 1; i < pts.length - 1; i++) {
        for (const p of [pts[0], pts[i], pts[i + 1]]) {
          const uv = project(p);
          const wp = p.clone().applyMatrix4(tmpM);
          this.pos.push(wp.x, wp.y, wp.z);
          this.nor.push(wn.x, wn.y, wn.z);
          this.col.push(color.r, color.g, color.b);
          this.uv.push(uv[0], uv[1]);
          this.tile.push(faceTile);
        }
      }
    }
    return this;
  }

  /** Face shading: sky light from above, shadowed undersides, lit chamfers. */
  private shade(n: THREE.Vector3, kind: 'face' | 'edge' | 'corner'): number {
    let s = 1;
    if (n.y > 0.7) s *= 1.08;
    else if (n.y < -0.7) s *= 0.68;
    else if (n.y < -0.2) s *= 0.84;
    // Bevels that face the sky catch a rim of light, like the character's.
    if (kind !== 'face') s *= n.y > 0.2 ? 1.14 : n.y < -0.2 ? 0.86 : 1.04;
    s *= 0.94 + Math.max(0, n.dot(SUN)) * 0.1;
    return s;
  }

  /** Add an arbitrary triangle list (e.g. palm fronds) with flat normals. */
  triangles(points: ReadonlyArray<Vec3>, color: THREE.ColorRepresentation, pattern: KitPattern = 'none', vary = 0.05): this {
    const base = tmpCol.set(color).clone().multiplyScalar(1 - vary + this.rng() * vary * 2);
    const tileIndex = PATTERN_INDEX[pattern];
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
    for (let i = 0; i + 2 < points.length; i += 3) {
      a.set(...points[i]); b.set(...points[i + 1]); c.set(...points[i + 2]);
      const n = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
      const shade = this.shade(n, 'face');
      const col = base.clone().multiplyScalar(shade);
      for (const p of [a, b, c]) {
        this.pos.push(p.x, p.y, p.z);
        this.nor.push(n.x, n.y, n.z);
        this.col.push(col.r, col.g, col.b);
        this.uv.push(p.x + p.z, p.y);
        this.tile.push(tileIndex);
      }
    }
    return this;
  }

  /**
   * Finish: ground occlusion darkens vertices near the base, an optional
   * vertical gradient brightens toward the top, then the arrays become a
   * BufferGeometry.
   */
  build(options: { occlusion?: number; occlusionHeight?: number; topLift?: number } = {}): THREE.BufferGeometry {
    const occlusion = options.occlusion ?? 0.3;
    const occlusionHeight = options.occlusionHeight ?? 0.9;
    const topLift = options.topLift ?? 0;
    let minY = Infinity, maxY = -Infinity;
    for (let i = 1; i < this.pos.length; i += 3) {
      minY = Math.min(minY, this.pos[i]);
      maxY = Math.max(maxY, this.pos[i]);
    }
    const span = Math.max(0.001, maxY - minY);
    for (let v = 0; v < this.pos.length / 3; v++) {
      const y = this.pos[v * 3 + 1] - minY;
      const t = Math.min(1, y / occlusionHeight);
      let k = 1 - occlusion * (1 - t * t * (3 - 2 * t));
      k *= 1 + topLift * (y / span - 0.5);
      this.col[v * 3] *= k; this.col[v * 3 + 1] *= k; this.col[v * 3 + 2] *= k;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('kitUv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('kitTile', new THREE.Float32BufferAttribute(this.tile, 1));
    g.computeBoundingBox();
    g.computeBoundingSphere();
    return g;
  }
}

/** Convenience: colour helper with HSL nudges, e.g. tone(0x6b4a2e, 0.1) = 10 % lighter. */
export function tone(hex: number, lighten = 0, hueShift = 0): THREE.Color {
  const c = new THREE.Color(hex);
  c.offsetHSL(hueShift, 0, 0);
  return lighten >= 0 ? c.lerp(new THREE.Color(0xffffff), lighten) : c.multiplyScalar(1 + lighten);
}

/** The island palette: one family of warm, slightly desaturated tones. */
export const KIT = {
  // foliage
  leafDeep: 0x2f6b34, leaf: 0x4c8f3a, leafLight: 0x79b247, leafSun: 0xa9cf58,
  autumn: 0xd08a2e, autumnDeep: 0xa65a24, blossom: 0xe9a0b4,
  pineDeep: 0x1e5240, pine: 0x2b6d4f, pineLight: 0x4a8f5d, snowless: 0x6fa563,
  palm: 0x4f9a3c, palmLight: 0x8fc152, palmDry: 0xb8a25a,
  bush: 0x3f7f35, bushLight: 0x6aa843, berry: 0xd2443a, flowerWhite: 0xf3ead2,
  flowerYellow: 0xf1c33a, flowerPink: 0xe47a96, flowerBlue: 0x7f8fe0,
  grassRoot: 0x3c6c2a, grass: 0x5f9636, grassTip: 0xa6c95c,
  // wood
  barkDark: 0x5a3c27, bark: 0x7a5233, barkLight: 0x9b6d43, birch: 0xe8e2d0,
  palmBark: 0x9c7c52, palmBarkDark: 0x7a5d3b, timber: 0xa77b4c, timberLight: 0xc49a63,
  timberDark: 0x6e4b2f, cutWood: 0xddb67a, plank: 0xb0855a,
  // stone
  stoneDark: 0x6d675e, stone: 0x8e877a, stoneLight: 0xb4ab98, sandstone: 0xcbb898,
  sandstoneLight: 0xe0d2b4, sandstoneDark: 0xa99778, moss: 0x6f9a3e, mossLight: 0x8db650,
  slate: 0x56606a, cobble: 0x8f8a80,
  // ground
  sand: 0xe6cf98, sandWet: 0xbfa575, dirt: 0x9a7650, dirtDark: 0x7a5a3c,
  // built
  roofRed: 0xb4533a, roofTeal: 0x3e7f80, roofSlate: 0x4e5c66, plaster: 0xe4d6b6,
  iron: 0x3b4246, ironLight: 0x67737a, rust: 0xa5532f, brass: 0xc9a04a,
  canvas: 0xe8dbb6, canvasDark: 0xc4b38a, rope: 0xcaa874, teal: 0x2f7d7f,
  concrete: 0xa9a59a, concreteDark: 0x86837a, banner: 0xe0a23a, bannerRed: 0xc3473b,
  ember: 0xff9a3c, lamp: 0xffd690, glass: 0x9fd3d6,
} as const;
