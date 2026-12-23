// Landmark upgrades and dressing, built from the shared block kit.
//
// Authoritative solids (poi-upgrade-* boxes and the Poi_gate pillars/lintels)
// are each one kit mesh whose geometry fills exactly its physics box. All
// dressing around them — signs, lamps, antenna, sandbags, ropes, banners,
// moss, shore clutter — is merged into a single world-space batch.
import * as THREE from 'three';
import { sampleHeight } from '@shared/terrain';
import type { CentralStructure, PoiStructure, WorldGen } from '@shared/worldgen';
import { BlockBuilder, KIT, type Vec3 } from './environment-kit';
import {
  KitFrame, MOSS_TOP, banner, groundShade, kitMesh, lantern, pixelText, pixelTextColumns, plankRamp, rampCleats,
  rampHandrail, type LocalPart,
} from './landmark-models';

const ROT = Math.PI / 2;
const mix = (a: number, b: number, t: number) => new THREE.Color(a).lerp(new THREE.Color(b), t);
const CONCRETE = KIT.concrete;
const STEEL = mix(KIT.iron, KIT.ironLight, 0.45);
const HAZARD = KIT.flowerYellow;
const LEAVES = [KIT.leafDeep, KIT.leaf, KIT.bush, KIT.leafLight];
const SAND_BAG = [KIT.canvasDark, mix(KIT.canvasDark, KIT.dirt, 0.3), mix(KIT.canvas, KIT.sandWet, 0.4)];

