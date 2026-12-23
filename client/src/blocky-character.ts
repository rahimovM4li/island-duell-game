import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { WeaponType } from '@shared/constants';
import { TwoBoneIK } from './two-bone-ik';
import { reloadPose, weaponRecoil } from './first-person-weapon';
import { LandingMotion } from './character-animation';

/**
 * Chunky voxel-style islander. Every limb is a chamfered block with baked
 * vertex shading, so a whole character is one body and one head material.
 *
 * Local frame: +Y up, the actor faces -Z, its right hand is at +X. The actor
 * origin is the network position, which sits about 10 cm above the terrain.
 */

export const BLOCKY = {
  sole: -0.1,
  thigh: 0.4,
  shin: 0.36,
  ankle: 0.1,
  hipWidth: 0.125,
  torso: 0.62,
  shoulderX: 0.33,
  shoulderDrop: 0.07,
  upperArm: 0.31,
  forearm: 0.29,
  palm: 0.08,
  head: 0.4,
} as const;
/** Held weapons are the shared first-person models; chunky hands need them larger. */
const GUN_SCALE = 0.62;
const KNIFE_SCALE = 0.44;
const LEG = BLOCKY.thigh + BLOCKY.shin + BLOCKY.ankle;
const HIP_Y = BLOCKY.sole + LEG;

const PALETTE = {
  skin: 0xe2ad7f,
  skinShade: 0xc98f63,
  hair: 0x4b2f20,
  eye: 0x1f2a33,
  eyeWhite: 0xf4efe6,
  brow: 0x3a2418,
  vest: 0x3f4b3b,
  vestEdge: 0x56654f,
  pouch: 0x5d6b51,
  strap: 0x2d3229,
  belt: 0x2b2924,
  buckle: 0xd2a659,
  pants: 0x39414f,
  pantsShade: 0x2c323d,
  knee: 0x262b33,
  boot: 0x5b3f2a,
  sole: 0x2a221b,
  glove: 0x2f3437,
  pack: 0x6f6448,
  packEdge: 0x857a58,
  helmet: 0x5a6443,
  helmetEdge: 0x707b54,
} as const;

interface Block {
  size: [number, number, number];
  at: [number, number, number];
  color: number;
  /** Chamfer radius. Small chamfers catch light and read as crafted blocks. */
  bevel?: number;
  rot?: [number, number, number];
  /** Top-to-bottom brightness ramp; 0 disables the baked shading. */
  shade?: number;
}

const tmpColor = new THREE.Color();

function blockGeometry(block: Block): THREE.BufferGeometry {
  const [w, h, d] = block.size;
  const bevel = Math.min(block.bevel ?? 0.022, Math.min(w, h, d) * 0.3);
  const geometry = bevel > 0.002
    ? new RoundedBoxGeometry(w, h, d, 1, bevel)
    : new THREE.BoxGeometry(w, h, d);
  geometry.deleteAttribute('uv');
  const position = geometry.getAttribute('position');
  const colors = new Float32Array(position.count * 3);
  const base = new THREE.Color(block.color);
  const shade = block.shade ?? 0.16;
  for (let i = 0; i < position.count; i++) {
    const t = THREE.MathUtils.clamp(position.getY(i) / h + 0.5, 0, 1);
    tmpColor.copy(base).multiplyScalar(1 - shade + shade * t);
    colors[i * 3] = tmpColor.r;
    colors[i * 3 + 1] = tmpColor.g;
    colors[i * 3 + 2] = tmpColor.b;
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  if (block.rot) geometry.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...block.rot)));
  geometry.translate(...block.at);
  return geometry.index ? geometry.toNonIndexed() : geometry;
}

