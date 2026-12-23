// The beached wreck ("Strandwrack"), built from the shared block kit.
//
// Every collider in WRECK_PARTS is drawn as exactly that box: hull walls are
// stacked strakes, decks are boards flush with the walk surface, the ramp is a
// cleated gangplank. What makes it read as a ship sits outside the walkable
// volume: a bilge and keel that dig into the sand, frames rising above the
// broken planking, a stem post and bowsprit, a broken topmast with rigging,
// and the torn sail (its own animated mesh, see World.update).
import * as THREE from 'three';
import { WRECK_PARTS } from '@shared/wreck';
import { mulberry32 } from '@shared/rng';
import { BlockBuilder, KIT } from './environment-kit';
import {
  KitFrame, deckSlab, groundShade, kitMesh, lantern, partFrame, plankRamp, rampHandrail, type LocalPart,
} from './landmark-models';

const ROT = Math.PI / 2;
const mix = (a: number, b: number, t: number) => new THREE.Color(a).lerp(new THREE.Color(b), t);

const HULL_WET = mix(KIT.barkDark, KIT.moss, 0.3);
const HULL_DARK = mix(KIT.timberDark, KIT.timber, 0.15);
const HULL = mix(KIT.timberDark, KIT.timber, 0.42);
const HULL_LIGHT = mix(KIT.timberDark, KIT.timber, 0.55);
const DRIFTWOOD = mix(KIT.timberLight, KIT.stoneLight, 0.45);
const WALE = mix(KIT.barkDark, KIT.timberDark, 0.35);
const DECK_TONES = [KIT.plank, mix(KIT.plank, KIT.stoneLight, 0.3), mix(KIT.plank, KIT.timberDark, 0.25), KIT.timber, mix(KIT.plank, KIT.moss, 0.12)];
const BARNACLE = [KIT.stoneLight, KIT.sandstoneLight, KIT.flowerWhite, KIT.stone];

const PARTS: LocalPart[] = WRECK_PARTS.map(p => ({
  name: p.name, x: p.center[0], y: p.center[1], z: p.center[2],
  w: p.size[0], h: p.size[1], d: p.size[2], yaw: p.yaw, pitch: p.pitch ?? 0,
}));
const part = (name: string) => PARTS.find(p => p.name === name);

/** Frame of a wall part with the wall running along local x and +z facing out of the ship. */
function wallFrame(f: KitFrame, p: LocalPart): { frame: KitFrame; L: number; T: number } {
  const base = partFrame(f, p);
  if (p.w >= p.d) {
    const nz = new THREE.Vector3(Math.sin(p.yaw), 0, Math.cos(p.yaw));
    // Interior point: the ship's centre line, a little aft of the bow walls.
    const inside = new THREE.Vector3(Math.min(p.x, 7.4) - p.x, 0, -p.z);
    const out = nz.dot(inside) > 0 ? -1 : 1;
    return { frame: out > 0 ? base : base.child([0, 0, 0], [0, Math.PI, 0]), L: p.w, T: p.d };
  }
  const out = p.x >= 0 ? 1 : -1;
  return { frame: base.child([0, 0, 0], [0, out * ROT, 0]), L: p.d, T: p.w };
}

interface HullOptions {
  /** Frame stubs rising above the broken planking: [x along wall, rise] pairs. */
  ribs?: Array<[number, number]>;
  /** Bilge skirt below the wall (buried in sand on the landward side). */
  skirt?: boolean;
  /** Paint band and barnacles only on the real outer hull. */
  outerHull?: boolean;
}