function hashName(name: string): number {
  let h = 2166136261;
  for (let i = 0; i < name.length; i++) h = Math.imul(h ^ name.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** A solid box authored around its own centre: `inner` must stay inside the box, `outer` is the same frame in the batch. */
interface SolidContext {
  inner: KitFrame;
  outer: KitFrame;
  p: PoiStructure;
  part: LocalPart;
  /** Terrain height (relative to the solid's centre) at a point of the solid's frame. */
  ground: (x: number, z: number) => number;
}

// ---------------------------------------------------------------------------
// Small reusable props
// ---------------------------------------------------------------------------

/** Pixel lettering on a board; frame +z faces the reader. */
function signBoard(frame: KitFrame, text: string, width: number, height: number, board: THREE.ColorRepresentation, ink: THREE.ColorRepresentation): void {
  frame.block({ size: [width, height, 0.04], at: [0, 0, 0.02], color: KIT.timberDark, pattern: 'planks', patternScale: 0.5, bevel: 0.012 });
  frame.block({ size: [width - 0.08, height - 0.08, 0.012], at: [0, 0, 0.046], color: board, bevel: 0 });
  const px = Math.min(0.045, (width - 0.16) / pixelTextColumns(text), (height - 0.1) / 7);
  pixelText(frame.child([0, 0, 0.052]), text, px, 0.012, ink);
}

/** Caged wall lamp: frame +z points away from the wall. */
function wallLamp(frame: KitFrame): void {
  frame.block({ size: [0.16, 0.22, 0.04], at: [0, 0, 0.02], color: KIT.iron, bevel: 0.01 });
  frame.block({ size: [0.05, 0.05, 0.2], at: [0, 0.06, 0.12], color: KIT.iron, bevel: 0 });
  frame.block({ size: [0.17, 0.05, 0.17], at: [0, 0.07, 0.24], color: KIT.iron, bevel: 0.01 });
  frame.block({ size: [0.12, 0.16, 0.12], at: [0, -0.04, 0.24], color: KIT.lamp, glow: true, bevel: 0.02 });
  for (const dx of [-1, 1]) frame.block({ size: [0.02, 0.18, 0.02], at: [dx * 0.075, -0.04, 0.24], color: KIT.iron, bevel: 0 });
  frame.block({ size: [0.02, 0.18, 0.02], at: [0, -0.04, 0.315], color: KIT.iron, bevel: 0 });
}

function sandbag(frame: KitFrame, at: Vec3, yaw: number, rng: () => number): void {
  frame.block({ size: [0.56, 0.2, 0.32], at, rot: [0, yaw, (rng() - 0.5) * 0.06], color: SAND_BAG[Math.floor(rng() * SAND_BAG.length)],
    pattern: 'cloth', patternScale: 0.4, bevel: 0.075, vary: 0.06 });
}

/** A short log lying along local x. */
function log(frame: KitFrame, at: Vec3, length: number, r: number, yaw: number): void {
  frame.block({ size: [length, r, r], at, rot: [0, yaw, 0], color: KIT.bark, pattern: 'bark', bevel: r * 0.3, vary: 0.08 });
  for (const s of [-1, 1]) {
    frame.block({ size: [0.012, r * 0.8, r * 0.8], at: [at[0] + Math.cos(yaw) * s * (length / 2 + 0.003), at[1], at[2] - Math.sin(yaw) * s * (length / 2 + 0.003)],
      rot: [0, yaw, 0], color: KIT.cutWood, bevel: 0, detail: true });
  }
}

function ivy(frame: KitFrame, x: number, top: number, length: number, rng: () => number): void {
  let y = top;
  let dx = 0;
  while (y > top - length) {
    const h = 0.18 + rng() * 0.18;
    frame.block({ size: [0.18 + rng() * 0.16, h, 0.025], at: [x + dx, y - h / 2, 0.012], color: LEAVES[Math.floor(rng() * LEAVES.length)], pattern: 'leaves', patternScale: 0.5, bevel: 0, vary: 0.06 });
    y -= h * 0.85;
    dx += (rng() - 0.5) * 0.12;
  }
}

// ---------------------------------------------------------------------------
// Authoritative solids
// ---------------------------------------------------------------------------

function rearStair({ inner, outer, part }: SolidContext, tower: KitFrame): void {
  const p = { ...part, x: 0, y: 0, z: 0, yaw: 0, pitch: 0 };
  plankRamp(inner, p, { cleats: false });
  rampCleats(outer, p, 0.38);
  for (const side of [-1, 1]) rampHandrail(tower, outer, p, side, { posts: 4, rope: false });
  // Trestles where the underside is too low to walk beneath, and two struts from
  // the tower's back legs (kept above 3 m) carrying the long span.
  const low = -p.d / 2;
  for (const s of [low + 1.1, low + 2.5]) {
    outer.block({ size: [p.w + 0.12, 0.16, 0.2], at: [0, -p.h / 2 - 0.08, s], color: KIT.timberDark, bevel: 0.02 });
    for (const side of [-1, 1]) {
      const top = tower.local(outer.point([side * 0.72, -p.h / 2 - 0.16, s]));
      tower.beam([top[0], top[1] - 2.2, top[2]], top, [0.16, 0.16], { color: KIT.timberDark, pattern: 'planks', patternScale: 0.5, bevel: 0.02 });
    }
  }
  const mid = p.d / 2 - 3.2;
  outer.block({ size: [p.w + 0.12, 0.16, 0.2], at: [0, -p.h / 2 - 0.08, mid], color: KIT.timberDark, bevel: 0.02 });
  for (const side of [-1, 1]) {
    const under = tower.local(outer.point([side * 0.75, -p.h / 2 - 0.16, mid]));
    tower.beam([side * 2.05, 3.05, -2.2], under, [0.15, 0.13], { color: KIT.timber, pattern: 'planks', patternScale: 0.5, bevel: 0.015 });
  }
  const foot = tower.local(outer.point([0, 0, low]));
  tower.block({ size: [p.w + 0.3, 0.5, 0.7], at: [foot[0], foot[1] - 0.22, foot[2] - 0.15], rot: [0, -0.03, 0], color: KIT.stone, pattern: 'stone', bevel: 0.05, top: MOSS_TOP });
}

function supplyLocker({ inner, outer, part, ground }: SolidContext): void {
  const { w, h, d } = part;
  inner.block({ size: [w - 0.04, h - 0.2, d - 0.04], at: [0, 0, 0], color: KIT.plank, pattern: 'planks', patternScale: 0.6, bevel: 0.02 });
  inner.block({ size: [w, 0.1, d], at: [0, -h / 2 + 0.05, 0], color: KIT.timberDark, pattern: 'planks', patternScale: 0.6, bevel: 0.02 });
  inner.block({ size: [w, 0.1, d], at: [0, h / 2 - 0.05, 0], color: mix(KIT.teal, KIT.iron, 0.2), pattern: 'planks', patternScale: 0.6, bevel: 0.025 });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    inner.block({ size: [0.11, h, 0.11], at: [sx * (w / 2 - 0.055), 0, sz * (d / 2 - 0.055)], color: KIT.timberDark, bevel: 0.015 });
  }
  // Iron straps, hasp and padlock on the face toward the tower, a painted band.
  for (const y of [-0.28, 0.3]) outer.block({ size: [w + 0.02, 0.07, d + 0.02], at: [0, y, 0], color: KIT.iron, pattern: 'metal', patternScale: 0.3, bevel: 0.01 });
  outer.block({ size: [0.03, 0.22, 0.14], at: [w / 2 + 0.015, 0.05, 0], color: KIT.iron, bevel: 0 });
  outer.block({ size: [0.05, 0.12, 0.1], at: [w / 2 + 0.03, -0.06, 0], color: KIT.brass, bevel: 0.012 });
  outer.block({ size: [0.012, 0.18, d - 0.3], at: [w / 2 + 0.006, -0.02, 0], color: KIT.bannerRed, bevel: 0 });
  // Canvas tarp folded over the lid, hanging down the back.
  outer.block({ size: [w * 0.7, 0.03, d + 0.02], at: [-w * 0.12, h / 2 + 0.015, 0], rot: [0, 0, 0.02], color: KIT.canvasDark, pattern: 'cloth', patternScale: 0.5, bevel: 0 });
  outer.block({ size: [0.03, h * 0.55, d + 0.02], at: [-w / 2 - 0.015, h / 2 - h * 0.27, 0], color: KIT.canvasDark, pattern: 'cloth', patternScale: 0.5, bevel: 0 });
  // Split firewood stacked against the locker's side.
  const gy = ground(0, d / 2 + 0.32);
  for (let row = 0; row < 3; row++) {
    for (let k = 0; k < 3 - row; k++) {
      log(outer, [-0.25 + k * 0.26 + row * 0.13, gy + 0.1 + row * 0.17, d / 2 + 0.3], 0.95, 0.19, ROT + (k - 1) * 0.06);
    }
  }
}

function frontShoulder({ inner, outer, part }: SolidContext, side: number, rng: () => number): void {
  const { w, h, d } = part;
  inner.block({ size: [w, h, d], color: CONCRETE, pattern: 'concrete', patternScale: 0.8, bevel: 0.04, vary: 0.03 });
  // Hazard paint wraps the doorway edge.
  const edge = -side;
  const bands = 9;
  for (let i = 0; i < bands; i++) {
    const y = -h / 2 + 0.15 + (i + 0.5) * ((h - 0.35) / bands);
    const color = i % 2 ? KIT.iron : HAZARD;
    const bh = (h - 0.35) / bands;
    outer.block({ size: [0.012, bh, d - 0.04], at: [edge * (w / 2 + 0.006), y, 0], color, bevel: 0 });
    outer.block({ size: [0.16, bh, 0.012], at: [edge * (w / 2 - 0.08), y, d / 2 + 0.006], color, bevel: 0 });
  }
  // Rain streaks below the roof and a damp, mossy foot.
  for (let k = 0; k < 4; k++) {
    const x = -w / 2 + 0.2 + rng() * (w - 0.4);
    const len = 0.4 + rng() * 0.8;
    outer.block({ size: [0.06 + rng() * 0.08, len, 0.01], at: [x, h / 2 - len / 2 - 0.05, d / 2 + 0.005], color: KIT.concreteDark, bevel: 0, vary: 0.05 });
  }
  outer.block({ size: [w - 0.04, 0.22, 0.014], at: [0, -h / 2 + 0.11, d / 2 + 0.007], color: mix(KIT.moss, KIT.concreteDark, 0.35), pattern: 'grass', bevel: 0 });
  // Caged lamp beside the opening.
  wallLamp(outer.child([edge * (w / 2 - 0.3), h / 2 - 0.42, d / 2], [0, 0, 0]));
}

function console_({ inner, outer, part }: SolidContext, side: number): void {
  const { w, h, d } = part;
  const front = -side; // toward the bunker's centre line
  const deskY = -h / 2 + 0.78;
  inner.block({ size: [w, 0.78, d], at: [0, -h / 2 + 0.39, 0], color: mix(KIT.slate, KIT.concrete, 0.3), pattern: 'metal', patternScale: 0.5, bevel: 0.02 });
  inner.block({ size: [w, 0.06, d], at: [0, deskY + 0.03, 0], color: STEEL, pattern: 'metal', patternScale: 0.4, bevel: 0.012 });
  const unitW = w * 0.45;
  inner.block({ size: [unitW, h - 0.84, d], at: [side * (w / 2 - unitW / 2), h / 2 - (h - 0.84) / 2, 0], color: mix(KIT.teal, KIT.iron, 0.45), pattern: 'metal', patternScale: 0.4, bevel: 0.015 });
  // Drawer fronts, dials and switches facing the room.
  const fx = front * (w / 2 + 0.006);
  for (let z = -d / 2 + 0.3; z < d / 2 - 0.2; z += 0.5) {
    outer.block({ size: [0.012, 0.22, 0.38], at: [fx, -h / 2 + 0.52, z], color: STEEL, bevel: 0 });
    outer.block({ size: [0.02, 0.03, 0.12], at: [fx + front * 0.01, -h / 2 + 0.56, z], color: KIT.brass, bevel: 0 });
    outer.block({ size: [0.012, 0.2, 0.38], at: [fx, -h / 2 + 0.24, z], color: STEEL, bevel: 0 });
  }
  const ux = side * (w / 2 - unitW) + front * 0.006;
  for (let z = -d / 2 + 0.2; z < d / 2 - 0.1; z += 0.25) {
    const lit = Math.abs(Math.sin(z * 7 + side)) > 0.4;
    outer.block({ size: [0.012, 0.05, 0.05], at: [ux, deskY + 0.11, z], color: lit ? KIT.palmLight : KIT.ember, glow: true, bevel: 0 });
    outer.block({ size: [0.012, 0.035, 0.08], at: [ux, deskY + 0.05, z + 0.08], color: KIT.iron, bevel: 0 });
  }
  // Microphone and a logbook on the desk.
  outer.block({ size: [0.2, 0.018, 0.28], at: [front * 0.1, deskY + 0.069, d / 4], rot: [0, 0.2, 0], color: KIT.canvas, bevel: 0 });
  outer.block({ size: [0.08, 0.02, 0.08], at: [front * 0.05, deskY + 0.07, -d / 4], color: KIT.iron, bevel: 0.005 });
  outer.beam([front * 0.05, deskY + 0.07, -d / 4], [front * 0.08, deskY + 0.2, -d / 4 + 0.03], [0.02, 0.02], { color: KIT.iron, bevel: 0 });
  outer.block({ size: [0.05, 0.07, 0.05], at: [front * 0.08, deskY + 0.23, -d / 4 + 0.03], color: KIT.slate, bevel: 0.01 });
  // Receivers on the wall above, with a cable loom.
  const wallX = side * 0.6; // inner face of the bunker's side wall
  for (let z = -d / 2 + 0.35; z <= d / 2 - 0.3; z += 0.75) {
    outer.block({ size: [0.075, 0.38, 0.47], at: [wallX - side * 0.035, 0.95, z], color: mix(KIT.slate, KIT.iron, 0.5), pattern: 'metal', patternScale: 0.3, bevel: 0.01 });
    outer.block({ size: [0.01, 0.12, 0.3], at: [wallX - side * 0.077, 1.0, z], color: KIT.glass, glow: true, bevel: 0 });
    outer.block({ size: [0.012, 0.04, 0.04], at: [wallX - side * 0.078, 0.84, z + 0.12], color: KIT.ember, glow: true, bevel: 0 });
  }
  outer.block({ size: [0.04, 0.05, d], at: [wallX - side * 0.025, 1.24, 0], color: KIT.iron, bevel: 0 });
}

function radioHousing({ inner, outer, part }: SolidContext, rng: () => number): void {
  const { w, h, d } = part;
  inner.block({ size: [w, h - 0.08, d], at: [0, -0.04, 0], color: mix(KIT.slate, KIT.teal, 0.25), pattern: 'metal', patternScale: 0.5, bevel: 0.02 });
  inner.block({ size: [w, 0.08, d], at: [0, h / 2 - 0.04, 0], color: KIT.iron, pattern: 'metal', patternScale: 0.4, bevel: 0.02 });
  // Louvres, an access door and a high-voltage plate.
  for (const sx of [-1, 1]) for (let i = 0; i < 4; i++) {
    outer.block({ size: [0.015, 0.035, d * 0.6], at: [sx * (w / 2 + 0.0075), -0.12 + i * 0.07, 0], color: KIT.iron, bevel: 0 });
  }
  outer.block({ size: [w * 0.45, h - 0.2, 0.012], at: [-w * 0.15, -0.06, d / 2 + 0.006], color: mix(KIT.slate, KIT.teal, 0.4), bevel: 0 });
  outer.block({ size: [0.03, 0.1, 0.03], at: [w * 0.02, -0.06, d / 2 + 0.02], color: KIT.brass, bevel: 0 });
  const plate = outer.child([w * 0.3, -0.02, d / 2 + 0.008]);
  plate.block({ size: [0.24, 0.22, 0.012], color: HAZARD, bevel: 0 });
  plate.block({ size: [0.05, 0.1, 0.014], at: [0.01, 0.025, 0], rot: [0, 0, -0.5], color: KIT.iron, bevel: 0 });
  plate.block({ size: [0.05, 0.1, 0.014], at: [-0.01, -0.045, 0], rot: [0, 0, -0.5], color: KIT.iron, bevel: 0 });
  // Lattice mast in red and white sections, a beacon and dipoles.
  const baseY = h / 2;
  const height = 3.6;
  const legs: Vec3[] = [[-0.22, 0, -0.18], [0.22, 0, -0.18], [0, 0, 0.24]];
  const sections = 6;
  for (let s = 0; s < sections; s++) {
    const y0 = baseY + (height * s) / sections, y1 = baseY + (height * (s + 1)) / sections;
    const k0 = 1 - 0.45 * (s / sections), k1 = 1 - 0.45 * ((s + 1) / sections);
    const color = s % 2 ? KIT.flowerWhite : KIT.bannerRed;
    legs.forEach(([lx, , lz], i) => {
      outer.beam([lx * k0, y0, lz * k0], [lx * k1, y1, lz * k1], [0.05, 0.05], { color, bevel: 0 }, 0.02);
      const [nx, , nz] = legs[(i + 1) % legs.length];
      outer.beam([lx * k0, y0 + 0.05, lz * k0], [nx * k1, y1 - 0.05, nz * k1], [0.025, 0.025], { color: STEEL, bevel: 0 });
    });
  }
  const top = baseY + height;
  outer.beam([0, top - 0.1, 0], [0, top + 1.0, 0], [0.04, 0.04], { color: STEEL, bevel: 0 });
  for (const [y, span] of [[top - 0.6, 1.3], [top - 0.1, 0.9]] as const) {
    outer.beam([-span / 2, y, 0.02], [span / 2, y, 0.02], [0.03, 0.03], { color: STEEL, bevel: 0 });
  }
  outer.block({ size: [0.16, 0.16, 0.16], at: [0, top + 1.08, 0], color: KIT.bannerRed, glow: true, bevel: 0.04 });
  // Guy wires down to the roof corners of the housing frame.
  for (const [gx, gz] of [[-1.6, -1.6], [1.8, -1.5], [0.2, 1.9]]) {
    outer.beam([0, baseY + height * 0.7, 0], [gx, -h / 2 + 0.02, gz], [0.015, 0.015], { color: KIT.iron, bevel: 0 });
    outer.block({ size: [0.1, 0.05, 0.1], at: [gx, -h / 2 + 0.025, gz], color: KIT.iron, bevel: 0.01 });
  }
  void rng;
}

function deckWinch({ inner, outer, part }: SolidContext): void {
  const { w, h, d } = part;
  inner.block({ size: [w, 0.12, d], at: [0, -h / 2 + 0.06, 0], color: KIT.iron, pattern: 'metal', patternScale: 0.4, bevel: 0.02 });
  for (const sx of [-1, 1]) {
    inner.block({ size: [0.1, h, d], at: [sx * (w / 2 - 0.05), 0, 0], taper: [1, 0.55], color: mix(KIT.iron, KIT.rust, 0.35), pattern: 'metal', patternScale: 0.4, bevel: 0.02 });
  }
  const drumY = 0.02;
  inner.block({ size: [w - 0.2, 0.4, 0.4], at: [0, drumY, 0], color: KIT.iron, bevel: 0.12 });
  inner.block({ size: [w - 0.34, 0.46, 0.46], at: [0, drumY, 0], color: KIT.rope, pattern: 'thatch', patternScale: 0.3, bevel: 0.14 });
  inner.block({ size: [0.16, 0.2, 0.2], at: [w / 2 - 0.18, h / 2 - 0.12, -d / 2 + 0.14], color: KIT.rust, bevel: 0.04 });
  // Hand wheels and crank outside the frames, a line paid out toward the bow.
  for (const sx of [-1, 1]) {
    outer.block({ size: [0.04, 0.42, 0.42], at: [sx * (w / 2 + 0.02), drumY, 0], rot: [Math.PI / 4, 0, 0], color: KIT.rust, bevel: 0.1 });
    outer.block({ size: [0.05, 0.12, 0.12], at: [sx * (w / 2 + 0.03), drumY, 0], color: KIT.iron, bevel: 0.02 });
  }
  outer.beam([w / 2 + 0.04, drumY, 0], [w / 2 + 0.04, drumY + 0.25, 0.12], [0.04, 0.04], { color: KIT.iron, bevel: 0 });
  outer.beam([w / 2 + 0.04, drumY + 0.25, 0.12], [w / 2 + 0.17, drumY + 0.25, 0.12], [0.035, 0.035], { color: KIT.timberDark, bevel: 0 });
  outer.rope([0.1, drumY - 0.2, d / 2 - 0.05], [1.8, -h / 2 + 0.02, 0.6], 0.02, { segments: 2, width: 0.045 });
}

function salvage({ inner, outer, part }: SolidContext, index: number, rng: () => number): void {
  const { w, h, d } = part;
  inner.block({ size: [w - 0.03, h, d - 0.03], color: index ? mix(KIT.plank, KIT.stoneLight, 0.25) : KIT.plank, pattern: 'planks', patternScale: 0.75, bevel: 0.03 });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    inner.block({ size: [0.13, h, 0.13], at: [sx * (w / 2 - 0.065), 0, sz * (d / 2 - 0.065)], color: KIT.timberDark, bevel: 0.015 });
  }
  inner.block({ size: [w, 0.1, d], at: [0, h / 2 - 0.05, 0], color: KIT.timberDark, pattern: 'planks', patternScale: 0.6, bevel: 0.02 });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) for (const sy of [-1, 1]) {
    outer.block({ size: [0.17, 0.17, 0.17], at: [sx * (w / 2 - 0.07), sy * (h / 2 - 0.07), sz * (d / 2 - 0.07)], color: KIT.iron, bevel: 0, detail: true });
  }
  for (const x of [-w * 0.28, w * 0.28]) outer.block({ size: [0.05, h + 0.02, d + 0.02], at: [x, 0.005, 0], color: KIT.rope, bevel: 0 });
  if (index === 0) {
    // Stencilled salvage mark on the face toward the shore path.
    const face = outer.child([0, h * 0.08, d / 2 + 0.002]);
    face.block({ size: [w - 0.4, 0.5, 0.01], at: [0, 0, 0.005], color: mix(KIT.plank, KIT.cutWood, 0.5), bevel: 0 });
    const px = Math.min(0.05, (w - 0.55) / pixelTextColumns('BERGUNG'));
    pixelText(face.child([0, 0, 0.01]), 'BERGUNG', px, 0.01, mix(KIT.teal, KIT.iron, 0.35));
  } else {
    // Weathered tarp lashed over the top.
    outer.block({ size: [w * 0.85, 0.035, d + 0.03], at: [0.05, h / 2 + 0.017, 0], rot: [0, 0, 0.015], color: KIT.teal, pattern: 'cloth', patternScale: 0.5, bevel: 0 });
    for (const sz of [-1, 1]) {
      outer.block({ size: [w * 0.85, 0.5 + rng() * 0.2, 0.03], at: [0.05, h / 2 - 0.27, sz * (d / 2 + 0.015)], color: mix(KIT.teal, KIT.canvasDark, 0.25), pattern: 'cloth', patternScale: 0.5, bevel: 0 });
    }
    outer.block({ size: [0.5, 0.5, 0.012], at: [-w * 0.3, -0.15, d / 2 + 0.006], rot: [0, 0, Math.PI / 4], color: KIT.bannerRed, bevel: 0 });
  }
}