function blockMesh(name: string, blocks: Block[], material: THREE.Material): THREE.Mesh {
  const parts = blocks.map(blockGeometry);
  const geometry = mergeGeometries(parts, false)!;
  parts.forEach((part) => part.dispose());
  geometry.computeBoundingSphere();
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = name;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function pivot(name: string, parent: THREE.Object3D, x: number, y: number, z: number): THREE.Object3D {
  const node = new THREE.Object3D();
  node.name = name;
  node.position.set(x, y, z);
  parent.add(node);
  return node;
}

function shadeOf(color: number, factor: number): number {
  return new THREE.Color(color).multiplyScalar(factor).getHex();
}

export interface BlockyCharacter {
  group: THREE.Group;
  /** Prone pitch, crouch drop and lean live below the network-driven actor root. */
  bodyRoot: THREE.Object3D;
  hips: THREE.Object3D;
  spine: THREE.Object3D;
  body: THREE.Mesh;
  head: THREE.Mesh;
  hair: THREE.Object3D;
  headPivot: THREE.Object3D;
  helmet: THREE.Object3D;
  weaponSocket: THREE.Group;
  armLeft: THREE.Object3D;
  armRight: THREE.Object3D;
  forearmLeft: THREE.Object3D;
  forearmRight: THREE.Object3D;
  handLeft: THREE.Object3D;
  handRight: THREE.Object3D;
  gripLeft: THREE.Object3D;
  gripRight: THREE.Object3D;
  legLeft: THREE.Object3D;
  legRight: THREE.Object3D;
  shinLeft: THREE.Object3D;
  shinRight: THREE.Object3D;
  footLeft: THREE.Object3D;
  footRight: THREE.Object3D;
  toeLeft: THREE.Object3D;
  toeRight: THREE.Object3D;
  bodyMaterial: THREE.MeshLambertMaterial;
  headMaterial: THREE.MeshLambertMaterial;
}

/** Build one islander in the player's colour. Geometry is per instance but tiny (~2k tris). */
export function createBlockyCharacter(color: number): BlockyCharacter {
  const shirt = new THREE.Color(color).getHex();
  const shirtShade = shadeOf(color, 0.78);
  const bodyMaterial = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  const headMaterial = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  const group = new THREE.Group();
  group.name = 'player_actor';
  group.rotation.order = 'YXZ';
  group.userData.blockyCharacter = true;
  const bodyRoot = pivot('player_body_root', group, 0, 0, 0);
  bodyRoot.rotation.order = 'YXZ';

  // ---- hips and legs ---------------------------------------------------
  const hips = pivot('player_hips', bodyRoot, 0, HIP_Y, 0);
  hips.add(blockMesh('player_pelvis', [
    { size: [0.48, 0.18, 0.26], at: [0, 0.02, 0], color: PALETTE.pants },
    { size: [0.5, 0.075, 0.285], at: [0, 0.08, 0], color: PALETTE.belt, shade: 0 },
    { size: [0.09, 0.06, 0.02], at: [0, 0.08, -0.145], color: PALETTE.buckle, bevel: 0.008, shade: 0 },
    { size: [0.12, 0.13, 0.08], at: [0.2, -0.02, -0.06], color: PALETTE.pouch, bevel: 0.015 },
  ], bodyMaterial));
  const legs = [-1, 1].map((side) => {
    const leg = pivot(side < 0 ? 'player_leg_l_pivot' : 'player_leg_r_pivot', hips, side * BLOCKY.hipWidth, 0, 0);
    leg.add(blockMesh(`player_thigh_${side < 0 ? 'l' : 'r'}`, [
      { size: [0.22, BLOCKY.thigh + 0.03, 0.24], at: [0, -BLOCKY.thigh / 2 + 0.01, 0], color: PALETTE.pants },
      { size: [0.06, 0.14, 0.1], at: [side * 0.12, -0.2, -0.01], color: PALETTE.pouch, bevel: 0.012 },
    ], bodyMaterial));
    const shin = pivot(`player_shin_${side < 0 ? 'l' : 'r'}`, leg, 0, -BLOCKY.thigh, 0);
    shin.add(blockMesh(`player_shin_mesh_${side < 0 ? 'l' : 'r'}`, [
      { size: [0.205, BLOCKY.shin + 0.02, 0.225], at: [0, -BLOCKY.shin / 2, 0], color: PALETTE.pantsShade },
      { size: [0.17, 0.13, 0.05], at: [0, -0.06, -0.125], color: PALETTE.knee, bevel: 0.018, shade: 0.08 },
    ], bodyMaterial));
    const foot = pivot(`player_foot_${side < 0 ? 'l' : 'r'}`, shin, 0, -BLOCKY.shin, 0);
    foot.add(blockMesh(`player_boot_${side < 0 ? 'l' : 'r'}`, [
      { size: [0.225, 0.1, 0.3], at: [0, -0.045, -0.045], color: PALETTE.boot },
      { size: [0.235, 0.035, 0.315], at: [0, -BLOCKY.ankle + 0.018, -0.045], color: PALETTE.sole, bevel: 0.01, shade: 0 },
      { size: [0.215, 0.07, 0.07], at: [0, 0.03, 0.06], color: shadeOf(PALETTE.boot, 0.85) },
    ], bodyMaterial));
    const toe = pivot(`player_toe_${side < 0 ? 'l' : 'r'}`, foot, 0, -BLOCKY.ankle, -0.19);
    return { leg, shin, foot, toe };
  });

  // ---- torso, arms and head ---------------------------------------------
  const spine = pivot('player_spine', bodyRoot, 0, HIP_Y + 0.06, 0);
  const body = blockMesh('player_body', [
    { size: [0.48, BLOCKY.torso - 0.02, 0.26], at: [0, BLOCKY.torso / 2 - 0.02, 0], color: shirt, shade: 0.2 },
    // Plate carrier: front and back panels with a lighter rim.
    { size: [0.44, 0.34, 0.06], at: [0, 0.37, -0.145], color: PALETTE.vest },
    { size: [0.42, 0.05, 0.065], at: [0, 0.545, -0.145], color: PALETTE.vestEdge, bevel: 0.012 },
    { size: [0.44, 0.36, 0.05], at: [0, 0.37, 0.145], color: PALETTE.vest },
    { size: [0.1, 0.13, 0.05], at: [-0.13, 0.26, -0.19], color: PALETTE.pouch, bevel: 0.015 },
    { size: [0.1, 0.13, 0.05], at: [0, 0.26, -0.19], color: PALETTE.pouch, bevel: 0.015 },
    { size: [0.1, 0.13, 0.05], at: [0.13, 0.26, -0.19], color: PALETTE.pouch, bevel: 0.015 },
    { size: [0.06, 0.05, 0.02], at: [-0.12, 0.45, -0.18], color: shirt, bevel: 0.006, shade: 0 },
    // Shoulder straps and a compact pack that keeps the back readable at range.
    { size: [0.07, 0.07, 0.3], at: [-0.15, BLOCKY.torso - 0.04, 0], color: PALETTE.strap, bevel: 0.01 },
    { size: [0.07, 0.07, 0.3], at: [0.15, BLOCKY.torso - 0.04, 0], color: PALETTE.strap, bevel: 0.01 },
    { size: [0.36, 0.38, 0.15], at: [0, 0.35, 0.235], color: PALETTE.pack },
    { size: [0.3, 0.12, 0.05], at: [0, 0.29, 0.325], color: PALETTE.packEdge, bevel: 0.015 },
    { size: [0.38, 0.09, 0.1], at: [0, 0.57, 0.24], color: shirtShade, bevel: 0.03 },
    { size: [0.2, 0.06, 0.2], at: [0, BLOCKY.torso, 0], color: PALETTE.skinShade, shade: 0 },
  ], bodyMaterial);
  spine.add(body);

  const headPivot = pivot('player_head_pivot', spine, 0, BLOCKY.torso + 0.02, 0);
  const s = BLOCKY.head;
  const head = blockMesh('player_head', [
    { size: [s, s, s], at: [0, s / 2, 0], color: PALETTE.skin, bevel: 0.03, shade: 0.1 },
    // Face: whites, pupils, brows and a nose block. Geometry, not texture,
    // so it stays crisp at every distance and mip level.
    { size: [0.085, 0.075, 0.02], at: [-0.085, s * 0.55, -s / 2 - 0.004], color: PALETTE.eyeWhite, bevel: 0, shade: 0 },
    { size: [0.085, 0.075, 0.02], at: [0.085, s * 0.55, -s / 2 - 0.004], color: PALETTE.eyeWhite, bevel: 0, shade: 0 },
    { size: [0.045, 0.06, 0.02], at: [-0.067, s * 0.545, -s / 2 - 0.011], color: PALETTE.eye, bevel: 0, shade: 0 },
    { size: [0.045, 0.06, 0.02], at: [0.103, s * 0.545, -s / 2 - 0.011], color: PALETTE.eye, bevel: 0, shade: 0 },
    { size: [0.11, 0.028, 0.025], at: [-0.085, s * 0.67, -s / 2 - 0.006], color: PALETTE.brow, bevel: 0, shade: 0 },
    { size: [0.11, 0.028, 0.025], at: [0.085, s * 0.67, -s / 2 - 0.006], color: PALETTE.brow, bevel: 0, shade: 0 },
    { size: [0.06, 0.07, 0.045], at: [0, s * 0.42, -s / 2 - 0.012], color: PALETTE.skinShade, bevel: 0.01, shade: 0 },
    { size: [0.12, 0.022, 0.02], at: [0, s * 0.26, -s / 2 - 0.003], color: 0x8e4f3c, bevel: 0, shade: 0 },
    // Ears.
    { size: [0.04, 0.09, 0.07], at: [-s / 2 - 0.012, s * 0.5, 0.02], color: PALETTE.skinShade, bevel: 0.01 },
    { size: [0.04, 0.09, 0.07], at: [s / 2 + 0.012, s * 0.5, 0.02], color: PALETTE.skinShade, bevel: 0.01 },
  ], headMaterial);
  headPivot.add(head);
  const hair = blockMesh('player_hair', [
    { size: [s + 0.03, 0.12, s + 0.03], at: [0, s - 0.03, 0.005], color: PALETTE.hair, bevel: 0.025 },
    { size: [s + 0.03, 0.22, 0.09], at: [0, s * 0.62, s / 2 - 0.03], color: PALETTE.hair, bevel: 0.02 },
    { size: [0.06, 0.16, s * 0.62], at: [-s / 2 - 0.006, s * 0.72, 0.07], color: PALETTE.hair, bevel: 0.015 },
    { size: [0.06, 0.16, s * 0.62], at: [s / 2 + 0.006, s * 0.72, 0.07], color: PALETTE.hair, bevel: 0.015 },
    { size: [0.17, 0.07, 0.06], at: [0.1, s * 0.86, -s / 2 + 0.005], color: PALETTE.hair, bevel: 0.015 },
    // Bandana in the player's colour: the team read from every side.
    { size: [s + 0.045, 0.065, s + 0.045], at: [0, s * 0.8, 0], color: shirt, bevel: 0.015, shade: 0 },
    { size: [0.1, 0.11, 0.04], at: [0.08, s * 0.66, s / 2 + 0.03], color: shirtShade, bevel: 0.012, rot: [0, 0, 0.35] },
  ], bodyMaterial);
  headPivot.add(hair);
  const helmet = blockMesh('player_helmet', [
    { size: [s + 0.07, 0.19, s + 0.07], at: [0, s * 0.88, 0.005], color: PALETTE.helmet, bevel: 0.04 },
    { size: [s + 0.09, 0.045, s + 0.09], at: [0, s * 0.74, 0.005], color: PALETTE.helmetEdge, bevel: 0.015, shade: 0 },
    { size: [0.05, 0.13, 0.05], at: [-s / 2 - 0.03, s * 0.62, 0], color: PALETTE.strap, bevel: 0.01 },
    { size: [0.05, 0.13, 0.05], at: [s / 2 + 0.03, s * 0.62, 0], color: PALETTE.strap, bevel: 0.01 },
    { size: [0.16, 0.06, 0.05], at: [0, s * 0.94, -s / 2 - 0.04], color: PALETTE.strap, bevel: 0.012 },
  ], bodyMaterial);
  helmet.visible = false;
  headPivot.add(helmet);

  const arms = [-1, 1].map((side) => {
    const tag = side < 0 ? 'l' : 'r';
    const arm = pivot(`player_arm_${tag}_pivot`, spine, side * BLOCKY.shoulderX, BLOCKY.torso - BLOCKY.shoulderDrop, 0);
    arm.add(blockMesh(`player_upper_arm_${tag}`, [
      { size: [0.19, BLOCKY.upperArm + 0.05, 0.2], at: [0, -BLOCKY.upperArm / 2 + 0.03, 0], color: shirt, shade: 0.2 },
      { size: [0.21, 0.1, 0.22], at: [0, 0.02, 0], color: shirtShade, bevel: 0.03 },
    ], bodyMaterial));
    const forearm = pivot(`player_forearm_${tag}`, arm, 0, -BLOCKY.upperArm, 0);
    forearm.add(blockMesh(`player_forearm_mesh_${tag}`, [
      { size: [0.165, BLOCKY.forearm, 0.175], at: [0, -BLOCKY.forearm / 2, 0], color: PALETTE.skin, shade: 0.12 },
      { size: [0.2, 0.07, 0.205], at: [0, -0.02, 0], color: shirtShade, bevel: 0.02 },
    ], bodyMaterial));
    const hand = pivot(`player_hand_${tag}`, forearm, 0, -BLOCKY.forearm, 0);
    hand.add(blockMesh(`player_glove_${tag}`, [
      { size: [0.155, 0.15, 0.16], at: [0, -0.07, 0], color: PALETTE.glove, bevel: 0.025 },
      { size: [0.05, 0.08, 0.06], at: [-side * 0.08, -0.06, -0.05], color: PALETTE.glove, bevel: 0.012 },
    ], bodyMaterial));
    const grip = pivot(`player_grip_${tag}`, hand, 0, -BLOCKY.palm, -0.01);
    return { arm, forearm, hand, grip };
  });

  const weaponSocket = new THREE.Group();
  weaponSocket.name = 'player_weapon_socket';
  weaponSocket.scale.setScalar(GUN_SCALE);
  group.add(weaponSocket);

  return {
    group, bodyRoot, hips, spine, body, head, hair, headPivot, helmet, weaponSocket,
    armLeft: arms[0].arm, armRight: arms[1].arm,
    forearmLeft: arms[0].forearm, forearmRight: arms[1].forearm,
    handLeft: arms[0].hand, handRight: arms[1].hand,
    gripLeft: arms[0].grip, gripRight: arms[1].grip,
    legLeft: legs[0].leg, legRight: legs[1].leg,
    shinLeft: legs[0].shin, shinRight: legs[1].shin,
    footLeft: legs[0].foot, footRight: legs[1].foot,
    toeLeft: legs[0].toe, toeRight: legs[1].toe,
    bodyMaterial, headMaterial,
  };
}

// =========================================================================
// Animation
// =========================================================================

export interface BlockyMotionInput {
  speed: number;
  /** World-space horizontal velocity; turned into actor space with the actor yaw. */
  vx: number;
  vz: number;
  verticalVelocity: number;
  grounded: boolean;
  sprinting: boolean;
  sneaking: boolean;
  prone: boolean;
  aiming: boolean;
  /** 0..1 reload progress, or -1. */
  reloadProgress: number;
  /** Seconds since the last shot (large when idle). */
  sinceFire: number;
  /** 0..1 melee progress, or -1. */
  meleeProgress: number;
  /** 0..1 hit flinch envelope. */
  hit: number;
  hitSide: number;
  weapon: WeaponType | null;
  /** Look pitch in radians, positive looks up. */
  pitch: number;
  lean: number;
  time: number;
}

type HoldKind = 'long' | 'pistol' | 'hand';

const holdKind = (weapon: WeaponType | null): HoldKind =>
  weapon === 'rifle' || weapon === 'shotgun' || weapon === 'sniper' ? 'long'
    : weapon === 'pistol' ? 'pistol' : 'hand';

const damp = THREE.MathUtils.damp;
const clamp = THREE.MathUtils.clamp;
const lerp = THREE.MathUtils.lerp;
const smoothstep = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/** Metres covered by one full gait cycle (two steps). Grows with speed like a real stride. */
export function blockyCycleLength(speed: number): number {
  return clamp(0.95 + 0.26 * speed, 1.15, 3.4);
}

/** Thigh swing that makes the planted foot travel exactly with the ground. */
export function blockyStrideAmplitude(speed: number, crouch = 0): number {
  const run = smoothstep(2.5, 8.5, speed);
  const stanceShare = lerp(0.5, 0.36, run);
  const reach = lerp(LEG - 0.06, 0.62, crouch);
  return Math.asin(Math.min(0.86, stanceShare * blockyCycleLength(speed) / (2 * reach)));
}

const UP = new THREE.Vector3(0, 1, 0);
const tmpAxis = new THREE.Vector3();
const tmpQuat = new THREE.Quaternion();
const tmpVec = new THREE.Vector3();
const tmpVec2 = new THREE.Vector3();

export class BlockyAnimator {
  private phase = 0;
  private speed = 0;
  private move = 0;
  private run = 0;
  private crouch = 0;
  private prone = 0;
  private air = 0;
  private rise = 0;
  private aim = 0;
  private sprintCarry = 0;
  private gun = 0;
  private dirX = 0;
  private dirZ = -1;
  private hipYaw = 0;
  private bodyDrop = 0;
  private reload = 0;
  private holdPitch = 0;
  private initialized = false;
  private readonly landing = new LandingMotion();
  private readonly solvers: [TwoBoneIK, TwoBoneIK];
  private readonly pole = new THREE.Vector3();
  private readonly target = new THREE.Vector3();
  private socketParent: 'actor' | 'hand' = 'actor';
  /** Exposed for reviews and tests. */
  readonly review = { phase: 0, amplitude: 0, cycleLength: 0, footLeftY: 0, footRightY: 0, hipHeight: 0 };

  constructor(private readonly rig: BlockyCharacter) {
    rig.group.updateMatrixWorld(true);
    this.solvers = [
      new TwoBoneIK(rig.armLeft, rig.forearmLeft, rig.gripLeft),
      new TwoBoneIK(rig.armRight, rig.forearmRight, rig.gripRight),
    ];
  }

  reset(): void {
    this.initialized = false;
    this.phase = this.speed = this.move = this.run = this.crouch = this.prone = this.air = 0;
    this.aim = this.sprintCarry = this.hipYaw = this.bodyDrop = this.reload = this.holdPitch = 0;
    this.landing.reset();
  }

  update(dt: number, input: BlockyMotionInput): void {
    const r = this.rig;
    const step = this.initialized ? Math.min(0.1, Math.max(0, dt)) : 1;
    const k = (rate: number) => (this.initialized ? rate : 1000);
    this.initialized = true;
    const kind = holdKind(input.weapon);

    // ---- smoothed intent -------------------------------------------------
    this.speed = damp(this.speed, Math.max(0, input.speed), k(10), step);
    const moving = this.speed > 0.25 ? smoothstep(0.25, 1.4, this.speed) : 0;
    this.move = damp(this.move, moving, k(9), step);
    this.run = damp(this.run, smoothstep(2.5, 8.5, this.speed), k(6), step);
    const landing = this.landing.update(step, input.grounded, input.verticalVelocity);
    this.crouch = damp(this.crouch, input.sneaking && !input.prone ? 1 : 0, k(10), step);
    this.prone = damp(this.prone, input.prone ? 1 : 0, k(7), step);
    this.air = damp(this.air, input.grounded ? 0 : 1, k(input.grounded ? 14 : 9), step);
    this.rise = damp(this.rise, (Math.tanh(input.verticalVelocity / 3) + 1) / 2, k(10), step);
    this.aim = damp(this.aim, input.aiming ? 1 : 0, k(12), step);
    const firing = input.sinceFire < 0.35;
    this.sprintCarry = damp(this.sprintCarry,
      input.sprinting && !input.aiming && !firing && input.grounded && this.speed > 1 && input.reloadProgress < 0 ? 1 : 0,
      k(8), step);
    this.gun = damp(this.gun, kind === 'hand' ? 0 : 1, k(14), step);
    this.reload = damp(this.reload, input.reloadProgress >= 0 ? 1 : 0, k(10), step);

    // Movement direction in actor space (forward is -Z). Keep the last
    // heading while slowing down so the stride does not snap sideways.
    const yaw = r.group.rotation.y;
    const cos = Math.cos(yaw), sin = Math.sin(yaw);
    const localX = input.vx * cos - input.vz * sin;
    const localZ = input.vx * sin + input.vz * cos;
    const planar = Math.hypot(localX, localZ);
    if (planar > 0.3) {
      const blend = 1 - Math.exp(-step * 12);
      this.dirX += (localX / planar - this.dirX) * blend;
      this.dirZ += (localZ / planar - this.dirZ) * blend;
      const n = Math.hypot(this.dirX, this.dirZ) || 1;
      this.dirX /= n; this.dirZ /= n;
    }
    const backwards = this.dirZ > 0.2;
    // Turn the pelvis into a sidestep (max ~26 deg); the rest of the sideways
    // component is carried by a narrower lateral leg swing.
    const lateral = clamp(this.dirX * (backwards ? -1 : 1), -1, 1);
    const yawTarget = input.prone ? 0 : clamp(-lateral * 0.62, -0.46, 0.46) * this.move;
    this.hipYaw = damp(this.hipYaw, yawTarget, k(10), step);

    // ---- gait phase: advanced by distance, never by wall time --------------
    const cycleLength = input.prone ? 1.1 : blockyCycleLength(this.speed);
    if (input.grounded || input.prone) this.phase += (Math.PI * 2 * this.speed * step) / cycleLength;
    this.phase %= Math.PI * 8;
    const amplitude = (input.prone ? 0.32 : blockyStrideAmplitude(this.speed, this.crouch)) * this.move
      * lerp(1, 0.62, Math.abs(this.dirX) * (1 - Math.abs(this.hipYaw) / 0.6));
    this.review.phase = this.phase;
    this.review.amplitude = amplitude;
    this.review.cycleLength = cycleLength;

    // Swing axis inside the yawed pelvis: the foot travels along the motion.
    const hc = Math.cos(-this.hipYaw), hs = Math.sin(-this.hipYaw);
    const hipDirX = this.dirX * hc - this.dirZ * hs;
    const hipDirZ = this.dirX * hs + this.dirZ * hc;
    tmpAxis.set(-hipDirZ, 0, hipDirX);
    if (tmpAxis.lengthSq() < 1e-6) tmpAxis.set(1, 0, 0);
    tmpAxis.normalize();

    // ---- legs ---------------------------------------------------------------
    const legs = [
      { leg: r.legLeft, shin: r.shinLeft, foot: r.footLeft, phase: this.phase, side: -1 },
      { leg: r.legRight, shin: r.shinRight, foot: r.footRight, phase: this.phase + Math.PI, side: 1 },
    ];
    let lowestFoot = 0;
    const footHeights: number[] = [];
    for (const leg of legs) {
      const swing = Math.sin(leg.phase);
      const forward = Math.cos(leg.phase); // >0 while this foot travels forward (swing phase)
      let thigh = swing * amplitude;
      const lift = Math.pow(Math.max(0, forward), 1.3) * this.move;
      let knee = -(0.1 * this.move + lift * lerp(0.55, 1.35, this.run) + Math.max(0, swing) * 0.12 * this.move);
      let foot = 0;
      // Crouch: fold hip and knee so the shin stays under the pelvis.
      thigh = lerp(thigh, 0.9 + thigh * 0.65, this.crouch);
      knee = lerp(knee, -1.65 + knee * 0.55, this.crouch);
      // Airborne: tuck on the way up, reach for the floor on the way down.
      const tuck = 0.2 + this.rise * 0.55;
      const airThigh = (leg.side < 0 ? 0.85 : 0.35) * tuck + 0.08;
      const airKnee = -(0.35 + this.rise * 0.85) * (leg.side < 0 ? 1 : 0.8);
      thigh = lerp(thigh, airThigh, this.air);
      knee = lerp(knee, airKnee, this.air);
      // Landing absorption.
      thigh += landing * 0.55;
      knee -= landing * 1.0;
      // Prone: legs straight back with a little crawl.
      thigh = lerp(thigh, -0.08 + swing * 0.18 * this.move, this.prone);
      knee = lerp(knee, -0.12 - Math.max(0, forward) * 0.5 * this.move, this.prone);
      // Keep the sole level with the ground; push off the toes at the back.
      const toeOff = Math.max(0, -swing) * Math.max(0, -forward) * (0.25 + this.run * 0.45) * this.move;
      foot = -(thigh + knee) * (1 - this.air * 0.4) - toeOff * (1 - this.air);
      foot = lerp(foot, -1.25, this.prone);

      tmpQuat.setFromAxisAngle(tmpAxis, thigh);
      // Splay the feet slightly; much wider in prone.
      leg.leg.quaternion.copy(tmpQuat).multiply(
        new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -leg.side * lerp(0.035, 0.12, this.prone)));
      leg.shin.rotation.set(knee, 0, 0);
      leg.foot.rotation.set(foot, 0, 0);
      // Vertical drop of this sole below the hip joint.
      const drop = BLOCKY.thigh * Math.cos(thigh) + BLOCKY.shin * Math.cos(thigh + knee) + BLOCKY.ankle;
      footHeights.push(drop);
      lowestFoot = Math.max(lowestFoot, drop);
    }
    this.review.footLeftY = footHeights[0];
    this.review.footRightY = footHeights[1];

    // Pelvis height follows the planted leg, so the contact foot neither
    // floats nor sinks at any stride length or crouch depth.
    const standingDrop = LEG - lowestFoot;
    const targetDrop = this.air > 0.5 ? lerp(standingDrop, 0.06, this.air) : standingDrop;
    this.bodyDrop = damp(this.bodyDrop, targetDrop, k(input.grounded ? 30 : 10), step);
    const breathe = Math.sin(input.time * 2.1) * 0.008 * (1 - this.move) * (1 - this.prone);
    r.hips.rotation.set(0, this.hipYaw, Math.sin(this.phase) * 0.04 * this.move * (1 - this.prone));
    this.review.hipHeight = HIP_Y - this.bodyDrop;

    // ---- body root: crouch drop, prone, lean, flinch ------------------------
    const proneLift = 0.06;
    r.bodyRoot.position.y = lerp(-this.bodyDrop + breathe, proneLift, this.prone);
    r.bodyRoot.position.z = lerp(0, 0.86, this.prone);
    r.bodyRoot.rotation.x = -Math.PI / 2 * this.prone;
    r.bodyRoot.rotation.z = (input.prone ? 0 : input.lean) + input.hit * input.hitSide * 0.08;

    // ---- spine: run lean, crouch hunch, twist back toward aim ----------------
    const runLean = -lerp(0.04, 0.2, this.run) * this.move * (1 - this.crouch * 0.5) * (1 - this.aim * 0.6);
    const crouchLean = -0.26 * this.crouch;
    // A rifle stance blades the chest: the left shoulder leads so the support
    // hand reaches the foregrip. Pistols and sprinting square the shoulders.
    const blade = kind === 'long' ? -0.32 * this.gun * (1 - this.sprintCarry) * (1 - this.prone) : 0;
    r.spine.rotation.set(
      (runLean + crouchLean) * (1 - this.prone) + (input.hit * -0.1),
      blade - this.hipYaw * 0.25 + Math.sin(this.phase) * 0.06 * this.move * (1 - this.gun) * (1 - this.prone),
      0,
      'YXZ',
    );

    // ---- head follows the aim ray -----------------------------------------
    const spinePitch = r.spine.rotation.x;
    const lookUp = clamp(input.pitch, -1.1, 1.1);
    r.headPivot.rotation.set(
      clamp(lookUp * 0.7 - spinePitch * 0.6, -0.8, 0.8) + this.prone * 1.42,
      -blade * 0.9, 0, 'YXZ',
    );

    // ---- arms ---------------------------------------------------------------
    r.group.updateMatrixWorld(true);
    const holdingGun = this.gun > 0.02;
    if (holdingGun && input.weapon && kind !== 'hand') {
      this.placeGun(step, input, kind);
      this.attachSocket('actor');
      this.solveArms(input, kind);
    } else {
      this.attachSocket('hand');
      this.poseFreeArms(input, legs[0].phase, amplitude);
    }
  }

  private attachSocket(where: 'actor' | 'hand'): void {
    if (this.socketParent === where && this.rig.weaponSocket.parent) return;
    this.socketParent = where;
    const socket = this.rig.weaponSocket;
    (where === 'actor' ? this.rig.group : this.rig.handRight).add(socket);
    socket.position.set(0, 0, 0);
    socket.rotation.set(0, 0, 0);
  }

  /** Weapon frame in actor space: low ready, shouldered aim, sprint carry. */
  private placeGun(step: number, input: BlockyMotionInput, kind: HoldKind): void {
    const r = this.rig;
    const pistol = kind === 'pistol';
    const shoulderY = HIP_Y + 0.06 + BLOCKY.torso - BLOCKY.shoulderDrop;
    const crouchDrop = -r.bodyRoot.position.y * (1 - this.prone);
    const aim = this.aim;
    const sprint = this.sprintCarry;
    // Offsets are from a pivot between the shoulders.
    // Long guns: primary grip at the hip-chest line, stock into the shoulder on
    // aim. Pistols: arms extended. Every target stays inside the 0.68 m reach.
    const offset = tmpVec.set(
      lerp(pistol ? 0.08 : 0.13, pistol ? 0.02 : 0.11, aim),
      lerp(pistol ? -0.24 : -0.2, pistol ? -0.06 : -0.08, aim),
      lerp(pistol ? -0.4 : -0.2, pistol ? -0.5 : -0.16, aim),
    );
    offset.x = lerp(offset.x, pistol ? 0.16 : 0.04, sprint);
    offset.y = lerp(offset.y, pistol ? -0.36 : -0.27, sprint);
    offset.z = lerp(offset.z, pistol ? -0.18 : -0.17, sprint);
    // Reload: tip the weapon toward the chest so the magazine well faces the free hand.
    const reload = reloadPose(input.reloadProgress);
    offset.y += this.reload * 0.06;
    offset.z += this.reload * 0.1;
    const recoil = weaponRecoil(clamp(input.sinceFire / 0.18, 0, 1));
    offset.z += recoil * (pistol ? 0.05 : 0.07);

    // The aim ray pivots at the shoulders; the carry pitch is additive.
    const pitchTarget = clamp(input.pitch, -1.2, 1.2) * lerp(0.85, 1, aim);
    this.holdPitch = damp(this.holdPitch, pitchTarget, 20, step);
    const carry = -(1 - aim) * 0.12 - sprint * 0.55 - this.reload * 0.35 + recoil * 0.12 - (1 - this.gun) * 0.6;
    const pitch = this.holdPitch * (1 - sprint * 0.7);
    tmpQuat.setFromAxisAngle(new THREE.Vector3(1, 0, 0), pitch);
    offset.applyQuaternion(tmpQuat);
    const pivot = tmpVec2.set(0.04, shoulderY - crouchDrop, 0);
    if (this.prone > 0.01) {
      // Lying down: the gun rests in front of the face, just above the ground.
      const proneFrame = new THREE.Vector3(pistol ? 0.04 : 0.1, 0.36, pistol ? -0.98 : -0.82);
      pivot.lerp(proneFrame, this.prone);
      offset.multiplyScalar(1 - this.prone);
    }
    const socket = r.weaponSocket;
    socket.scale.setScalar(GUN_SCALE);
    socket.position.copy(pivot).add(offset);
    socket.rotation.set(pitch + carry, sprint * 0.55 + (1 - aim) * 0.04, -reload.reach * 0.45 - sprint * 0.2, 'YXZ');
  }

  private solveArms(input: BlockyMotionInput, kind: HoldKind): void {
    const r = this.rig;
    const socket = r.weaponSocket;
    socket.updateMatrixWorld(true);
    const primary = socket.getObjectByName('weapon-primary-grip');
    const support = socket.getObjectByName('weapon-support-grip');
    const magazine = socket.getObjectByName('weapon-magazine-grip');
    if (!primary) return;
    const actorQuat = tmpQuat.setFromAxisAngle(UP, r.group.rotation.y);
    // Right hand on the grip; elbow down and out.
    primary.getWorldPosition(this.target);
    this.pole.set(0.8, -1, 0.35).applyQuaternion(actorQuat);
    r.armRight.quaternion.identity();
    r.forearmRight.quaternion.identity();
    r.handRight.quaternion.identity();
    this.solvers[1].solve(this.target, this.pole, true);
    // Support hand on the foregrip, travelling to the magazine during reload.
    const supportPoint = support ?? primary;
    supportPoint.getWorldPosition(this.target);
    if (this.reload > 0.01 && input.reloadProgress >= 0) {
      const pose = reloadPose(input.reloadProgress);
      const mag = (magazine ?? primary).getWorldPosition(tmpVec);
      mag.y -= 0.05 + pose.magazine * 0.25;
      this.target.lerp(mag, pose.reach);
    }
    if (kind === 'pistol' && !support) this.target.add(new THREE.Vector3(-0.05, -0.02, 0.02).applyQuaternion(actorQuat));
    this.pole.set(-0.9, -1, 0.2).applyQuaternion(actorQuat);
    r.armLeft.quaternion.identity();
    r.forearmLeft.quaternion.identity();
    r.handLeft.quaternion.identity();
    this.solvers[0].solve(this.target, this.pole, true);
  }

  /** Knife, throwables and empty hands: counter-swing to the legs. */
  private poseFreeArms(input: BlockyMotionInput, leftPhase: number, amplitude: number): void {
    const r = this.rig;
    const swing = Math.sin(leftPhase);
    const armAmp = amplitude * lerp(0.85, 1.25, this.run) * (1 - this.crouch * 0.5) * (1 - this.air);
    const elbow = lerp(0.35, 1.45, this.run) * this.move + 0.25;
    const melee = input.meleeProgress >= 0 ? input.meleeProgress : -1;
    // Thrust: wind back, punch forward, recover.
    const strike = melee < 0 ? 0 : melee < 0.3 ? -smoothstep(0, 0.3, melee) * 0.5
      : melee < 0.55 ? lerp(-0.5, 1.55, smoothstep(0.3, 0.55, melee)) : lerp(1.55, 0, smoothstep(0.55, 1, melee));
    const ready = input.weapon === 'knife' ? 0.35 : input.weapon ? 0.45 : 0;
    const airLift = this.air * (0.5 + this.rise * 0.6);
    const proneReach = this.prone;
    const leftX = lerp(-swing * armAmp + airLift * 0.6, 1.35 + Math.sin(this.phase) * 0.25 * this.move, proneReach);
    const rightX = lerp(swing * armAmp * (1 - ready * 0.6) + ready + airLift * 0.4 + Math.max(0, strike), 1.35 - Math.sin(this.phase) * 0.25 * this.move, proneReach);
    r.armLeft.rotation.set(leftX, 0, -0.1 - airLift * 0.5, 'XYZ');
    r.armRight.rotation.set(rightX - Math.max(0, -strike) * 0.4, 0, 0.1 + airLift * 0.5 - Math.max(0, strike) * 0.15, 'XYZ');
    r.forearmLeft.rotation.set(lerp(elbow + Math.max(0, swing) * 0.25 * this.move, 0.4, proneReach), 0, 0);
    r.forearmRight.rotation.set(lerp(elbow + ready * 0.9 - Math.max(0, strike) * 0.6 + Math.max(0, -strike) * 0.8, 0.4, proneReach), 0, 0);
    r.handLeft.rotation.set(0, 0, 0);
    r.handRight.rotation.set(0, 0, 0);
    // The held item sits in the right palm, blade or fuse forward.
    const socket = r.weaponSocket;
    socket.scale.setScalar(input.weapon === 'knife' ? KNIFE_SCALE : GUN_SCALE);
    if (input.weapon === 'knife') {
      socket.rotation.set(-Math.PI / 2 + 0.25, 0, Math.PI / 2);
      socket.updateMatrixWorld(true);
      const grip = socket.getObjectByName('knife-safe-grip');
      socket.position.set(0, -BLOCKY.palm, -0.01);
      if (grip) {
        const local = socket.worldToLocal(grip.getWorldPosition(tmpVec2));
        socket.position.sub(local.multiply(socket.scale).applyQuaternion(socket.quaternion));
      }
    } else {
      socket.position.set(0, -BLOCKY.palm - 0.04, -0.02);
      socket.rotation.set(0, 0, 0);
    }
  }
}