function hullWall(f: KitFrame, p: LocalPart, options: HullOptions = {}): void {
  const { frame, L, T } = wallFrame(f, p);
  const H = p.h;
  const rng = f.b.rng;
  const n = Math.max(3, Math.round(H / 0.32));
  const sh = H / n;
  // Sheer strake on top, a painted band, a dark wale, then weathered planking.
  const paintRow = options.outerHull && n > 3 ? n - 2 : -1;
  const waleRow = options.outerHull && n > 4 ? n - 3 : -1;
  for (let i = 0; i < n; i++) {
    const y = -H / 2 + sh * (i + 0.5);
    const color = i === n - 1 ? KIT.timber
      : i === paintRow ? KIT.teal
        : i === waleRow ? WALE
          : i === 0 && options.outerHull ? HULL_WET
            : i % 2 ? HULL : HULL_LIGHT;
    frame.block({
      size: [L, sh, T], at: [0, y, 0], color, pattern: 'planks', patternScale: 1.1,
      bevel: L < 2 || !options.outerHull ? 0 : [0.012, 0.022, 0.022], vary: i === paintRow ? 0.09 : 0.06,
      top: i === n - 1 ? { color: KIT.timberLight, pattern: 'planks', threshold: 0.6 } : undefined,
    });
  }
  // Peeled paint: bare timber patches on the painted strake.
  if (paintRow >= 0) {
    const y = -H / 2 + sh * (paintRow + 0.5);
    for (let k = 0; k < Math.max(1, Math.round(L / 2.2)); k++) {
      const len = 0.25 + rng() * 0.7;
      const x = -L / 2 + len / 2 + rng() * (L - len);
      frame.block({ size: [len, sh * (0.45 + rng() * 0.4), 0.012], at: [x, y + (rng() - 0.5) * sh * 0.3, T / 2 + 0.006], color: DRIFTWOOD, bevel: 0, vary: 0.08 });
    }
  }
  // Iron bolts along the wale.
  if (waleRow >= 0) {
    const y = -H / 2 + sh * (waleRow + 0.5);
    for (let x = -L / 2 + 0.4; x < L / 2 - 0.2; x += 1.5) {
      frame.block({ size: [0.06, 0.06, 0.02], at: [x, y, T / 2 + 0.01], color: KIT.ironLight, bevel: 0, detail: true });
    }
  }
  // Barnacles and weed on the waterline strakes.
  if (options.outerHull) {
    const count = Math.round(L * 0.8);
    for (let k = 0; k < count; k++) {
      const s = 0.05 + rng() * 0.06;
      frame.block({ size: [s, s * 0.8, 0.025], at: [-L / 2 + 0.1 + rng() * (L - 0.2), -H / 2 + 0.05 + rng() * rng() * sh * 2.2, T / 2 + 0.012],
        color: BARNACLE[Math.floor(rng() * BARNACLE.length)], bevel: 0, vary: 0.08, detail: true });
    }
    for (let k = 0; k < Math.round(L / 2); k++) {
      const len = 0.4 + rng() * 0.8;
      frame.block({ size: [len, 0.1 + rng() * 0.12, 0.014], at: [-L / 2 + len / 2 + rng() * (L - len), -H / 2 + sh * (0.3 + rng() * 0.5), T / 2 + 0.007],
        color: mix(KIT.moss, KIT.leafDeep, rng() * 0.5), pattern: 'grass', bevel: 0 });
    }
  }
  // Frames show on the inside face, some rising above the lost planking.
  for (let x = -L / 2 + 0.35; x < L / 2 - 0.2; x += 1.25) {
    frame.block({ size: [0.12, H - 0.06, 0.04], at: [x, 0, -T / 2 - 0.015], color: KIT.barkDark, bevel: 0 });
  }
  for (const [x, rise] of options.ribs ?? []) {
    frame.block({ size: [0.14, rise, T * 0.7], at: [x, H / 2 + rise / 2, -0.02], shear: [0, -rise * 0.22], taper: [0.75, 0.8],
      color: rng() < 0.6 ? DRIFTWOOD : HULL_LIGHT, pattern: 'planks', patternScale: 0.5, bevel: 0, vary: 0.06 });
  }
  if (options.skirt) {
    // The turn of the bilge, tucking in under the deck.
    const skirt = frame.child([0, -H / 2, T / 2], [0.5, 0, 0]);
    skirt.block({ size: [L, 1.5, T], at: [0, -0.75, -T / 2], color: HULL_WET, pattern: 'planks', patternScale: 1.1, bevel: 0.03, vary: 0.06 });
  }
}

function crate(frame: KitFrame, w: number, h: number, d: number, body: THREE.ColorRepresentation, trim: THREE.ColorRepresentation): void {
  frame.block({ size: [w, h, d], color: body, pattern: 'planks', patternScale: 0.7, bevel: 0.03, vary: 0.05 });
  // Corner posts and rim battens stand 1.5 cm proud of the boards.
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    frame.block({ size: [0.12, h + 0.01, 0.12], at: [sx * (w / 2 - 0.045), 0, sz * (d / 2 - 0.045)], color: trim, bevel: 0.015 });
  }
  for (const y of [-h / 2 + 0.06, h / 2 - 0.06]) {
    for (const sz of [-1, 1]) frame.block({ size: [w - 0.1, 0.11, 0.03], at: [0, y, sz * (d / 2 + 0.005)], color: trim, bevel: 0 });
    for (const sx of [-1, 1]) frame.block({ size: [0.03, 0.11, d - 0.1], at: [sx * (w / 2 + 0.005), y, 0], color: trim, bevel: 0 });
  }
  // Diagonal brace on the long faces.
  const diag = Math.hypot(w - 0.24, h - 0.24);
  for (const sz of [-1, 1]) {
    frame.block({ size: [diag, 0.1, 0.022], at: [0, 0, sz * (d / 2 + 0.006)], rot: [0, 0, sz * Math.atan2(h - 0.24, w - 0.24)], color: trim, bevel: 0 });
  }
}