// ---------------------------------------------------------------------------
// POI dressing in the POI's own frame
// ---------------------------------------------------------------------------

function bunkerDressing(f: KitFrame, rng: () => number): void {
  // Station name on the roof fascia above the main opening.
  signBoard(f.child([0, 2.625, 3.25]), 'FUNKSTATION', 3.1, 0.38, mix(KIT.teal, KIT.iron, 0.35), KIT.canvas);
  // Rear entrance lamps and a fuse box beside the door.
  for (const x of [-1.55, 1.55]) wallLamp(f.child([x, 2.05, -3.25], [0, Math.PI, 0]));
  const fuse = f.child([2.1, 1.85, -3.25], [0, Math.PI, 0]);
  fuse.block({ size: [0.36, 0.46, 0.1], at: [0, 0, 0.05], color: mix(KIT.slate, KIT.teal, 0.3), pattern: 'metal', patternScale: 0.3, bevel: 0.015 });
  fuse.block({ size: [0.2, 0.18, 0.012], at: [0, 0.06, 0.104], color: HAZARD, bevel: 0 });
  fuse.block({ size: [0.05, 0.78, 0.05], at: [0.1, 0.62, 0.03], color: KIT.iron, bevel: 0 });
  f.beam([2.0, 2.875, -3.2], [-1.2, 2.875, -1.35], [0.05, 0.06], { color: KIT.iron, bevel: 0 });
  // Dish antenna on a yoke, pointed at the sky.
  const dish = f.child([1.9, 2.85, 0.35]);
  dish.block({ size: [0.5, 0.12, 0.5], at: [0, 0.06, 0], color: KIT.iron, bevel: 0.03 });
  dish.block({ size: [0.16, 0.5, 0.16], at: [0, 0.37, 0], color: STEEL, bevel: 0.03 });
  const bowl = dish.child([0, 0.86, 0], [-0.8, 0.6, 0]);
  bowl.block({ size: [0.16, 0.24, 0.16], at: [0, -0.16, 0], color: KIT.iron, bevel: 0.02 });
  // Shallow bowl: a back plate, a dished inner face and a raised rim.
  bowl.block({ size: [1.5, 0.1, 1.5], at: [0, -0.02, 0], color: mix(KIT.flowerWhite, KIT.concrete, 0.35), bevel: 0.34, vary: 0.02 });
  bowl.block({ size: [1.66, 0.12, 1.66], at: [0, 0.07, 0], color: KIT.flowerWhite, bevel: 0.36, vary: 0.02 });
  bowl.block({ size: [1.3, 0.06, 1.3], at: [0, 0.11, 0], color: mix(KIT.flowerWhite, KIT.concreteDark, 0.3), bevel: 0.29 });
  for (const a of [0.5, 2.6, 4.7]) {
    bowl.beam([Math.cos(a) * 0.6, 0.12, Math.sin(a) * 0.6], [0, 0.72, 0], [0.03, 0.03], { color: STEEL, bevel: 0 });
  }
  bowl.block({ size: [0.14, 0.18, 0.14], at: [0, 0.78, 0], color: KIT.bannerRed, bevel: 0.02 });
  // Sandbag nests at the two front roof corners.
  for (const side of [-1, 1]) {
    for (let row = 0; row < 2; row++) {
      for (let k = 0; k < 4 - row; k++) sandbag(f, [side * (3.8 - k * 0.55 - row * 0.27), 2.95 + row * 0.19, 2.85], (rng() - 0.5) * 0.12, rng);
      for (let k = 0; k < 2 - row; k++) sandbag(f, [side * 3.95, 2.95 + row * 0.19, 2.2 - k * 0.55 - row * 0.27], ROT + (rng() - 0.5) * 0.12, rng);
    }
  }
  // Ivy creeping over the side and back walls.
  for (const side of [-1, 1]) {
    const wall = f.child([side * 4.25, 0, 0], [0, side * ROT, 0]);
    for (let k = 0; k < 5; k++) ivy(wall, -2.8 + k * 1.3 + rng() * 0.4, 2.85, 0.8 + rng() * 1.6, rng);
  }
  const back = f.child([0, 0, -3.25], [0, Math.PI, 0]);
  for (let k = 0; k < 3; k++) ivy(back, 2.4 + k * 0.6, 2.85, 0.6 + rng() * 1.0, rng);
}

function towerDressing(f: KitFrame, ground: (x: number, z: number) => number, rng: () => number): void {
  // A coiled line and a water bucket by the foot of the main stair.
  const cy = ground(1.6, 8.2);
  for (let i = 0; i < 3; i++) {
    const s = 0.62 - i * 0.11;
    f.block({ size: [s, 0.065, s], at: [1.6, cy + 0.03 + i * 0.06, 8.2], rot: [0, i * 0.5, 0], color: i % 2 ? mix(KIT.rope, KIT.barkDark, 0.2) : KIT.rope, bevel: s * 0.28 });
  }
  const by = ground(-1.5, 8.0);
  f.block({ size: [0.36, 0.38, 0.36], at: [-1.5, by + 0.19, 8.0], taper: 1.15, color: KIT.timber, pattern: 'planks', patternScale: 0.4, bevel: 0.08 });
  for (const y of [0.08, 0.3]) f.block({ size: [0.39, 0.035, 0.39], at: [-1.5, by + y, 8.0], color: KIT.iron, bevel: 0.08 });
  f.block({ size: [0.3, 0.02, 0.3], at: [-1.5, by + 0.37, 8.0], color: KIT.glass, bevel: 0.06 });
  // Trampled path stones at the two stair feet.
  for (const [x, z] of [[0.3, 8.9], [-0.4, 9.7], [0.2, 10.6], [-0.2, -13.3], [0.35, -14.2]]) {
    f.block({ size: [0.55 + rng() * 0.25, 0.1, 0.45 + rng() * 0.2], at: [x, ground(x, z) + 0.01, z], rot: [0, rng() * 3, 0], color: KIT.stoneLight, pattern: 'stone', bevel: 0.04 });
  }
}