/** Pixel-art canvas for the torn sail: panels, a faded stripe, patches, holes and a ragged foot. */
function sailTexture(): THREE.DataTexture {
  const W = 24, H = 16;
  const data = new Uint8Array(W * H * 4);
  const rng = mulberry32(0x5a11);
  const tear = Array.from({ length: W }, (_, x) => Math.floor((Math.sin(x * 1.7) * 0.5 + 0.5) * 2.2 + rng() * 2.6));
  const holes = new Set(['5,6', '6,6', '5,7', '17,4', '18,4', '18,5', '12,10', '20,9']);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      let r = 232, g = 220, b = 186;
      const n = 0.93 + rng() * 0.1;
      if (x % 4 === 0) { r *= 0.9; g *= 0.9; b *= 0.88; }
      if (y === H - 1) { r *= 0.78; g *= 0.74; b *= 0.68; }
      if (y === 10 || y === 11) { r = 196; g = 92; b = 70; }
      if (x >= 14 && x <= 17 && y >= 5 && y <= 8) { r *= 0.86; g *= 0.83; b *= 0.74; }
      if (x >= 3 && x <= 6 && y >= 11 && y <= 13) { r *= 0.88; g *= 0.85; b *= 0.78; }
      // Mildew towards the foot.
      if (y < 4 && rng() < 0.3) { r *= 0.86; g *= 0.88; b *= 0.8; }
      data[i] = Math.min(255, r * n); data[i + 1] = Math.min(255, g * n); data[i + 2] = Math.min(255, b * n);
      data[i + 3] = y < tear[x] || holes.has(`${x},${y}`) ? 0 : 255;
    }
  }
  const texture = new THREE.DataTexture(data, W, H, THREE.RGBAFormat);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  return texture;
}