function wreckDressing(f: KitFrame, ground: (x: number, z: number) => number, rng: () => number): void {
  // Anchor lying in the sand off the port bow, its chain led up to the hull.
  const ax = 7.6, az = -5.0;
  const ay = ground(ax, az) + 0.09;
  const anchor = f.child([ax, ay, az], [0, 0.35, 0]);
  anchor.block({ size: [2.0, 0.16, 0.16], color: KIT.iron, pattern: 'metal', patternScale: 0.3, bevel: 0.04 });
  anchor.block({ size: [0.18, 0.16, 1.4], at: [-0.95, 0, 0], color: KIT.iron, bevel: 0.04 });
  for (const s of [-1, 1]) anchor.block({ size: [0.36, 0.12, 0.3], at: [-0.8, -0.01, s * 0.72], rot: [0, s * 0.5, 0], taper: [0.4, 1], color: mix(KIT.iron, KIT.rust, 0.5), bevel: 0.03 });
  anchor.block({ size: [0.12, 0.14, 1.0], at: [0.85, 0, 0], color: KIT.timberDark, bevel: 0.03 });
  anchor.block({ size: [0.3, 0.06, 0.3], at: [1.08, 0, 0], color: KIT.rust, bevel: 0.1 });
  const ring = anchor.point([1.08, 0, 0]);
  const start = f.local(ring);
  const end: Vec3 = [6.4, 1.6, -3.19];
  for (let i = 0; i < 9; i++) {
    const t = i / 8;
    const x = start[0] + (end[0] - start[0]) * t;
    const z = start[2] + (end[2] - start[2]) * Math.min(1, t * 1.15);
    const g = ground(x, z) + 0.05;
    const y = t < 0.6 ? Math.max(g, start[1]) : g + (end[1] - g) * ((t - 0.6) / 0.4) ** 1.5;
    f.block({ size: [0.2, 0.06, 0.11], at: [x, y, z], rot: [i % 2 ? ROT : 0, Math.atan2(end[0] - start[0], end[2] - start[2]), 0], color: i % 3 ? KIT.rust : KIT.iron, bevel: 0 });
  }
  // A snapped spar and loose planks on the shore.
  const sx = -9.0, sz = 2.2;
  f.beam([sx - 1.6, ground(sx - 1.6, sz - 0.5) + 0.12, sz - 0.5], [sx + 1.5, ground(sx + 1.5, sz + 0.6) + 0.12, sz + 0.6], [0.24, 0.24],
    { color: mix(KIT.timberLight, KIT.stoneLight, 0.4), pattern: 'planks', patternScale: 0.5, bevel: 0.05 });
  for (let i = 0; i < 3; i++) {
    const s = 0.6 - i * 0.1;
    f.block({ size: [s, 0.06, s], at: [sx + 0.4, ground(sx + 0.4, sz - 0.9) + 0.03 + i * 0.055, sz - 0.9], rot: [0, i * 0.5, 0], color: i % 2 ? mix(KIT.rope, KIT.barkDark, 0.2) : KIT.rope, bevel: s * 0.28 });
  }
  const planks: Array<[number, number, number]> = [[-8.6, -3.4, 0.4], [3.2, 6.8, 1.9], [9.6, 4.4, 2.6], [-3.6, 7.6, 0.2], [0.9, -6.6, 1.2]];
  for (const [x, z, yaw] of planks) {
    const len = 1.2 + rng() * 1.2;
    f.block({ size: [len, 0.07, 0.24], at: [x, ground(x, z) + 0.02, z], rot: [0, yaw, (rng() - 0.5) * 0.08], color: rng() < 0.5 ? mix(KIT.timberLight, KIT.stoneLight, 0.4) : KIT.timber, pattern: 'planks', patternScale: 0.8, bevel: 0.015 });
  }
}

// ---------------------------------------------------------------------------
// Central gates
// ---------------------------------------------------------------------------

const GATE_BANNERS = [KIT.bannerRed, KIT.teal, KIT.banner, KIT.teal];

function gatePillar(inner: KitFrame, outer: KitFrame, p: Extract<CentralStructure, { shape: 'box' }>, gate: number, exposed: boolean, rng: () => number): void {
  const { w, h, d } = p;
  const plinth = 0.95, capital = 0.5;
  inner.block({ size: [w, plinth, d], at: [0, -h / 2 + plinth / 2, 0], color: KIT.stoneDark, pattern: 'stone', bevel: 0.05, top: MOSS_TOP });
  inner.block({ size: [w, capital, d], at: [0, h / 2 - capital / 2, 0], color: KIT.sandstoneLight, pattern: 'stone', bevel: 0.05,
    top: exposed ? MOSS_TOP : undefined });
  const shaft = h - plinth - capital;
  const n = Math.max(2, Math.round(shaft / 0.62));
  const ch = shaft / n;
  for (let i = 0; i < n; i++) {
    const y = -h / 2 + plinth + ch * (i + 0.5);
    const color = i % 2 ? KIT.sandstone : KIT.sandstoneDark;
    if (i % 2 === 0) {
      inner.block({ size: [w - 0.06, ch, d - 0.06], at: [0, y, 0], color, pattern: 'stone', bevel: 0.05, vary: 0.06 });
    } else {
      const split = (rng() - 0.5) * 0.3;
      const a = (w - 0.06) / 2 + split, c = (w - 0.06) / 2 - split;
      inner.block({ size: [a, ch, d - 0.06], at: [-(w - 0.06) / 2 + a / 2, y, 0], color, pattern: 'stone', bevel: 0.05, vary: 0.06 });
      inner.block({ size: [c, ch, d - 0.06], at: [(w - 0.06) / 2 - c / 2, y, 0], color: mix(KIT.sandstone, KIT.stone, 0.3), pattern: 'stone', bevel: 0.05, vary: 0.06 });
    }
  }
  // Painted glyph facing the arena and a banner facing the approach.
  const glyph = outer.child([0, -h / 2 + plinth + shaft * 0.62, -d / 2 + 0.02], [0, Math.PI, 0]);
  glyph.block({ size: [0.42, 0.42, 0.012], at: [0, 0, 0.006], rot: [0, 0, Math.PI / 4], color: mix(KIT.teal, KIT.sandstoneLight, 0.15), bevel: 0 });
  glyph.block({ size: [0.24, 0.24, 0.014], at: [0, 0, 0.007], rot: [0, 0, Math.PI / 4], color: KIT.sandstoneLight, bevel: 0 });
  glyph.block({ size: [0.09, 0.09, 0.016], at: [0, 0, 0.008], rot: [0, 0, Math.PI / 4], color: KIT.banner, bevel: 0 });
  banner(outer.child([0, h / 2 - capital - 0.12, d / 2 + 0.005]), 0.64, 1.9, GATE_BANNERS[gate % GATE_BANNERS.length], KIT.canvas, KIT.banner);
  if (exposed) {
    for (let k = 0; k < 4; k++) {
      outer.block({ size: [0.05, 0.18 + rng() * 0.15, 0.03], at: [(rng() - 0.5) * (w - 0.3), h / 2 + 0.1, (rng() - 0.5) * (d - 0.3)], rot: [0, rng() * 3, (rng() - 0.5) * 0.4],
        taper: [0.3, 1], color: KIT.grassTip, bevel: 0 });
    }
  }
  // Moss creeping up the plinth.
  outer.block({ size: [w + 0.02, 0.32, 0.012], at: [0, -h / 2 + plinth - 0.12, d / 2 + 0.006], color: mix(KIT.moss, KIT.stoneDark, 0.3), pattern: 'grass', bevel: 0 });
}