/** Weathered ship with open routes; structural meshes exactly match the shared proxies. */
export function buildWreck(): THREE.Group {
  const root = new THREE.Group();
  root.name = 'poi-wreck';
  const b = new BlockBuilder(0x3eec);
  const f = new KitFrame(b);

  // --- Decks.
  const lower = part('wreck_lower_deck');
  if (lower) deckSlab(f, lower, { boardsAlongZ: false, board: 0.36, split: false, tones: DECK_TONES });
  const upper = part('wreck_upper_deck');
  if (upper) {
    deckSlab(f, upper, { boardsAlongZ: false, board: 0.38, split: false, tones: DECK_TONES });
    // Deck posts carried by the hull frames (3 cm proud of the inner planking).
    for (const z of [-2.82, 2.82]) {
      const x = upper.x - upper.w / 2 + 0.12;
      f.block({ size: [upper.y - upper.h / 2 - 0.2, 0.2, 0.2], at: [x, (upper.y - upper.h / 2 + 0.2) / 2, z], rot: [0, 0, ROT], color: KIT.barkDark, pattern: 'planks', patternScale: 0.5, bevel: 0.02 });
    }
    lantern(f, [3.1, upper.y - upper.h / 2, -2.5], 0.28);
  }

  // --- Hull walls.
  const walls: Array<[string, HullOptions]> = [
    ['wreck_port_hull', { outerHull: true, skirt: true, ribs: [[1.0, 0.45], [1.95, 0.85], [2.9, 0.4]] }],
    ['wreck_port_bow', { outerHull: true, skirt: true }],
    ['wreck_starboard_stern', { outerHull: true, skirt: true, ribs: [[-2.05, 0.75], [-1.1, 1.05], [-0.15, 0.6], [0.8, 0.95], [1.75, 0.55], [2.25, 0.85]] }],
    ['wreck_starboard_bow', { outerHull: true, skirt: true, ribs: [[-2.25, 0.5]] }],
    ['wreck_bow_port', { outerHull: true, skirt: true }],
    ['wreck_bow_starboard', { outerHull: true, skirt: true }],
    ['wreck_stern_left', { outerHull: true, skirt: true, ribs: [[0.2, 0.55]] }],
    ['wreck_stern_right', { outerHull: true, skirt: true, ribs: [[-0.2, 0.8]] }],
    ['wreck_deck_cover', {}],
  ];
  for (const [name, options] of walls) {
    const p = part(name);
    if (p) hullWall(f, p, options);
  }
  // Keel and broken stern skirt bury the hull in the sand.
  f.block({ size: [15.2, 0.4, 0.45], at: [0.9, -1.45, 0], color: HULL_WET, pattern: 'planks', patternScale: 0.8, bevel: 0.05 });
  f.block({ size: [0.35, 1.5, 4.6], at: [-7.0, -0.72, 0], rot: [0, 0, -0.35], color: HULL_WET, pattern: 'planks', patternScale: 1.1, bevel: 0.03 });
  // Broken frames at the edges of the side breach.
  for (const [x, rise] of [[-1.85, 0.75], [1.85, 0.55]] as const) {
    f.block({ size: [0.14, rise, 0.22], at: [x, 0.2 + rise / 2, 2.98], shear: [0, -rise * 0.25], taper: 0.75, color: DRIFTWOOD, pattern: 'planks', patternScale: 0.5, bevel: 0.02 });
  }

  // --- Iron bulwark on the forecastle (painted teal, rust bleeding through).
  const rail = part('wreck_deck_port_rail');
  if (rail) {
    const fr = partFrame(f, rail);
    fr.block({ size: [rail.w, rail.h, rail.d], color: mix(KIT.teal, KIT.iron, 0.2), pattern: 'metal', patternScale: 0.6, bevel: 0.03, vary: 0.05 });
    fr.block({ size: [rail.w, 0.08, rail.d], at: [0, rail.h / 2 - 0.04, 0], color: KIT.iron, pattern: 'metal', patternScale: 0.4, bevel: 0.02 });
    for (let x = -rail.w / 2 + 0.3; x < rail.w / 2; x += 1.0) {
      fr.block({ size: [0.09, rail.h - 0.1, 0.03], at: [x, -0.04, rail.d / 2 + 0.014], color: KIT.iron, bevel: 0 });
      fr.block({ size: [0.16, 0.35 + b.rng() * 0.3, 0.008], at: [x + 0.2, -0.1, -rail.d / 2 - 0.004], color: KIT.rust, bevel: 0, vary: 0.12 });
      fr.block({ size: [0.16, 0.3 + b.rng() * 0.3, 0.008], at: [x + 0.45, -0.12, rail.d / 2 + 0.004], color: KIT.rust, bevel: 0, vary: 0.12 });
    }
    // A fishing net drying over the bulwark, hanging down the hull with cork floats.
    const net = f.child([rail.x - 0.6, rail.y + rail.h / 2, rail.z - rail.d / 2 - 0.05], [0, 0, 0]);
    const width = 2.4, strand = 0.028;
    for (let i = 0; i <= 8; i++) {
      const x = -width / 2 + (width * i) / 8;
      const len = 1.4 + Math.sin(i * 1.3) * 0.3 + (i % 3) * 0.12;
      net.block({ size: [strand, len, strand], at: [x, -len / 2, 0], color: mix(KIT.rope, KIT.barkDark, 0.35), bevel: 0 });
    }
    for (let j = 0; j < 5; j++) {
      const y = -0.08 - j * 0.3;
      net.block({ size: [width, strand, strand], at: [0, y, -0.004], rot: [0, 0, Math.sin(j) * 0.03], color: mix(KIT.rope, KIT.barkDark, 0.35), bevel: 0 });
    }
    for (let i = 0; i < 5; i++) net.block({ size: [0.12, 0.1, 0.08], at: [-width / 2 + 0.25 + i * 0.48, -0.02, -0.02], color: KIT.banner, bevel: 0.02 });
  }

  // --- Cargo.
  const stern = part('wreck_cargo_stern');
  if (stern) {
    const fr = partFrame(f, stern);
    crate(fr, stern.w, stern.h, stern.d, KIT.plank, KIT.timberDark);
    for (const x of [-0.5, 0.5]) fr.block({ size: [0.05, stern.h + 0.035, stern.d + 0.035], at: [x * stern.w * 0.55, 0.005, 0], color: KIT.rope, bevel: 0 });
    fr.block({ size: [0.55, 0.3, 0.012], at: [-0.35, 0.05, stern.d / 2 + 0.03], color: KIT.bannerRed, bevel: 0 });
  }
  const mid = part('wreck_cargo_mid');
  if (mid) {
    const fr = partFrame(f, mid);
    const lowH = 0.8, topH = mid.h - lowH;
    crate(fr.child([0, -mid.h / 2 + lowH / 2, 0]), mid.w, lowH, mid.d, mix(KIT.plank, KIT.stoneLight, 0.25), KIT.timberDark);
    const chest = fr.child([0, mid.h / 2 - topH / 2, 0]);
    chest.block({ size: [mid.w, topH, mid.d], color: KIT.teal, pattern: 'planks', patternScale: 0.6, bevel: 0.04, vary: 0.06 });
    for (const x of [-0.45, 0, 0.45]) chest.block({ size: [0.07, topH + 0.02, mid.d + 0.02], at: [x * mid.w, 0, 0], color: KIT.iron, pattern: 'metal', patternScale: 0.4, bevel: 0.01 });
    chest.block({ size: [0.16, 0.2, 0.03], at: [0.2, 0.02, mid.d / 2 + 0.012], color: KIT.brass, bevel: 0.01 });
  }

  // --- Gangplank to the forecastle.
  const ramp = part('wreck_access_ramp');
  if (ramp) {
    const rf = plankRamp(f, ramp, { cleat: 0.42, stringer: 0.13 });
    rampHandrail(f, rf, ramp, 1, { posts: 3, rope: true, height: 0.9, from: -ramp.d / 2 + 1.4 });
    const s = ramp.d / 2 - 0.8;
    rf.block({ size: [ramp.w + 0.1, 0.14, 0.18], at: [0, -ramp.h / 2 - 0.07, s], color: KIT.barkDark, bevel: 0.02 });
    for (const side of [-1, 1]) {
      const top = f.local(rf.point([side * 0.85, -ramp.h / 2 - 0.14, s]));
      f.beam([top[0], -0.8, top[2]], top, [0.14, 0.14], { color: KIT.barkDark, bevel: 0.02 });
    }
  }

  // --- Mast, broken topmast, yard and rigging.
  const mast = part('wreck_mast');
  let sailAt: [number, number, number] = [-0.6, 5.62, -2.22];
  if (mast) {
    const { x, y, z, h } = mast;
    const top = y + h / 2;
    f.block({ size: [h, mast.w, mast.d], at: [x, y, z], rot: [0, 0, ROT], color: KIT.timber, pattern: 'planks', patternScale: 0.6, bevel: 0.12, vary: 0.04 });
    for (const hy of [1.7, 3.4, 5.1, 6.8]) f.block({ size: [mast.w + 0.04, 0.1, mast.d + 0.04], at: [x, hy, z], color: hy > 4 ? KIT.rust : KIT.iron, pattern: 'metal', patternScale: 0.4, bevel: 0.13 });
    f.block({ size: [mast.w + 0.12, 0.2, mast.d + 0.12], at: [x, 0.3, z], color: KIT.barkDark, bevel: 0.1 });
    // Snapped topmast lashed to the stump, leaning out.
    f.beam([x + 0.12, top - 0.9, z + 0.05], [x + 0.55, top + 1.5, z + 0.18], [0.22, 0.22], { color: DRIFTWOOD, pattern: 'planks', patternScale: 0.5, bevel: 0.05 });
    f.block({ size: [0.14, 0.35, 0.12], at: [x + 0.6, top + 1.72, z + 0.2], rot: [0.1, 0.4, -0.3], taper: 0.3, color: KIT.cutWood, bevel: 0 });
    for (const ly of [top - 0.75, top - 0.35]) f.block({ size: [0.5, 0.06, 0.48], at: [x + 0.06, ly, z + 0.02], color: KIT.rope, bevel: 0.1 });
    // Yard hangs crooked from its parrel; the sail mesh hangs below it.
    const yardL: [number, number, number] = [x - 2.7, 7.4, z + 0.36], yardR: [number, number, number] = [x + 2.7, 7.12, z + 0.36];
    f.beam(yardL, yardR, [0.17, 0.17], { color: KIT.timber, pattern: 'planks', patternScale: 0.5, bevel: 0.03 }, 0.1);
    f.block({ size: [0.5, 0.22, 0.5], at: [x, 7.26, z + 0.2], color: KIT.rope, bevel: 0.08 });
    f.rope([x, top - 0.25, z], yardL, 0.04, { segments: 2 });
    f.rope([x, top - 0.25, z], yardR, 0.04, { segments: 2 });
    sailAt = [x, 5.62, z + 0.38];
    // Shrouds to the port wall and a forestay to the stem head.
    for (const sx of [-2.4, 1.3]) {
      f.rope([x, top - 0.5, z - 0.1], [sx, 2.45, -3.0], 0.03, { segments: 2, width: 0.04 });
      f.block({ size: [0.14, 0.14, 0.08], at: [sx, 2.47, -3.0], color: KIT.barkDark, bevel: 0.03 });
    }
    f.rope([x, top - 0.4, z + 0.1], [9.25, 3.45, 0], 0.22, { segments: 5, width: 0.04 });
  }

  // --- Bow: stem post and a snapped bowsprit.
  f.beam([8.8, -1.4, 0], [9.32, 3.5, 0], [0.34, 0.36], { color: KIT.barkDark, pattern: 'planks', patternScale: 0.5, bevel: 0.04 });
  f.beam([9.0, 2.8, 0], [11.7, 3.9, 0], [0.24, 0.24], { color: DRIFTWOOD, pattern: 'planks', patternScale: 0.5, bevel: 0.04 });
  f.block({ size: [0.3, 0.16, 0.18], at: [11.82, 3.97, 0.02], rot: [0.2, 0, 0.5], taper: 0.4, color: KIT.cutWood, bevel: 0 });
  f.block({ size: [0.42, 0.12, 0.44], at: [9.35, 3.18, 0], rot: [0, 0, 0.38], color: KIT.iron, bevel: 0.03 });
  f.rope([11.4, 3.78, 0], [9.2, 0.9, 0], 0.15, { segments: 3, width: 0.04 });

  // --- Bow lantern on the forecastle bulwark.
  const cover = part('wreck_deck_cover');
  if (cover) {
    const ty = cover.y + cover.h / 2, z = cover.z - cover.d / 2 + 0.4;
    f.beam([cover.x, ty - 0.2, z], [cover.x, ty + 0.95, z], [0.08, 0.08], { color: KIT.iron, bevel: 0 });
    f.beam([cover.x, ty + 0.85, z], [cover.x + 0.36, ty + 0.85, z], [0.05, 0.05], { color: KIT.iron, bevel: 0 });
    lantern(f, [cover.x + 0.32, ty + 0.83, z], 0.12, 0.9);
  }

  // --- Stern lantern and a coiled line by the mast.
  const sl = part('wreck_stern_left');
  if (sl) {
    const ty = sl.y + sl.h / 2;
    f.beam([sl.x, ty - 0.3, sl.z], [sl.x, ty + 1.15, sl.z], [0.08, 0.08], { color: KIT.iron, bevel: 0 });
    f.beam([sl.x, ty + 1.05, sl.z], [sl.x - 0.38, ty + 1.05, sl.z], [0.05, 0.05], { color: KIT.iron, bevel: 0 });
    lantern(f, [sl.x - 0.34, ty + 1.03, sl.z], 0.12, 0.9);
  }
  for (let i = 0; i < 3; i++) {
    const s = 0.74 - i * 0.12;
    f.block({ size: [s, 0.07, s], at: [-1.75, 0.235 + i * 0.065, -1.95], rot: [0, i * 0.4, 0], color: i % 2 ? mix(KIT.rope, KIT.barkDark, 0.2) : KIT.rope, bevel: s * 0.28 });
  }

  const geometry = b.build({ occlusion: 0, topLift: 0.03 });
  groundShade(geometry, -0.3, 0.9, 0.3);
  geometry.name = 'poi-wreck-kit';
  root.add(kitMesh(geometry, 'poi-wreck-body'));

  // --- The torn sail (deformed every frame by World.update; keep restPositions).
  const sailGeo = new THREE.PlaneGeometry(4.8, 3.1, 12, 8);
  const sail = new THREE.Mesh(sailGeo, new THREE.MeshLambertMaterial({
    map: sailTexture(), alphaTest: 0.5, side: THREE.DoubleSide,
  }));
  sail.name = 'wreck-torn-sail';
  sail.position.set(...sailAt);
  sail.rotation.z = -0.05;
  sail.castShadow = true;
  sail.receiveShadow = true;
  sail.userData.restPositions = Float32Array.from(sailGeo.attributes.position.array);
  root.add(sail);
  return root;
}