function gateLintel(inner: KitFrame, outer: KitFrame, p: Extract<CentralStructure, { shape: 'box' }>, rng: () => number): void {
  const { w, h, d } = p;
  if (w > 4) {
    const side = (w - 2.1) / 2;
    inner.block({ size: [side, h, d], at: [-w / 2 + side / 2, 0, 0], color: KIT.sandstoneDark, pattern: 'stone', bevel: 0.05, top: MOSS_TOP });
    inner.block({ size: [2.1, h, d], at: [0, 0, 0], color: KIT.sandstoneLight, pattern: 'stone', bevel: 0.05, top: MOSS_TOP });
    inner.block({ size: [side, h, d], at: [w / 2 - side / 2, 0, 0], color: KIT.sandstone, pattern: 'stone', bevel: 0.05, top: MOSS_TOP });
    // Keystone glyph on both faces.
    for (const s of [-1, 1]) {
      outer.block({ size: [0.36, 0.3, 0.012], at: [0, 0, s * (d / 2 + 0.006)], rot: [0, 0, Math.PI / 4], color: mix(KIT.teal, KIT.sandstoneLight, 0.2), bevel: 0 });
    }
  } else {
    const main = w - 0.6;
    inner.block({ size: [main, h, d], at: [-w / 2 + main / 2, 0, 0], color: KIT.sandstone, pattern: 'stone', bevel: 0.05, top: MOSS_TOP });
    // Snapped end: the bottom edge reaches the collider, the top crumbles back.
    inner.block({ size: [0.6, h, d], at: [w / 2 - 0.3, 0, 0], taper: [0.5, 0.82], shear: [-0.12, 0.04], color: KIT.sandstoneDark, pattern: 'stone', bevel: 0.04 });
  }
  // Vines hanging from the lintel faces, well above head height.
  for (const s of [-1, 1]) {
    const face = outer.child([0, 0, s * (d / 2)], [0, s > 0 ? 0 : Math.PI, 0]);
    for (let k = 0; k < Math.max(2, Math.round(w / 1.6)); k++) {
      ivy(face, -w / 2 + 0.3 + rng() * (w - 0.6), h / 2, 0.4 + rng() * 0.6, rng);
    }
  }
}

// ---------------------------------------------------------------------------

/** POI silhouettes and detail, with solids generated directly from the shared layout. */
export function buildPoiScenery(gen: WorldGen): THREE.Group {
  const root = new THREE.Group();
  root.name = 'poi-upgrades';
  const detail = new BlockBuilder(0xdeca1);
  const world = new KitFrame(detail);
  const rng = detail.rng;
  for (const poi of gen.pois) {
    const base = sampleHeight(gen.params, poi.x, poi.z);
    const local = world.child([poi.x, base, poi.z], [0, poi.rootYaw, 0]);
    // Terrain height in the POI frame (relative to the POI's base height).
    const poiGround = (x: number, z: number) => {
      const w = local.point([x, 0, z]);
      return sampleHeight(gen.params, w[0], w[2]) - base;
    };
    for (const p of poi.structures.filter(s => s.name.startsWith('poi-upgrade-'))) {
      const centre: Vec3 = [p.x, base + (p.yOffset ?? 0) + p.h / 2, p.z];
      const builder = new BlockBuilder(hashName(`${poi.id}/${p.name}`));
      const inner = new KitFrame(builder);
      const outer = world.child(centre, [p.rotX ?? 0, p.rotY, 0]);
      const part: LocalPart = { name: p.name, x: 0, y: 0, z: 0, w: p.w, h: p.h, d: p.d, yaw: 0, pitch: 0 };
      const ctx: SolidContext = {
        inner, outer, p, part,
        ground: (x, z) => {
          const w = outer.point([x, 0, z]);
          return sampleHeight(gen.params, w[0], w[2]) - centre[1];
        },
      };
      const name = p.name.slice('poi-upgrade-'.length);
      if (name === 'rear-stair') rearStair(ctx, local);
      else if (name === 'supply-locker') supplyLocker(ctx);
      else if (name.startsWith('front-shoulder')) frontShoulder(ctx, Number(name.slice('front-shoulder-'.length)) || 1, rng);
      else if (name.startsWith('console')) console_(ctx, Number(name.slice('console-'.length)) || 1);
      else if (name === 'radio-housing') radioHousing(ctx, rng);
      else if (name === 'deck-winch') deckWinch(ctx);
      else if (name.startsWith('salvage')) salvage(ctx, Number(name.slice('salvage-'.length)) || 0, rng);
      else inner.block({ size: [p.w, p.h, p.d], color: p.material === 'stone' ? KIT.stone : p.material === 'wood' ? KIT.plank : KIT.iron, bevel: 0.03 });
      const geometry = builder.build({ occlusion: 0 });
      if (Math.abs(p.rotX ?? 0) < 1e-3) groundShade(geometry, -p.h / 2, Math.min(0.7, p.h * 0.6), 0.22);
      const solid = kitMesh(geometry, `${poi.id}/${p.name}`);
      solid.position.set(...centre);
      solid.rotation.set(p.rotX ?? 0, p.rotY, 0, 'YXZ');
      solid.userData.authoritativeSolid = true;
      root.add(solid);
    }
    if (poi.id === 'bunker') bunkerDressing(local, rng);
    else if (poi.id === 'watchtower') towerDressing(local, poiGround, rng);
    else if (poi.id === 'wreck') wreckDressing(local, poiGround, rng);
  }

  // Monumental gates: pillars and lintels exactly fill their colliders.
  const boxes = gen.centralStructures.filter((p): p is Extract<CentralStructure, { shape: 'box' }> => p.shape === 'box' && p.name.startsWith('Poi_'));
  for (const p of boxes) {
    const builder = new BlockBuilder(hashName(p.name));
    const inner = new KitFrame(builder);
    const outer = world.child([p.x, p.y, p.z], [0, p.rotY, 0]);
    const gate = Number(/Poi_gate_(\d+)/.exec(p.name)?.[1] ?? 0);
    if (p.name.includes('pillar')) {
      const side = p.name.endsWith('_1') && !p.name.endsWith('_-1') ? 1 : -1;
      // Broken gates (odd) only carry the left half of the lintel.
      const exposed = gate % 2 === 1 && side === 1;
      gatePillar(inner, outer, p, gate, exposed, rng);
    } else {
      gateLintel(inner, outer, p, rng);
    }
    const geometry = builder.build({ occlusion: 0 });
    if (p.name.includes('pillar')) groundShade(geometry, -p.h / 2 + 0.4, 0.7, 0.3);
    const mesh = kitMesh(geometry, p.name);
    mesh.position.set(p.x, p.y, p.z);
    mesh.rotation.y = p.rotY;
    mesh.userData.authoritativeSolid = true;
    root.add(mesh);
  }
  // Rubble at the foot of the broken gates, clear of the 2.8 m lane.
  for (let i = 1; i < 4; i += 2) {
    const yaw = i * Math.PI / 2;
    const gate = world.child([Math.sin(yaw) * 20.4, 0, Math.cos(yaw) * 20.4], [0, yaw, 0]);
    for (let k = 0; k < 6; k++) {
      const x = 2.3 + rng() * 1.6, z = (rng() - 0.5) * 2.4;
      const w = gate.point([x, 0, z]);
      const s = 0.14 + rng() * 0.16;
      gate.block({ size: [s * 1.3, s * 0.7, s], at: [x, sampleHeight(gen.params, w[0], w[2]) + s * 0.2, z], rot: [rng() * 0.4, rng() * 3, rng() * 0.4],
        color: rng() < 0.5 ? KIT.sandstone : KIT.sandstoneDark, pattern: 'stone', bevel: s * 0.15 });
    }
  }

  const geometry = detail.build({ occlusion: 0 });
  geometry.name = 'poi-details-kit';
  root.add(kitMesh(geometry, 'poi-details-batch'));
  return root;
}

