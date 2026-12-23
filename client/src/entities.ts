// Dynamic scene objects: remote players (interpolated in main.ts), pickups,
// projectiles, care package, tracer/explosion FX and the first-person viewmodel.
import * as THREE from 'three';
import { WEAPONS, type WeaponType } from '@shared/constants';
import { PLAYER_SKINS } from '@shared/multiplayer';
import type { PickupInfo, SmokeSnap, SnapProjectile } from '@shared/protocol';
import type { ImpactSurface, Vec3 } from '@shared/physics';
import { deriveSeed, mulberry32, type Rng } from '@shared/rng';
import {
  CharacterAnimationStateMachine,
  LandingMotion,
  sampleVictoryPose,
  selectCharacterAction,
  type CharacterAction,
  type LocomotionState,
} from './character-animation';
import { gameAssets, isSharedAssetResource } from './game-assets';
import { droppedPickupPose } from './pickup-drop-animation';
import { shouldShowSpectatorLabel } from './spectator-labels';
import { bindGunMechanism, firstPersonWeapon, reloadPose, weaponRecoil, meleeEnvelope } from './first-person-weapon';
import type { FootGroundSampler } from './soldier-locomotion';
import { SoldierMotion } from './soldier-motion';
import { CharacterPoseTransition } from './character-pose-transition';
import { SoldierCrouchMotion } from './soldier-crouch-motion';
import { SoldierGunHold } from './soldier-gun-hold';
import { rigViewWrist, articulateKnifeWrist, viewHandGripWorld, applyKnifeFingers } from './view-hand-wrist';
import { SoldierHands, attachSoldierKnife } from './soldier-hands';
import { butterflyKnife, applyKnifePose, blendKnifePose, knifePose, KNIFE_DRAW_SECONDS, KNIFE_INSPECT_SECONDS, type KnifePose } from './butterfly-knife';

const PLAYER_COLORS = PLAYER_SKINS.map((skin) => skin.color);
const HIT_FLASH_BODY = new THREE.Color(0xffffff);
const HIT_FLASH_HEAD = new THREE.Color(0xffe7a3);
const FLASH_FACE_WHITE = new THREE.Color(0xffffff);

interface PlayerRig {
  group: THREE.Group;
  nameLabel: THREE.Sprite;
  playerName: string;
  body: THREE.Mesh;
  head: THREE.Mesh;
  hair?: THREE.Object3D;
  headPivot: THREE.Object3D;
  skinned: boolean;
  helmet: THREE.Object3D;
  weapon: THREE.Group;
  armLeft: THREE.Object3D;
  armRight: THREE.Object3D;
  forearmLeft?: THREE.Object3D;
  forearmRight?: THREE.Object3D;
  handLeft?: THREE.Object3D;
  handRight?: THREE.Object3D;
  legLeft: THREE.Object3D;
  legRight: THREE.Object3D;
  shinLeft?: THREE.Object3D;
  shinRight?: THREE.Object3D;
  footLeft?: THREE.Object3D;
  footRight?: THREE.Object3D;
  toeLeft?: THREE.Object3D;
  toeRight?: THREE.Object3D;
  armLeftBase: THREE.Euler;
  armRightBase: THREE.Euler;
  forearmLeftBase?: THREE.Euler;
  forearmRightBase?: THREE.Euler;
  legLeftBase: THREE.Euler;
  legRightBase: THREE.Euler;
  shinLeftBase?: THREE.Euler;
  shinRightBase?: THREE.Euler;
  footLeftBase?: THREE.Euler;
  footRightBase?: THREE.Euler;
  headBase: THREE.Euler;
  weaponBasePosition: THREE.Vector3;
  lookPitch: number;
  currentWeapon: WeaponType | null;
  animation: CharacterAnimationStateMachine;
  locomotion: LocomotionState;
  action: CharacterAction;
  speed: number;
  verticalVelocity?: number;
  poseTransition?: CharacterPoseTransition;
  crouchMotion?: SoldierCrouchMotion;
  gait?: SoldierMotion;
  gunHold?: SoldierGunHold;
  mechanism?: ReturnType<typeof bindGunMechanism>;
  hands?: SoldierHands;
  motionVelocity?: THREE.Vector3;
  strideYaw?: number;
  strideTarget?: number;
  gunPoseBlend?: number;
  aimPoseBlend?: number;
  reloadPoseBlend?: number;
  footGroundOffset?: number;
  backwards?: boolean;
  lean?: number;
  leanTarget?: number;
  legLeftY?: number;
  legRightY?: number;
  reloadElapsed?: number;
  grounded: boolean;
  sprinting: boolean;
  sneaking: boolean;
  prone: boolean;
  reloading: boolean;
  aiming: boolean;
  fireT: number;
  meleeT: number;
  hitT: number;
  blindedTarget: number;
  blindedBlend: number;
  flashT: number;
  bodyBaseEmissive: THREE.Color;
  headBaseEmissive: THREE.Color;
  headBaseEmissiveIntensity: number;
  alive: boolean;
  forcedDeath: boolean;
  deathT: number;
  deathSide: number;
  baseY: number;
  celebrating: boolean;
  celebrationT: number;
  celebrationWeight: number;
  celebrationYaw: number;
  celebrationStart?: {
    rootPitch: number; rootRoll: number;
    armLeft: THREE.Euler; armRight: THREE.Euler;
    forearmLeft?: THREE.Euler; forearmRight?: THREE.Euler;
    legLeft: THREE.Euler; legRight: THREE.Euler;
    shinLeft?: THREE.Euler; shinRight?: THREE.Euler;
    footLeft?: THREE.Euler; footRight?: THREE.Euler;
    head: THREE.Euler;
  };
  reducedCelebrationMotion: boolean;
}

const DEATH_ANIMATION_DURATION = 1.35;
const FIRE_ACTION_DURATION = 0.14;
const MELEE_ACTION_DURATION = 0.42;
const HIT_ACTION_DURATION = 0.22;

interface ItemVisual {
  label: string;
  color: number;
  glyph: string;
}

const ITEM_VISUALS: Record<string, ItemVisual> = {
  knife: { label: 'Butterfly', color: 0xc6a6ef, glyph: '╱' },
  pistol: { label: 'Pistole', color: 0x65b7ee, glyph: 'P' },
  rifle: { label: 'Gewehr', color: 0xb68cff, glyph: 'G' },
  shotgun: { label: 'Schrotflinte', color: 0xff8c56, glyph: 'S' },
  sniper: { label: 'Scharfschützengewehr', color: 0x7ee0c2, glyph: '◎' },
  grenade: { label: 'Granate', color: 0x83c66b, glyph: '!' },
  smokeGrenade: { label: 'Rauchgranate', color: 0xb9c4cc, glyph: '◌' },
  flashGrenade: { label: 'Blendgranate', color: 0xffe9a8, glyph: '✳' },
  bandageItem: { label: 'Verband', color: 0xff6b6f, glyph: '+' },
  plateItem: { label: 'Panzerplatte', color: 0x70d7e8, glyph: 'A' },
  helmetItem: { label: 'Schutzhelm', color: 0x8ee3ed, glyph: 'H' },
  pistolAmmo: { label: 'Pistolen-Munition', color: 0x65b7ee, glyph: '•' },
  rifleAmmo: { label: 'Gewehr-Munition', color: 0xb68cff, glyph: '•' },
  shellAmmo: { label: 'Schrot-Munition', color: 0xff8c56, glyph: '•' },
  sniperAmmo: { label: 'Sniper-Munition', color: 0x7ee0c2, glyph: '•' },
  care: { label: 'Versorgungspaket', color: 0xffc247, glyph: '★' },
};

const material = (color: number, emissive = 0x000000): THREE.MeshLambertMaterial =>
  new THREE.MeshLambertMaterial({ color, emissive, emissiveIntensity: emissive ? 0.18 : 0 });

function addBox(
  group: THREE.Group, size: [number, number, number], pos: [number, number, number],
  color: number, rot: [number, number, number] = [0, 0, 0],
): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), material(color));
  mesh.position.set(...pos);
  mesh.rotation.set(...rot);
  mesh.castShadow = true;
  group.add(mesh);
  return mesh;
}

function addCylinder(
  group: THREE.Group, radius: number, length: number, pos: [number, number, number],
  color: number, rot: [number, number, number] = [0, 0, 0], sides = 8,
): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, length, sides), material(color));
  mesh.position.set(...pos);
  mesh.rotation.set(...rot);
  mesh.castShadow = true;
  group.add(mesh);
  return mesh;
}

/** Tapered cylinder (radiusTop ≠ radiusBottom): barrels, muzzles, tapered grips. */
function addTaper(
  group: THREE.Group, rTop: number, rBottom: number, length: number,
  pos: [number, number, number], color: number, rot: [number, number, number] = [0, 0, 0], sides = 8,
): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBottom, length, sides), material(color));
  mesh.position.set(...pos);
  mesh.rotation.set(...rot);
  mesh.castShadow = true;
  group.add(mesh);
  return mesh;
}

function addCone(
  group: THREE.Group, radius: number, height: number, pos: [number, number, number],
  color: number, rot: [number, number, number] = [0, 0, 0], sides = 6,
): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.ConeGeometry(radius, height, sides), material(color));
  mesh.position.set(...pos);
  mesh.rotation.set(...rot);
  mesh.castShadow = true;
  group.add(mesh);
  return mesh;
}

/** Readable low-poly silhouettes. All ranged weapons point toward -Z. */
function proceduralWeaponModel(weapon: WeaponType | 'none'): THREE.Group {
  const g = new THREE.Group();
  const dark = 0x26313a, steel = 0xc4ced5, wood = 0x7a5030, grip = 0x171d22;
  const bluedSteel = 0x3a444d, brass = 0xd9a441, leather = 0x5a3d28;
  switch (weapon) {
    case 'knife': return butterflyKnife();
    case 'pistol':
      addBox(g, [0.14, 0.14, 0.52], [0, 0.05, -0.15], bluedSteel);               // slide
      addBox(g, [0.145, 0.05, 0.5], [0, 0.115, -0.15], dark);                     // slide top
      for (let i = 0; i < 4; i++) addBox(g, [0.15, 0.09, 0.012], [0, 0.05, 0.02 + i * 0.03], 0x1c242b); // serrations
      addBox(g, [0.12, 0.1, 0.4], [0, -0.02, -0.13], 0x20272e);                   // frame
      addBox(g, [0.125, 0.28, 0.15], [0, -0.2, 0.02], grip, [-0.22, 0, 0]);       // grip
      addBox(g, [0.09, 0.24, 0.02], [0, -0.2, 0.1], 0x0f1418, [-0.22, 0, 0]);     // grip panel
      addBox(g, [0.05, 0.11, 0.13], [0, -0.11, -0.06], dark);                     // trigger guard front
      addCylinder(g, 0.045, 0.12, [0, 0.05, -0.44], 0x0d1216, [Math.PI / 2, 0, 0], 8); // muzzle
      addBox(g, [0.02, 0.03, 0.02], [0, 0.15, -0.36], steel);                     // front sight
      addBox(g, [0.06, 0.03, 0.02], [0, 0.15, 0.08], steel);                      // rear sight
      break;
    case 'rifle':
      addBox(g, [0.13, 0.16, 0.86], [0, 0, -0.24], bluedSteel);                   // receiver
      addBox(g, [0.11, 0.1, 0.5], [0, 0.02, -0.62], 0x30383f);                    // handguard
      addCylinder(g, 0.028, 0.62, [0, 0.04, -0.98], steel, [Math.PI / 2, 0, 0], 8); // barrel
      addCylinder(g, 0.04, 0.1, [0, 0.04, -1.26], 0x0d1216, [Math.PI / 2, 0, 0], 8); // flash hider
      addBox(g, [0.13, 0.2, 0.4], [0, -0.03, 0.4], wood, [0.09, 0, 0]);           // stock
      addBox(g, [0.11, 0.26, 0.15], [0, -0.2, -0.2], grip, [-0.2, 0, 0]);         // pistol grip
      addTaper(g, 0.05, 0.075, 0.26, [0, -0.24, -0.02], 0x2a323a, [0.28, 0, 0], 6); // curved magazine
      addBox(g, [0.05, 0.06, 0.34], [0, 0.15, -0.24], 0xb68cff);                  // optic
      addCylinder(g, 0.032, 0.05, [0, 0.15, -0.42], 0xd7c4ff, [Math.PI / 2, 0, 0], 10); // lens
      break;
    case 'shotgun':
      addCylinder(g, 0.05, 1.18, [0, 0.08, -0.36], bluedSteel, [Math.PI / 2, 0, 0], 10); // barrel
      addCylinder(g, 0.038, 1.0, [0, 0.005, -0.32], 0x20272e, [Math.PI / 2, 0, 0], 8);   // magazine tube
      addBox(g, [0.11, 0.13, 0.32], [0, 0.02, -0.02], dark);                             // receiver
      addCylinder(g, 0.06, 0.2, [0, 0.005, -0.5], 0x4a3520, [Math.PI / 2, 0, 0], 8);     // pump
      for (let i = 0; i < 3; i++) addCylinder(g, 0.062, 0.02, [0, 0.005, -0.58 + i * 0.07], 0x38281a, [Math.PI / 2, 0, 0], 8); // pump grooves
      addBox(g, [0.15, 0.18, 0.46], [0, -0.02, 0.36], wood, [0.1, 0, 0]);                // stock
      addBox(g, [0.13, 0.2, 0.14], [0, -0.14, 0.02], 0x4a3520, [-0.2, 0, 0]);            // grip wrist
      addCylinder(g, 0.02, 0.03, [0, 0.135, -0.92], 0xffcf6b, [Math.PI / 2, 0, 0], 6);   // bead sight
      break;
    case 'sniper':
      // long barrel + boxy receiver + prominent scope tube: readable at range
      addBox(g, [0.14, 0.17, 0.78], [0, 0, -0.14], dark);
      addCylinder(g, 0.03, 0.95, [0, 0.03, -1.02], steel, [Math.PI / 2, 0, 0], 8);
      addCylinder(g, 0.05, 0.12, [0, 0.03, -1.46], dark, [Math.PI / 2, 0, 0], 8); // muzzle brake
      addBox(g, [0.13, 0.2, 0.42], [0, -0.03, 0.42], wood, [0.07, 0, 0]);
      addBox(g, [0.1, 0.26, 0.15], [0, -0.2, -0.1], grip, [-0.18, 0, 0]);
      addCylinder(g, 0.055, 0.34, [0, 0.19, -0.18], 0x2b4f46, [Math.PI / 2, 0, 0], 10); // scope
      addCylinder(g, 0.065, 0.04, [0, 0.19, -0.36], 0x7ee0c2, [Math.PI / 2, 0, 0], 10); // lens
      addBox(g, [0.035, 0.09, 0.03], [0.08, 0.06, 0.06], steel, [0, 0, -0.9]); // bolt handle
      break;
    case 'smoke': {
      addCylinder(g, 0.11, 0.34, [0, 0.02, 0], 0x8d99a3, [0, 0, 0], 10);
      addCylinder(g, 0.06, 0.08, [0, 0.22, 0], dark, [0, 0, 0], 7);
      addBox(g, [0.05, 0.15, 0.04], [0.1, 0.24, 0], 0xd2d9de, [0, 0, -0.55]);
      break;
    }
    case 'flash': {
      addCylinder(g, 0.1, 0.3, [0, 0.02, 0], 0xcfc39a, [0, 0, 0], 10);
      addCylinder(g, 0.055, 0.08, [0, 0.2, 0], dark, [0, 0, 0], 7);
      addBox(g, [0.05, 0.15, 0.04], [0.09, 0.22, 0], 0xffe9a8, [0, 0, -0.55]);
      break;
    }
    case 'grenade': {
      const body = new THREE.Mesh(new THREE.DodecahedronGeometry(0.19, 0), material(0x527b48));
      body.castShadow = true; g.add(body);
      addCylinder(g, 0.07, 0.1, [0, 0.2, 0], dark, [0, 0, 0], 7);
      addBox(g, [0.05, 0.17, 0.04], [0.09, 0.25, 0], 0xd2b65e, [0, 0, -0.55]);
      break;
    }
    default: {
      const hand = new THREE.Mesh(new THREE.DodecahedronGeometry(0.12, 0), material(0xd8a878));
      hand.scale.set(0.9, 0.75, 1.1);
      hand.position.set(0, 0.03, -0.07);
      hand.castShadow = true;
      g.add(hand);
      addCylinder(g, 0.075, 0.25, [0, -0.13, 0.03], 0xc98e65, [0, 0, -0.14], 8);
    }
  }
  return g;
}

type LitPlayerMaterial = THREE.MeshLambertMaterial | THREE.MeshStandardMaterial;

function weaponModel(weapon: WeaponType | 'none'): THREE.Group {
  return firstPersonWeapon(weapon) ?? gameAssets.cloneWeapon(weapon) ?? proceduralWeaponModel(weapon);
}

function proceduralViewHand(color: number): THREE.Group {
  const g = new THREE.Group();
  const glove = 0x171d22;
  const armour = 0x30383f;
  const skin = 0xd8a878;
  addCylinder(g, 0.14, 0.48, [0, -0.07, 0.34], 0x20272e, [Math.PI / 2, 0, 0], 8);
  addBox(g, [0.25, 0.17, 0.17], [0, -0.05, 0.08], armour);
  addBox(g, [0.22, 0.13, 0.23], [0, -0.01, -0.06], glove);
  addBox(g, [0.18, 0.04, 0.14], [0, 0.07, -0.06], armour);
  addCylinder(g, 0.155, 0.075, [0, -0.075, 0.23], color, [Math.PI / 2, 0, 0], 10);
  for (const x of [-0.073, -0.025, 0.025, 0.073]) {
    addBox(g, [0.04, 0.06, 0.12], [x, 0, -0.18], glove);
    addBox(g, [0.036, 0.055, 0.07], [x, 0, -0.275], skin);
  }
  addBox(g, [0.065, 0.07, 0.12], [-0.135, -0.01, -0.11], glove, [0, 0.35, -0.42]);
  addBox(g, [0.055, 0.06, 0.07], [-0.17, -0.01, -0.19], skin, [0, 0.35, -0.42]);
  return g;
}

function viewHandModel(color: number): THREE.Group {
  return gameAssets.cloneViewHand(color)?.group ?? proceduralViewHand(color);
}

function crateModel(color: number, care = false): THREE.Group {
  const g = new THREE.Group();
  const w = care ? 1.35 : 1.05, h = care ? 0.9 : 0.68, d = care ? 1.08 : 0.86;
  const trim = care ? 0x39434a : 0x72502f, corner = 0x2d3940;
  addBox(g, [w, h, d], [0, h / 2, 0], color);
  addBox(g, [w + 0.06, 0.12, d + 0.06], [0, h + 0.03, 0], trim);           // lid
  // corner brackets on all four verticals
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    addBox(g, [0.1, h + 0.04, 0.1], [sx * w * 0.44, h / 2, sz * d * 0.44], corner);
  }
  // banded straps around the body
  addBox(g, [w + 0.03, 0.07, d + 0.03], [0, h * 0.32, 0], trim);
  addBox(g, [w + 0.03, 0.07, d + 0.03], [0, h * 0.72, 0], trim);
  addBox(g, [0.22, 0.2, 0.08], [0, h * 0.62, d / 2 + 0.05], care ? 0xffc247 : 0xd8aa61); // latch
  if (care) {
    // hazard chevrons + a small parachute knot so the airdrop reads instantly
    for (let i = -1; i <= 1; i++) addBox(g, [0.16, 0.16, 0.02], [i * 0.34, h + 0.14, d / 2 - 0.3], i % 2 === 0 ? 0xffc247 : 0x1c2228, [0, 0, Math.PI / 4]);
    addBox(g, [0.14, 0.14, 0.14], [0, h + 0.22, 0], 0xcc4433);
  } else {
    addCone(g, 0.12, 0.14, [0, h + 0.16, 0], 0x1c2228, [0, Math.PI / 4, 0], 4); // small lock/knob
  }
  return g;
}

function ammoModel(color: number, shells = false): THREE.Group {
  const g = new THREE.Group();
  addBox(g, [0.46, 0.26, 0.34], [0, 0.13, 0], 0x2a343b);        // ammo can body
  addBox(g, [0.48, 0.06, 0.36], [0, 0.27, 0], 0x353f47);        // lid
  addBox(g, [0.5, 0.05, 0.05], [0, 0.32, 0], 0x1c242b);         // latch/handle bar
  addBox(g, [0.42, 0.1, 0.02], [0, 0.14, 0.18], color);         // colour-coded label
  if (shells) {
    for (let i = -1; i <= 1; i++) {
      addCylinder(g, 0.038, 0.3, [i * 0.11, 0.44, 0], 0xc54739, [Math.PI / 2, 0, 0], 8);
      addCylinder(g, 0.04, 0.06, [i * 0.11, 0.44, 0.13], 0xe8b44a, [Math.PI / 2, 0, 0], 8); // brass base
    }
  } else {
    // a few loose rounds standing in the tray
    for (let i = -1; i <= 1; i++) {
      addCylinder(g, 0.028, 0.14, [i * 0.1, 0.35, -0.06], 0xe8b44a, [0, 0, 0], 8);
      addCone(g, 0.028, 0.06, [i * 0.1, 0.45, -0.06], color, [0, 0, 0], 8);
    }
  }
  return g;
}

function helmetModel(): THREE.Group {
  const g = new THREE.Group();
  g.name = 'player_helmet';
  const cap = new THREE.Mesh(
    new THREE.SphereGeometry(0.29, 10, 7, 0, Math.PI * 2, 0, Math.PI * 0.64),
    material(0x26313a),
  );
  cap.scale.set(1.08, 0.75, 1);
  cap.position.y = 0.27;
  cap.castShadow = true;
  g.add(cap);
  addBox(g, [0.44, 0.065, 0.2], [0, 0.28, -0.12], 0x52717c);
  addBox(g, [0.12, 0.2, 0.18], [-0.22, 0.13, 0], 0x394a54);
  addBox(g, [0.12, 0.2, 0.18], [0.22, 0.13, 0], 0x394a54);
  addBox(g, [0.35, 0.06, 0.055], [0, 0.2, -0.25], 0x70d7e8);
  return g;
}

function pickupModel(p: PickupInfo): THREE.Group {
  if (p.item === 'crate') {
    const compact = gameAssets.cloneProp(
      p.tier === 'top' ? 'crate_top' : p.tier === 'good' ? 'crate_good' : 'crate_common',
    );
    if (compact) return compact;
    const color = p.tier === 'top' ? 0xc98a2e : p.tier === 'good' ? 0x397f9f : 0x6d604d;
    return crateModel(color);
  }
  if (p.item === 'care') return gameAssets.cloneProp('care') ?? crateModel(0xb94739, true);
  if (p.item in WEAPON_MODEL_KEYS) return weaponModel(p.item as WeaponType);
  const compactProp = p.item === 'bandageItem' ? 'bandage'
    : p.item === 'plateItem' ? 'plate'
      : p.item === 'helmetItem' ? 'helmet'
        : p.item === 'pistolAmmo' ? 'pistol_ammo'
          : p.item === 'rifleAmmo' ? 'rifle_ammo'
            : p.item === 'shellAmmo' ? 'shell_ammo'
              : p.item === 'sniperAmmo' ? 'sniper_ammo' : null;
  if (compactProp) {
    const compact = gameAssets.cloneProp(compactProp);
    if (compact) return compact;
  }
  const g = new THREE.Group();
  if (p.item === 'bandageItem') {
    addCylinder(g, 0.22, 0.2, [0, 0.13, 0], 0xf1eee7, [Math.PI / 2, 0, 0], 12); // rolled gauze
    addCylinder(g, 0.1, 0.21, [0, 0.13, 0], 0xe6ddce, [Math.PI / 2, 0, 0], 12);  // inner core
    addBox(g, [0.16, 0.05, 0.06], [0, 0.13, 0.02], 0xd84c52);                    // red cross
    addBox(g, [0.05, 0.16, 0.06], [0, 0.13, 0.02], 0xd84c52);
  } else if (p.item === 'plateItem') {
    // curved-ish armour plate: a slab flanked by two angled shoulder wings
    addBox(g, [0.34, 0.54, 0.1], [0, 0.32, 0], 0x5c9ead);
    addBox(g, [0.12, 0.5, 0.08], [-0.22, 0.32, 0.03], 0x4a7f8b, [0, 0.4, 0]);
    addBox(g, [0.12, 0.5, 0.08], [0.22, 0.32, 0.03], 0x4a7f8b, [0, -0.4, 0]);
    addBox(g, [0.5, 0.12, 0.14], [0, 0.55, 0], 0x9ce7ee);                        // top edge
    addBox(g, [0.24, 0.24, 0.02], [0, 0.34, 0.08], 0x304e5b);                    // center panel
  } else if (p.item === 'helmetItem') {
    return helmetModel();
  } else if (p.item === 'smokeGrenade') {
    return weaponModel('smoke');
  } else if (p.item === 'flashGrenade') {
    return weaponModel('flash');
  } else {
    return ammoModel(
      p.item === 'pistolAmmo' ? 0x65b7ee
        : p.item === 'rifleAmmo' ? 0xb68cff
          : p.item === 'sniperAmmo' ? 0x7ee0c2 : 0xff8c56,
      p.item === 'shellAmmo',
    );
  }
  return g;
}

const WEAPON_MODEL_KEYS: Record<WeaponType, true> = {
  knife: true, pistol: true,
  rifle: true, shotgun: true, sniper: true, grenade: true, smoke: true, flash: true,
};

function pickupVisual(p: PickupInfo): ItemVisual {
  if (p.item === 'crate') {
    return p.tier === 'top'
      ? { label: 'Top-Loot-Kiste', color: 0xffbd55, glyph: '★' }
      : p.tier === 'good'
        ? { label: 'Gute Kiste', color: 0x62c4e8, glyph: '◆' }
        : { label: 'Loot-Kiste', color: 0xc3ad88, glyph: '□' };
  }
  const base = ITEM_VISUALS[p.item] ?? { label: String(p.item), color: 0xffffff, glyph: '•' };
  if (p.weaponMag !== undefined && p.item in WEAPON_MODEL_KEYS) {
    const max = WEAPONS[p.item as WeaponType].magSize;
    if (max) return { ...base, label: `${base.label} · ${p.weaponMag}/${max}` };
  }
  return base;
}

function pickupLabel(p: PickupInfo): THREE.Sprite {
  const info = pickupVisual(p);
  const cv = document.createElement('canvas');
  cv.width = 512; cv.height = 112;
  const g = cv.getContext('2d')!;
  g.fillStyle = 'rgba(8, 15, 20, 0.92)';
  g.beginPath(); g.roundRect(8, 8, 496, 96, 18); g.fill();
  g.strokeStyle = `#${info.color.toString(16).padStart(6, '0')}`;
  g.lineWidth = 5; g.stroke();
  g.fillStyle = g.strokeStyle; g.font = '800 42px system-ui, sans-serif'; g.textAlign = 'center';
  g.fillText(info.glyph, 58, 72);
  g.fillStyle = '#f4f7f8'; g.font = '700 34px system-ui, sans-serif'; g.textAlign = 'left';
  g.fillText(info.label, 102, 70);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
  sprite.scale.set(1.35, 0.3, 1);
  return sprite;
}

function spectatorNameLabel(playerName: string): THREE.Sprite {
  let map: THREE.CanvasTexture | undefined;
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 128;
    const context = canvas.getContext('2d')!;
    context.fillStyle = 'rgba(5, 13, 18, 0.9)';
    context.beginPath();
    context.roundRect(8, 12, 496, 104, 24);
    context.fill();
    context.strokeStyle = 'rgba(255, 191, 80, 0.9)';
    context.lineWidth = 5;
    context.stroke();
    context.fillStyle = '#f3f7f8';
    context.font = '700 46px system-ui, sans-serif';
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillText(playerName, 256, 65, 450);
    map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
  }
  const materialOptions: THREE.SpriteMaterialParameters = {
    color: map ? 0xffffff : 0xffbf50,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    sizeAttenuation: false,
  };
  if (map) materialOptions.map = map;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial(materialOptions));
  sprite.scale.set(0.18, 0.045, 1);
  sprite.renderOrder = 60;
  sprite.visible = false;
  sprite.userData.playerName = playerName;
  return sprite;
}

function handGripOffset(hand: THREE.Object3D): THREE.Vector3 {
  return (hand.userData.gripCenter as THREE.Vector3).clone().multiply(hand.scale).applyQuaternion(hand.quaternion);
}

function viewmodelFor(weapon: WeaponType | 'none', skinColor: number): THREE.Group {
  const g = new THREE.Group();
  const heldModel = weapon === 'none' ? null : weaponModel(weapon);
  if (heldModel) g.add(heldModel);
  const throwable = weapon === 'grenade' || weapon === 'smoke' || weapon === 'flash';

  // Authored anatomical poses use +X toward the thumb, +Y along the fingers,
  // +Z into the palm. Attach their grip centres to the weapon, not the camera.
  const primary = weapon === 'none' ? null
    : gameAssets.cloneViewHand(skinColor, weapon === 'knife' ? 'knife' : throwable ? 'support' : 'trigger')?.group;
  if (primary?.userData.anatomicalHand) {
    primary.name = 'trigger-hand';
    primary.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(
      new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, -1), new THREE.Vector3(-1, 0, 0),
    ));
    if (weapon !== 'knife' && !throwable) {
      primary.quaternion.premultiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.04, 0.19, -0.04, 'YXZ')));
    }
    const primarySocket = heldModel?.getObjectByName(weapon === 'knife' ? 'knife-safe-grip' : 'weapon-primary-grip');
    const target = primarySocket?.getWorldPosition(new THREE.Vector3())
      ?? new THREE.Vector3(0, throwable ? 0 : -0.21, weapon === 'knife' ? 0 : 0.04);
    primary.position.copy(target).sub(handGripOffset(primary));
    primary.userData.restPosition = primary.position.clone();
    g.add(primary);
    if (weapon === 'knife') rigViewWrist(primary);
    if (weapon === 'pistol' || weapon === 'rifle' || weapon === 'shotgun' || weapon === 'sniper') {
      const support = gameAssets.cloneViewHand(skinColor, 'support')!.group;
      support.name = 'support-hand';
      support.scale.x = -1;
      if (weapon === 'pistol') {
        support.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(
          new THREE.Vector3(0, -1, 0), new THREE.Vector3(0, 0, -1), new THREE.Vector3(1, 0, 0),
        ));
        // Mirroring preserves the index finger above the pinky; the left palm
        // faces inward and cups the firing hand from the opposite side.
      } else {
        support.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(
          new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0),
        ));
        // Approach from below and behind. A purely lateral approach exposed
        // the cut end of the upper arm at the left edge during sprint.
        support.quaternion.premultiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0.06, 0.19, 0.60, 'YXZ')));
      }
      const supportTarget = heldModel?.getObjectByName('weapon-support-grip')?.getWorldPosition(new THREE.Vector3())
        ?? new THREE.Vector3(weapon === 'pistol' ? -0.065 : 0, weapon === 'pistol' ? -0.235 : -0.025,
          weapon === 'pistol' ? 0.08 : weapon === 'sniper' ? -0.70 : -0.55);
      support.position.copy(supportTarget).sub(handGripOffset(support));
      support.userData.restTarget = supportTarget;
      support.userData.activeTarget = supportTarget.clone();
      support.userData.restPosition = support.position.clone();
      support.userData.restQuaternion = support.quaternion.clone();
      // Turn the palm toward the magazine while the forearm continues down
      // out of frame. The finger pose closes as this orientation settles.
      support.userData.magazineQuaternion = new THREE.Quaternion().setFromRotationMatrix(
        new THREE.Matrix4().makeBasis(
          new THREE.Vector3(0, 0, -1), new THREE.Vector3(0, 1, 0), new THREE.Vector3(1, 0, 0),
        ),
      );
      g.add(support);
    }
  } else {
    if (primary) disposeObject(primary);

    const addHand = (
      x: number, y: number, z: number, mirrored = false, yaw = 0,
    ): THREE.Group => {
      const hand = viewHandModel(skinColor);
      hand.name = mirrored ? 'support-hand' : 'trigger-hand';
      hand.position.set(x, y, z);
      hand.rotation.y = yaw;
      if (mirrored) hand.scale.x = -1;
      g.add(hand);
      return hand;
    };

    if (weapon === 'knife') {
      const right = addHand(-0.04, -0.18, 0.025, false, 0.08);
      // Keep the sleeve trailing below the camera while the blade points upward.
      right.rotation.x = 1.0;
      right.rotation.z = -0.25;
    } else if (weapon !== 'none') {
      addHand(0.02, -0.08, 0.035);
      if (weapon === 'pistol' || weapon === 'rifle' || weapon === 'shotgun' || weapon === 'sniper') {
        const supportZ = weapon === 'pistol' ? 0.01 : weapon === 'sniper' ? -0.70 : -0.55;
        const support = addHand(-0.13, -0.035, supportZ, true, -0.12);
        support.rotation.z = -0.18;
        support.userData.restPosition = support.position.clone();
      }
    }
  }

  const scale = weapon === 'knife' ? 0.72 : throwable ? 0.54 : 0.48;
  g.scale.setScalar(scale);
  const baseRotation = weapon === 'knife' ? { x: 0.65, y: 0, z: 0.92 }
    : { x: 0, y: throwable ? -0.08 : weapon === 'pistol' ? 0.13 : 0.10, z: 0 };
  g.rotation.set(baseRotation.x, baseRotation.y, baseRotation.z);
  g.userData.viewmodelBaseRotation = baseRotation;
  return g;
}

function disposeObject(root: THREE.Object3D): void {
  const skeletons = new Set<THREE.Skeleton>();
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();
  root.traverse((obj) => {
    if ((obj as THREE.SkinnedMesh).isSkinnedMesh) skeletons.add((obj as THREE.SkinnedMesh).skeleton);
    const renderable = obj as THREE.Mesh & THREE.Sprite;
    if (!renderable.isSprite && renderable.geometry && !isSharedAssetResource(renderable.geometry)) {
      geometries.add(renderable.geometry);
    }
    const mats = Array.isArray(renderable.material)
      ? renderable.material : renderable.material ? [renderable.material] : [];
    for (const mat of mats) {
      const withMap = mat as THREE.Material & { map?: THREE.Texture };
      if (withMap.map && !isSharedAssetResource(withMap.map)) textures.add(withMap.map);
      if (!isSharedAssetResource(mat)) materials.add(mat);
    }
  });
  textures.forEach((texture) => texture.dispose());
  materials.forEach((mat) => mat.dispose());
  geometries.forEach((geometry) => geometry.dispose());
  skeletons.forEach((skeleton) => skeleton.dispose());
}

function setObjectOpacity(root: THREE.Object3D, opacity: number): void {
  root.traverse((obj) => {
    const renderable = obj as THREE.Mesh & THREE.Sprite;
    const mats = Array.isArray(renderable.material)
      ? renderable.material : renderable.material ? [renderable.material] : [];
    for (const mat of mats) {
      mat.transparent = true;
      mat.depthWrite = false;
      mat.opacity = opacity;
    }
  });
}

export class Entities {
  private players = new Map<string, PlayerRig>();
  private pickups = new Map<string, THREE.Object3D>();
  private projectiles = new Map<number, THREE.Object3D>();
  private fx: {
    obj: THREE.Object3D;
    life: number;
    maxLife: number;
    velocity?: THREE.Vector3;
    expand?: number;
    spin?: number;
    volumePop?: boolean;
    fadeChildren?: boolean;
    lightIntensity?: number;
  }[] = [];
  private careBeacon: THREE.Mesh | null = null;
  private rng: Rng;

  // first-person viewmodel
  readonly viewRoot = new THREE.Group();
  private readonly viewScene = new THREE.Scene();
  private readonly viewCamera = new THREE.PerspectiveCamera(75, 1, 0.035, 5);
  private viewWeapon: THREE.Group | null = null;
  private viewMechanism?: ReturnType<typeof bindGunMechanism>;
  private viewWeaponType: WeaponType | 'none' | null = null;
  private viewSkinColor = PLAYER_COLORS[1];
  private knifeT = -1;
  private knifeCurrentPose: KnifePose = knifePose(-1);
  private knifeRestartFrom: KnifePose | null = null;
  private knifeAttackFrom: KnifePose | null = null;
  private knifeInspect = false;
  private swingT = 1; // 0..1 melee swing animation
  private kickT = 1;  // fire recoil
  private aiming = false;
  private aimBlend = 0;
  private sprintBlend = 0;
  private viewSpeed = 0;
  private viewMotionSpeed = 0;
  private viewGroundBlend = 1;
  private viewSprinting = false;
  private viewGrounded = true;
  private viewVerticalSpeed = 0;
  private viewLift = 0;
  private readonly viewLanding = new LandingMotion();
  private stridePhase = 0;
  private reloadT = -1;
  private reloadDuration = 1;
  private reloadReturn?: { progress: number; elapsed: number; contact?: THREE.Vector3 };
  private weaponSwitchT = -1;
  private weaponSwitchCount = 0;
  private lastWeaponSwitchSameWeapon = false;
  private spectatorLabelsVisible = false;
  private victoryPlayerId: string | null = null;
  private victoryProxyId: string | null = null;
  private victoryLights: THREE.PointLight[] = [];
  private victoryBurstPlayed = false;
  private readonly cameraPosition = new THREE.Vector3();

  constructor(
    private scene: THREE.Scene,
    private camera: THREE.Camera,
    seed = 1,
    private reducedMotion = false,
    private footGroundSampler?: FootGroundSampler,
  ) {
    this.rng = mulberry32(deriveSeed(seed, 'client-entity-fx'));
    const key = new THREE.DirectionalLight(0xffefd8, 2.15);
    key.position.set(-1.2, 1.5, 0.8);
    this.viewScene.add(this.viewRoot, key, new THREE.HemisphereLight(0xdce8ff, 0x918675, 1.65));
  }

  /** Draw just the hands and weapon after the world. The separate depth
   * buffer clear prevents walls and the ground from cutting through them.
   * Keep world render counters and avoid a second world/shadow traversal. */
  renderView(renderer: THREE.WebGLRenderer): void {
    if (!this.viewRoot.visible || !this.viewWeapon || this.viewWeaponType === 'none') return;
    const autoClear = renderer.autoClear, autoReset = renderer.info.autoReset;
    try {
      renderer.autoClear = renderer.info.autoReset = false;
      renderer.clearDepth();
      renderer.render(this.viewScene, this.viewCamera);
    } finally {
      renderer.autoClear = autoClear;
      renderer.info.autoReset = autoReset;
    }
  }

  // ---------- remote players ----------
  ensurePlayer(id: string, colorIndex: number, playerName = ''): void {
    if (this.players.has(id)) return;
    const color = PLAYER_COLORS[colorIndex % PLAYER_COLORS.length];
    const nameLabel = spectatorNameLabel(playerName);
    nameLabel.name = `spectator_name_${id}`;
    this.scene.add(nameLabel);
    const compact = gameAssets.cloneCharacter(color);
    if (compact) {
      // Compose world yaw before the local prone pitch. XYZ leaves a prone
      // body pointing toward world -Z regardless of the player's yaw.
      compact.group.rotation.order = 'YXZ';
      const bodyMaterial = compact.body.material as LitPlayerMaterial;
      const headMaterial = compact.head.material as LitPlayerMaterial;
      this.scene.add(compact.group);
      this.players.set(id, {
        group: compact.group,
        nameLabel,
        playerName,
        body: compact.body,
        head: compact.head,
        hair: compact.hair,
        headPivot: compact.headPivot,
        skinned: true,
        hands: new SoldierHands(compact.group),
        poseTransition: new CharacterPoseTransition(compact.group),
        crouchMotion: new SoldierCrouchMotion(compact.group),
        gait: new SoldierMotion(compact.group, this.footGroundSampler),
        gunHold: new SoldierGunHold(compact.group, this.footGroundSampler),
        motionVelocity: new THREE.Vector3(),
        helmet: compact.helmet,
        weapon: compact.weaponSocket,
        armLeft: compact.armLeft,
        armRight: compact.armRight,
        forearmLeft: compact.forearmLeft,
        forearmRight: compact.forearmRight,
        handLeft: compact.handLeft,
        handRight: compact.handRight,
        legLeft: compact.legLeft,
        legRight: compact.legRight,
        shinLeft: compact.shinLeft,
        shinRight: compact.shinRight,
        footLeft: compact.footLeft,
        footRight: compact.footRight,
        toeLeft: compact.toeLeft,
        toeRight: compact.toeRight,
        armLeftBase: compact.armLeft.rotation.clone(),
        armRightBase: compact.armRight.rotation.clone(),
        forearmLeftBase: compact.forearmLeft.rotation.clone(),
        forearmRightBase: compact.forearmRight.rotation.clone(),
        legLeftBase: compact.legLeft.rotation.clone(),
        legRightBase: compact.legRight.rotation.clone(),
        shinLeftBase: compact.shinLeft.rotation.clone(),
        shinRightBase: compact.shinRight.rotation.clone(),
        footLeftBase: compact.footLeft.rotation.clone(),
        footRightBase: compact.footRight.rotation.clone(),
        headBase: compact.headPivot.rotation.clone(),
        weaponBasePosition: compact.weaponSocket.position.clone(),
        lookPitch: 0,
        currentWeapon: null,
        animation: new CharacterAnimationStateMachine(),
        locomotion: 'idle',
        action: 'none',
        speed: 0,
        grounded: true,
        sprinting: false,
        sneaking: false,
        prone: false,
        reloading: false,
        aiming: false,
        fireT: 0, meleeT: 0, hitT: 0,
        blindedTarget: 0, blindedBlend: 0,
        flashT: 0,
        bodyBaseEmissive: bodyMaterial.emissive.clone(),
        headBaseEmissive: headMaterial.emissive.clone(),
        headBaseEmissiveIntensity: headMaterial.emissiveIntensity,
        alive: true, forcedDeath: false, deathT: -1, deathSide: 1, baseY: 0,
        celebrating: false, celebrationT: 0, celebrationWeight: 0,
        celebrationYaw: 0, reducedCelebrationMotion: false,
      });
      return;
    }
    const group = new THREE.Group();
    group.rotation.order = 'YXZ';
    const mat = new THREE.MeshLambertMaterial({ color });
    const darkMat = new THREE.MeshLambertMaterial({ color: new THREE.Color(color).multiplyScalar(0.62) });
    const gearMat = new THREE.MeshLambertMaterial({ color: 0x2b333b });   // straps/vest/boots
    const skinMat = new THREE.MeshLambertMaterial({ color: 0xd8a878 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.78, 0.38), mat);
    body.name = 'player_body';
    body.position.y = 1.08;
    // chest rig / plate carrier over the torso (reads as a survivor silhouette)
    const vest = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.42), gearMat);
    vest.position.set(0, 1.12, 0);
    const beltStrap = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.12, 0.42), gearMat);
    beltStrap.position.set(0, 0.78, 0);
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.19, 0.14, 8), gearMat);
    collar.position.set(0, 1.44, 0);
    const shoulderL = new THREE.Mesh(new THREE.SphereGeometry(0.13, 8, 6), darkMat);
    shoulderL.position.set(-0.36, 1.4, 0); shoulderL.scale.set(1, 0.8, 1);
    const shoulderR = shoulderL.clone(); shoulderR.position.x = 0.36;
    const hips = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.2, 0.32), darkMat);
    hips.position.y = 0.64;
    const leftLeg = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.12, 0.64, 8), darkMat);
    leftLeg.position.set(-0.17, 0.31, 0);
    const rightLeg = leftLeg.clone(); rightLeg.position.x = 0.17;
    const bootL = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.14, 0.3), gearMat);
    bootL.position.set(-0.17, 0.05, 0.04);
    const bootR = bootL.clone(); bootR.position.x = 0.17;
    const leftArm = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.095, 0.62, 8), mat);
    leftArm.name = 'player_arm_l_pivot';
    leftArm.position.set(-0.39, 1.08, 0); leftArm.rotation.z = -0.12;
    const rightArm = leftArm.clone(); rightArm.name = 'player_arm_r_pivot';
    rightArm.position.x = 0.39; rightArm.rotation.z = 0.12;
    const handL = new THREE.Mesh(new THREE.SphereGeometry(0.075, 7, 6), gearMat);
    handL.position.set(-0.42, 0.79, 0);
    const handR = handL.clone(); handR.position.x = 0.42;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.24, 12, 10), skinMat);
    head.name = 'player_head';
    head.position.y = 1.67;
    const helmet = helmetModel();
    helmet.position.y = 1.54;
    helmet.visible = false;
    const backpack = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.56, 0.22), gearMat);
    backpack.position.set(0, 1.12, 0.3);
    const bedroll = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.44, 8), mat);
    bedroll.rotation.z = Math.PI / 2; bedroll.position.set(0, 1.4, 0.34);
    const weapon = new THREE.Group();
    weapon.name = 'player_weapon_socket';
    weapon.position.set(0.34, 1.22, -0.18);
    weapon.scale.setScalar(0.48);
    const extras = [
      vest, beltStrap, collar, shoulderL, shoulderR, hips, leftLeg, rightLeg,
      bootL, bootR, leftArm, rightArm, handL, handR, backpack, bedroll,
    ];
    for (const mesh of [body, head, ...extras]) {
      mesh.castShadow = true;
      mesh.receiveShadow = true;
    }
    group.add(body, head, helmet, weapon, ...extras);
    this.scene.add(group);
    this.players.set(id, {
      group, nameLabel, playerName, body, head, headPivot: head, skinned: false, helmet, weapon, currentWeapon: null,
      armLeft: leftArm, armRight: rightArm, legLeft: leftLeg, legRight: rightLeg,
      armLeftBase: leftArm.rotation.clone(), armRightBase: rightArm.rotation.clone(),
      legLeftBase: leftLeg.rotation.clone(), legRightBase: rightLeg.rotation.clone(),
      headBase: head.rotation.clone(),
      weaponBasePosition: weapon.position.clone(), lookPitch: 0,
      animation: new CharacterAnimationStateMachine(), locomotion: 'idle', action: 'none',
      speed: 0, grounded: true, sprinting: false, sneaking: false, prone: false,
      reloading: false, aiming: false, fireT: 0, meleeT: 0, hitT: 0,
      blindedTarget: 0, blindedBlend: 0,
      flashT: 0,
      bodyBaseEmissive: (body.material as THREE.MeshLambertMaterial).emissive.clone(),
      headBaseEmissive: (head.material as THREE.MeshLambertMaterial).emissive.clone(),
      headBaseEmissiveIntensity: (head.material as THREE.MeshLambertMaterial).emissiveIntensity,
      alive: true, forcedDeath: false, deathT: -1, deathSide: 1, baseY: 0,
      celebrating: false, celebrationT: 0, celebrationWeight: 0,
      celebrationYaw: 0, reducedCelebrationMotion: false,
    });
  }

  private resetCelebrationPose(rig: PlayerRig): void {
    rig.poseTransition?.reset();
    rig.celebrating = false;
    rig.celebrationStart = undefined;
    rig.celebrationT = 0;
    rig.celebrationWeight = 0;
    rig.gunPoseBlend = rig.aimPoseBlend = rig.reloadPoseBlend = rig.footGroundOffset = 0;
    rig.group.position.y = rig.baseY;
    rig.group.rotation.x = 0;
    rig.group.rotation.y = rig.celebrationYaw;
    rig.group.rotation.z = 0;
    rig.group.scale.set(1, 1, 1);
    rig.armLeft.rotation.copy(rig.armLeftBase);
    rig.armRight.rotation.copy(rig.armRightBase);
    if (rig.forearmLeft && rig.forearmLeftBase) rig.forearmLeft.rotation.copy(rig.forearmLeftBase);
    if (rig.forearmRight && rig.forearmRightBase) rig.forearmRight.rotation.copy(rig.forearmRightBase);
    rig.legLeft.rotation.copy(rig.legLeftBase);
    rig.legRight.rotation.copy(rig.legRightBase);
    if (rig.shinLeft && rig.shinLeftBase) rig.shinLeft.rotation.copy(rig.shinLeftBase);
    if (rig.shinRight && rig.shinRightBase) rig.shinRight.rotation.copy(rig.shinRightBase);
    if (rig.footLeft && rig.footLeftBase) rig.footLeft.rotation.copy(rig.footLeftBase);
    if (rig.footRight && rig.footRightBase) rig.footRight.rotation.copy(rig.footRightBase);
    if (rig.legLeftY !== undefined) rig.legLeft.position.y = rig.legLeftY;
    if (rig.legRightY !== undefined) rig.legRight.position.y = rig.legRightY;
    rig.headPivot.rotation.copy(rig.headBase);
    if (!rig.skinned) rig.helmet.rotation.copy(rig.headBase);
  }

  /** Creates a visible third-person winner when the local first-person player wins. */
  startVictoryCelebration(
    winnerId: string,
    localWinner: boolean,
    x: number,
    y: number,
    z: number,
    yaw: number,
    colorIndex: number,
    weapon: WeaponType,
    reducedMotion: boolean,
  ): string {
    this.endVictoryCelebration();
    const presentationId = localWinner ? `__victory_${winnerId}` : winnerId;
    this.ensurePlayer(presentationId, colorIndex);
    this.updatePlayer(presentationId, x, y, z, yaw, 0, true, weapon, false, false, false);
    const rig = this.players.get(presentationId)!;
    rig.forcedDeath = false;
    rig.deathT = -1;
    rig.alive = true;
    rig.group.visible = true;
    rig.baseY = y;
    rig.celebrationYaw = yaw;
    rig.celebrationStart = {
      rootPitch: rig.group.rotation.x,
      rootRoll: rig.group.rotation.z,
      armLeft: rig.armLeft.rotation.clone(), armRight: rig.armRight.rotation.clone(),
      forearmLeft: rig.forearmLeft?.rotation.clone(), forearmRight: rig.forearmRight?.rotation.clone(),
      legLeft: rig.legLeft.rotation.clone(), legRight: rig.legRight.rotation.clone(),
      shinLeft: rig.shinLeft?.rotation.clone(), shinRight: rig.shinRight?.rotation.clone(),
      footLeft: rig.footLeft?.rotation.clone(), footRight: rig.footRight?.rotation.clone(),
      head: rig.headPivot.rotation.clone(),
    };
    rig.celebrating = true;
    rig.celebrationT = 0;
    rig.celebrationWeight = 0;
    rig.reducedCelebrationMotion = reducedMotion;
    rig.weapon.visible = false;
    this.victoryPlayerId = presentationId;
    this.victoryProxyId = localWinner ? presentationId : null;
    this.victoryBurstPlayed = false;

    const facingX = -Math.sin(yaw);
    const facingZ = -Math.cos(yaw);
    const key = new THREE.PointLight(0xffd08a, 18, 10, 2);
    key.position.set(x + facingX * 2.2, y + 2.7, z + facingZ * 2.2);
    const rim = new THREE.PointLight(0x72b8ff, 7, 8, 2);
    rim.position.set(x - facingX * 1.5, y + 2.15, z - facingZ * 1.5);
    this.scene.add(key, rim);
    this.victoryLights.push(key, rim);
    return presentationId;
  }

  setVictoryDanceWeight(weight: number): void {
    const rig = this.victoryPlayerId ? this.players.get(this.victoryPlayerId) : null;
    if (!rig) return;
    const nextWeight = THREE.MathUtils.clamp(weight, 0, 1);
    if (!this.victoryBurstPlayed && nextWeight > 0.08) {
      this.victoryBurstPlayed = true;
      if (!rig.reducedCelebrationMotion) this.spawnVictoryBurst(rig);
    }
    rig.celebrationWeight = nextWeight;
  }

  private spawnVictoryBurst(rig: PlayerRig): void {
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.72, 0.82, 32),
      new THREE.MeshBasicMaterial({
        color: 0xffc85b, transparent: true, opacity: 0.82,
        side: THREE.DoubleSide, depthWrite: false,
      }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(rig.group.position.x, rig.baseY + 0.035, rig.group.position.z);
    this.scene.add(ring);
    this.fx.push({ obj: ring, life: 2.1, maxLife: 2.1, expand: 0.72 });

    for (let i = 0; i < 14; i++) {
      const confetti = new THREE.Mesh(
        new THREE.BoxGeometry(0.045, 0.2, 0.035),
        new THREE.MeshBasicMaterial({
          color: i % 3 === 0 ? 0xffffff : i % 2 === 0 ? 0xff9f43 : 0xffd866,
          transparent: true,
          opacity: 0.92,
        }),
      );
      const angle = (i / 14) * Math.PI * 2;
      const speed = 1.45 + (i % 4) * 0.18;
      confetti.position.set(
        rig.group.position.x + Math.cos(angle) * 0.34,
        rig.baseY + 1.05,
        rig.group.position.z + Math.sin(angle) * 0.34,
      );
      confetti.rotation.z = angle;
      this.scene.add(confetti);
      this.fx.push({
        obj: confetti, life: 1.85, maxLife: 1.85,
        velocity: new THREE.Vector3(Math.cos(angle) * speed, 4.1 + (i % 3) * 0.25, Math.sin(angle) * speed),
        spin: 6 + (i % 4),
      });
    }
  }

  endVictoryCelebration(): void {
    const playerId = this.victoryPlayerId;
    const proxyId = this.victoryProxyId;
    this.victoryPlayerId = null;
    this.victoryProxyId = null;
    for (const light of this.victoryLights) this.scene.remove(light);
    this.victoryLights.length = 0;
    this.victoryBurstPlayed = false;
    if (!playerId) return;
    const rig = this.players.get(playerId);
    if (rig) this.resetCelebrationPose(rig);
    if (proxyId) this.removePlayer(proxyId);
  }

  private beginDeath(rig: PlayerRig): void {
    if (rig.deathT >= 0) return;
    rig.alive = false;
    rig.nameLabel.visible = false;
    rig.deathT = 0;
    rig.deathSide = Math.sin(rig.group.position.x * 1.73 + rig.group.position.z * 2.11) >= 0 ? 1 : -1;
    rig.group.visible = true;
  }

  private resetAnimationState(rig: PlayerRig): void {
    rig.animation.reset();
    rig.poseTransition?.reset();
    rig.gait?.reset();
    rig.crouchMotion?.reset();
    rig.gunHold?.reset();
    rig.locomotion = 'idle';
    rig.action = 'none';
    rig.fireT = rig.meleeT = rig.hitT = rig.flashT = 0;
    rig.reloadElapsed = 0;
    rig.gunPoseBlend = rig.aimPoseBlend = rig.reloadPoseBlend = rig.footGroundOffset = 0;
    rig.strideYaw = rig.strideTarget = rig.lean = rig.leanTarget = 0;
    rig.speed = rig.verticalVelocity = 0;
    rig.motionVelocity?.set(0, 0, 0);
    rig.grounded = true;
    rig.sprinting = rig.sneaking = rig.prone = rig.aiming = rig.reloading = false;
  }

  updatePlayer(
    id: string, x: number, y: number, z: number, yaw: number, pitch: number,
    alive: boolean, weapon: WeaponType, sneaking: boolean, prone: boolean, aiming: boolean,
    helmetEquipped = false,
    motion: {
      speed?: number;
      vx?: number;
      vy?: number;
      vz?: number;
      grounded?: boolean;
      sprinting?: boolean;
      reloading?: boolean;
      flashIntensity?: number;
    } = {},
  ): void {
    const rig = this.players.get(id);
    if (!rig) return;
    if (!alive) rig.forcedDeath = false;
    const effectiveAlive = alive && !rig.forcedDeath;
    if (rig.alive && !effectiveAlive) this.beginDeath(rig);
    else if (!rig.alive && effectiveAlive) {
      rig.alive = true;
      rig.deathT = -1;
      rig.group.visible = true;
      rig.group.rotation.x = 0;
      rig.group.rotation.z = 0;
      rig.group.scale.set(1, 1, 1);
      this.resetAnimationState(rig);
    }
    rig.alive = effectiveAlive;
    rig.group.visible = effectiveAlive || (rig.deathT >= 0 && rig.deathT < DEATH_ANIMATION_DURATION);
    rig.group.position.set(x, y, z);
    rig.nameLabel.position.set(x, y + (prone ? 1.0 : 2.35), z);
    rig.nameLabel.visible = shouldShowSpectatorLabel(
      this.spectatorLabelsVisible,
      effectiveAlive,
      rig.playerName,
    );
    rig.baseY = y;
    rig.group.rotation.y = yaw;
    rig.speed = Math.max(0, motion.speed ?? rig.speed);
    rig.verticalVelocity = motion.vy ?? 0;
    rig.motionVelocity?.set(motion.vx ?? 0, 0, motion.vz ?? 0);
    const localSide = (motion.vx ?? 0) * Math.cos(yaw) - (motion.vz ?? 0) * Math.sin(yaw);
    const localForward = -(motion.vx ?? 0) * Math.sin(yaw) - (motion.vz ?? 0) * Math.cos(yaw);
    rig.backwards = localForward < -0.1;
    let strideTarget = Math.atan2(-localSide, localForward);
    if (strideTarget > Math.PI / 2) strideTarget -= Math.PI;
    if (strideTarget < -Math.PI / 2) strideTarget += Math.PI;
    // A sidestep turns the hips a little; rotating both legs 90 degrees
    // twists the knees and ankles around the character's vertical axis.
    rig.strideTarget = rig.speed > 0.3 && !prone
      ? THREE.MathUtils.clamp(strideTarget * 0.35, -0.38, 0.38) : 0;
    rig.leanTarget = THREE.MathUtils.clamp(-localSide * 0.012, -0.09, 0.09);
    rig.grounded = motion.grounded ?? rig.grounded;
    rig.sprinting = motion.sprinting ?? false;
    rig.sneaking = sneaking;
    rig.prone = prone;
    if (!rig.reloading || !motion.reloading) rig.reloadElapsed = 0;
    rig.reloading = motion.reloading ?? false;
    rig.blindedTarget = Math.max(0, Math.min(1, motion.flashIntensity ?? 0));
    rig.aiming = aiming;
    rig.lookPitch = pitch;
    rig.helmet.visible = effectiveAlive && helmetEquipped;
    if (rig.hair) rig.hair.visible = !helmetEquipped;
    if (rig.currentWeapon !== weapon) {
      for (const child of [...rig.weapon.children]) disposeObject(child);
      rig.weapon.clear();
      rig.weapon.add(weaponModel(weapon));
      rig.mechanism = WEAPONS[weapon].kind === 'hitscan' ? bindGunMechanism(rig.weapon) : undefined;
      rig.fireT = rig.meleeT = rig.reloadElapsed = 0;
      rig.currentWeapon = weapon;
    }
    rig.weapon.visible = effectiveAlive;
    rig.weapon.position.z = rig.skinned ? rig.weaponBasePosition.z
      : aiming ? -0.28 : rig.weaponBasePosition.z;
  }

  removePlayer(id: string): void {
    const rig = this.players.get(id);
    if (rig) {
      this.scene.remove(rig.group);
      this.scene.remove(rig.nameLabel);
      disposeObject(rig.group);
      disposeObject(rig.nameLabel);
      this.players.delete(id);
    }
  }

  setSpectatorLabels(visible: boolean): void {
    this.spectatorLabelsVisible = visible;
    for (const rig of this.players.values()) {
      rig.nameLabel.visible = shouldShowSpectatorLabel(visible, rig.alive, rig.playerName);
    }
  }

  clearPlayers(): void {
    for (const id of [...this.players.keys()]) this.removePlayer(id);
  }

  flashPlayer(id: string, headshot: boolean): void {
    const rig = this.players.get(id);
    if (rig) {
      rig.flashT = headshot ? 0.16 : 0.11;
      rig.hitT = HIT_ACTION_DURATION;
    }
  }

  triggerPlayerFire(id: string): void {
    const rig = this.players.get(id);
    if (rig) rig.fireT = FIRE_ACTION_DURATION;
  }

  triggerPlayerMelee(id: string): void {
    const rig = this.players.get(id);
    if (rig) rig.meleeT = MELEE_ACTION_DURATION;
  }

  breakHelmet(id: string): void {
    const rig = this.players.get(id);
    if (!rig) return;
    rig.helmet.visible = false;
    if (rig.hair) rig.hair.visible = true;
    const origin = rig.group.position.clone();
    origin.y += 1.68;
    for (let i = 0; i < 6; i++) {
      const shard = new THREE.Mesh(
        new THREE.TetrahedronGeometry(0.075, 0),
        new THREE.MeshBasicMaterial({
          color: i % 2 === 0 ? 0x70d7e8 : 0x26313a,
          transparent: true,
          opacity: 0.92,
        }),
      );
      const angle = (i / 6) * Math.PI * 2;
      shard.position.copy(origin);
      this.scene.add(shard);
      this.fx.push({
        obj: shard,
        life: 0.75,
        maxLife: 0.75,
        velocity: new THREE.Vector3(
          Math.cos(angle) * 1.25,
          1.5 + (i % 2) * 0.35,
          Math.sin(angle) * 1.25,
        ),
        spin: 7 + i,
      });
    }
  }

  breakShield(id: string): void {
    const rig = this.players.get(id);
    if (!rig) return;
    const origin = rig.group.position.clone();
    origin.y += 1.05;
    for (let i = 0; i < 8; i++) {
      const shard = new THREE.Mesh(
        new THREE.BoxGeometry(0.045, 0.16, 0.09),
        new THREE.MeshBasicMaterial({
          color: i % 2 === 0 ? 0x70d7e8 : 0xcaf8ff,
          transparent: true,
          opacity: 0.86,
          depthWrite: false,
        }),
      );
      const angle = (i / 8) * Math.PI * 2;
      shard.position.copy(origin);
      this.scene.add(shard);
      this.fx.push({
        obj: shard,
        life: 0.52,
        maxLife: 0.52,
        velocity: new THREE.Vector3(
          Math.cos(angle) * 1.7,
          0.75 + (i % 3) * 0.24,
          Math.sin(angle) * 1.7,
        ),
        spin: 9 + i,
      });
    }
  }

  /** Start the readable remote-player fall immediately and add a short world-space confirmation pulse. */
  playElimination(id: string, localKill: boolean): void {
    const rig = this.players.get(id);
    if (!rig) return;
    rig.forcedDeath = true;
    this.beginDeath(rig);

    const color = localKill ? 0xffc45c : 0xf05d62;
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.34, 0.48, 24),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.copy(rig.group.position);
    ring.position.y += 0.04;
    this.scene.add(ring);
    this.fx.push({ obj: ring, life: 0.7, maxLife: 0.7, expand: 2.3 });

    for (let i = 0; i < 7; i++) {
      const shard = new THREE.Mesh(
        new THREE.BoxGeometry(0.035, 0.22, 0.035),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.92 }),
      );
      const angle = (i / 7) * Math.PI * 2;
      shard.position.copy(rig.group.position).add(new THREE.Vector3(Math.cos(angle) * 0.22, 0.85, Math.sin(angle) * 0.22));
      this.scene.add(shard);
      this.fx.push({
        obj: shard, life: 0.58, maxLife: 0.58,
        velocity: new THREE.Vector3(Math.cos(angle) * 1.15, 2.2 + (i % 2) * 0.35, Math.sin(angle) * 1.15),
        spin: 5,
      });
    }
  }

  resetPlayerAnimations(): void {
    this.endVictoryCelebration();
    this.viewLanding.reset();
    this.viewLift = this.viewVerticalSpeed = this.stridePhase = this.viewMotionSpeed = 0;
    this.aimBlend = this.sprintBlend = 0;
    this.viewGroundBlend = this.kickT = this.swingT = 1;
    this.weaponSwitchT = this.reloadT = this.knifeT = -1;
    this.reloadReturn = undefined;
    this.knifeAttackFrom = this.knifeRestartFrom = null;
    this.knifeCurrentPose = knifePose(-1);
    this.knifeInspect = this.aiming = this.viewSprinting = false;
    this.viewGrounded = true;
    this.viewSpeed = 0;
    for (const rig of this.players.values()) {
      rig.forcedDeath = false;
      rig.deathT = -1;
      rig.alive = true;
      rig.group.visible = true;
      rig.group.rotation.x = 0;
      rig.group.rotation.z = 0;
      rig.group.scale.set(1, 1, 1);
      rig.armLeft.rotation.copy(rig.armLeftBase);
      rig.armRight.rotation.copy(rig.armRightBase);
      if (rig.forearmLeft && rig.forearmLeftBase) rig.forearmLeft.rotation.copy(rig.forearmLeftBase);
      if (rig.forearmRight && rig.forearmRightBase) rig.forearmRight.rotation.copy(rig.forearmRightBase);
      rig.legLeft.rotation.copy(rig.legLeftBase);
      rig.legRight.rotation.copy(rig.legRightBase);
      if (rig.legLeftY !== undefined) rig.legLeft.position.y = rig.legLeftY;
      if (rig.legRightY !== undefined) rig.legRight.position.y = rig.legRightY;
      rig.strideYaw = rig.strideTarget = rig.lean = rig.leanTarget = 0;
      this.resetAnimationState(rig);
      rig.headPivot.rotation.copy(rig.headBase);
      if (!rig.skinned) rig.helmet.rotation.copy(rig.headBase);
      rig.lookPitch = 0;
    }
  }

  // ---------- pickups ----------
  addPickup(p: PickupInfo): void {
    if (this.pickups.has(p.id)) return;
    const info = pickupVisual(p);
    const model = pickupModel(p);
    const holder = new THREE.Group();
    holder.add(model);
    const isContainer = p.item === 'crate' || p.item === 'care';
    if (!isContainer) {
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(0.46, 0.62, 28),
        new THREE.MeshBasicMaterial({ color: info.color, transparent: true, opacity: 0.48, side: THREE.DoubleSide, depthWrite: false }),
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = -0.34;
      holder.add(ring);
      const label = pickupLabel(p);
      label.position.y = 1.14;
      label.userData.pickupLabel = true;
      holder.add(label);
    }
    holder.position.set(p.x, p.y + (isContainer ? 0.02 : 0.58), p.z);
    holder.userData.baseY = holder.position.y;
    holder.userData.spin = p.item !== 'crate' && p.item !== 'care';
    holder.userData.phase = (p.x * 0.17 + p.z * 0.11) % (Math.PI * 2);
    if (p.dropOrigin && !isContainer) {
      const end = { x: holder.position.x, y: holder.position.y, z: holder.position.z };
      holder.position.set(p.dropOrigin.x, p.dropOrigin.y, p.dropOrigin.z);
      holder.userData.dropMotion = {
        elapsed: 0,
        start: { ...p.dropOrigin },
        end,
      };
    }
    if (p.item === 'care') {
      // vertical light beam so the drop is visible across the island (§7)
      const beam = new THREE.Mesh(
        new THREE.CylinderGeometry(0.5, 0.5, 60, 10, 1, true),
        new THREE.MeshBasicMaterial({ color: 0xff6644, transparent: true, opacity: 0.25, depthWrite: false, side: THREE.DoubleSide }),
      );
      beam.position.y = 30;
      holder.add(beam);
    }
    this.scene.add(holder);
    this.pickups.set(p.id, holder);
  }

  removePickup(id: string, animate = false): void {
    const m = this.pickups.get(id);
    if (m) {
      this.pickups.delete(id);
      if (animate) {
        setObjectOpacity(m, 1);
        this.fx.push({
          obj: m, life: 0.28, maxLife: 0.28,
          velocity: new THREE.Vector3(0, 1.35, 0), spin: 7, volumePop: true,
          fadeChildren: true,
        });
      } else {
        this.scene.remove(m);
        disposeObject(m);
      }
    }
  }

  clearPickups(): void {
    for (const id of [...this.pickups.keys()]) this.removePickup(id, false);
  }

  /** care package incoming marker (falling crate + beacon before it lands) */
  setCareIncoming(x: number, z: number, active: boolean): void {
    if (active && !this.careBeacon) {
      this.careBeacon = new THREE.Mesh(
        new THREE.CylinderGeometry(1.2, 1.2, 80, 12, 1, true),
        new THREE.MeshBasicMaterial({ color: 0xffcc44, transparent: true, opacity: 0.18, depthWrite: false, side: THREE.DoubleSide }),
      );
      this.careBeacon.position.set(x, 40, z);
      this.scene.add(this.careBeacon);
    } else if (!active && this.careBeacon) {
      this.scene.remove(this.careBeacon);
      disposeObject(this.careBeacon);
      this.careBeacon = null;
    }
  }

  // ---------- projectiles ----------
  syncProjectiles(list: SnapProjectile[]): void {
    const seen = new Set<number>();
    for (const pr of list) {
      seen.add(pr.id);
      let obj = this.projectiles.get(pr.id);
      if (!obj) {
        const weaponKind = pr.kind === 'smoke' ? 'smoke' : pr.kind === 'flash' ? 'flash' : 'grenade';
        const compactThrowable = gameAssets.cloneWeapon(weaponKind);
        if (compactThrowable) {
          obj = compactThrowable;
          obj.scale.setScalar(0.68);
        } else {
          const color = pr.kind === 'smoke' ? 0x8d99a3 : pr.kind === 'flash' ? 0xcfc39a : 0x4a7a4a;
          obj = new THREE.Mesh(
            new THREE.SphereGeometry(0.13, 8, 6),
            new THREE.MeshLambertMaterial({ color }),
          );
        }
        this.scene.add(obj);
        this.projectiles.set(pr.id, obj);
      }
      obj.position.set(pr.x, pr.y, pr.z);
    }
    for (const [id, obj] of this.projectiles) {
      if (!seen.has(id)) {
        this.scene.remove(obj);
        disposeObject(obj);
        this.projectiles.delete(id);
      }
    }
  }

  // ---------- smoke clouds (§F2) ----------
  private smokeGeometry = new THREE.SphereGeometry(1, 8, 6);
  private smokeClouds = new Map<number, {
    group: THREE.Group; puffs: THREE.Mesh[]; material: THREE.MeshLambertMaterial;
  }>();

  /** Mirror the host's active smoke clouds; grow in, hold, fade out near expiry. */
  syncSmokes(smokes: SmokeSnap[], t: number): void {
    const seen = new Set<number>();
    for (const cloud of smokes) {
      seen.add(cloud.id);
      let entry = this.smokeClouds.get(cloud.id);
      if (!entry) {
        const group = new THREE.Group();
        const puffs: THREE.Mesh[] = [];
        const smokeMaterial = new THREE.MeshLambertMaterial({
          color: 0xb9c2c9, transparent: true, opacity: 0, depthWrite: false,
        });
        const puffRng = mulberry32(cloud.id + 77);
        for (let i = 0; i < 5; i++) {
          const r = cloud.radius * (0.42 + puffRng() * 0.3);
          const puff = new THREE.Mesh(this.smokeGeometry, smokeMaterial);
          puff.scale.setScalar(r);
          puff.position.set(
            (puffRng() - 0.5) * cloud.radius * 1.1,
            (puffRng() - 0.35) * cloud.radius * 0.75,
            (puffRng() - 0.5) * cloud.radius * 1.1,
          );
          group.add(puff);
          puffs.push(puff);
        }
        group.position.set(cloud.x, cloud.y, cloud.z);
        this.scene.add(group);
        entry = { group, puffs, material: smokeMaterial };
        this.smokeClouds.set(cloud.id, entry);
      }
      const age = t - cloud.bornAt;
      const left = cloud.expiresAt - t;
      const grow = Math.min(1, age / 0.6);
      const fade = Math.min(1, Math.max(0, left / 1.6));
      entry.group.scale.setScalar(0.25 + 0.75 * grow);
      entry.group.rotation.y = age * 0.14;
      for (const puff of entry.puffs) {
        (puff.material as THREE.MeshLambertMaterial).opacity = 0.82 * grow * fade;
      }
    }
    for (const [id, entry] of this.smokeClouds) {
      if (!seen.has(id)) {
        this.scene.remove(entry.group);
        entry.material.dispose();
        entry.group.clear();
        this.smokeClouds.delete(id);
      }
    }
  }

  clearSmokes(): void { this.syncSmokes([], 0); }

  // ---------- FX ----------
  addTracer(from: THREE.Vector3, to: THREE.Vector3): void {
    const geo = new THREE.BufferGeometry().setFromPoints([from, to]);
    const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: 0xffe2a0, transparent: true, opacity: 0.85 }));
    this.scene.add(line);
    this.fx.push({ obj: line, life: 0.09, maxLife: 0.09 });
  }

  addExplosion(x: number, y: number, z: number, radius: number): void {
    const s = new THREE.Mesh(
      new THREE.SphereGeometry(radius * 0.55, 12, 10),
      new THREE.MeshBasicMaterial({ color: 0xffa030, transparent: true, opacity: 0.85 }),
    );
    s.position.set(x, y, z);
    this.scene.add(s);
    s.scale.setScalar(0.25);
    this.fx.push({ obj: s, life: 0.35, maxLife: 0.35, expand: 5.5 });
    const light = new THREE.PointLight(0xffa030, 30, radius * 4);
    light.position.set(x, y + 1, z);
    this.scene.add(light);
    this.fx.push({ obj: light, life: 0.25, maxLife: 0.25, lightIntensity: 30 });
  }

  addImpact(x: number, y: number, z: number, _weapon: WeaponType, surface: ImpactSurface = 'stone', normal: Vec3 = { x: 0, y: 1, z: 0 }): void {
    if (this.fx.length > 200 || surface === 'flesh') return;
    const colors = { wood: 0xb18a54, stone: 0xaaa99b, metal: 0xffd287, sand: 0xc6af7e };
    const dust = surface === 'sand' || surface === 'stone';
    const lifetime = dust ? 0.45 : surface === 'wood' ? 0.38 : 0.2;
    const count = this.reducedMotion ? 3 : 7;
    for (let i = 0; i < count; i++) {
      const spark = new THREE.Mesh(
        dust ? new THREE.IcosahedronGeometry(0.065, 0) : new THREE.BoxGeometry(0.025, 0.025, surface === 'wood' ? 0.15 : 0.08),
        new THREE.MeshBasicMaterial({ color: colors[surface], transparent: true, opacity: 0.8, depthWrite: false }),
      );
      spark.position.set(x, y, z);
      const velocity = new THREE.Vector3(
        normal.x * 1.7 + (this.rng() - 0.5) * 2,
        normal.y * 1.7 + this.rng() * 1.3,
        normal.z * 1.7 + (this.rng() - 0.5) * 2,
      );
      spark.lookAt(spark.position.clone().add(velocity));
      this.scene.add(spark);
      this.fx.push({ obj: spark, life: lifetime, maxLife: lifetime, velocity, expand: dust ? 2 : undefined, spin: surface === 'wood' ? 8 : undefined });
    }
  }

  clearProjectiles(): void {
    for (const obj of this.projectiles.values()) {
      this.scene.remove(obj);
      disposeObject(obj);
    }
    this.projectiles.clear();
  }

  addMuzzleFlash(camera: THREE.Camera): void {
    const light = new THREE.PointLight(0xffd890, 8, 10);
    const p = new THREE.Vector3();
    camera.getWorldPosition(p);
    light.position.copy(p);
    this.scene.add(light);
    this.fx.push({ obj: light, life: 0.06, maxLife: 0.06, lightIntensity: 8 });
    this.kickT = 0;
  }

  meleeSwing(): void {
    this.knifeAttackFrom = this.viewWeaponType === 'knife' && this.knifeT >= 0 && !this.reducedMotion
      ? { ...this.knifeCurrentPose } : null;
    this.swingT = 0;
    this.knifeT = -1; // combat immediately interrupts a cosmetic flourish
    this.knifeRestartFrom = null;
    this.weaponSwitchT = -1;
  }

  inspectKnife(): void {
    if (this.viewWeaponType !== 'knife' || this.swingT < 1) return;
    this.knifeRestartFrom = this.knifeT >= 0 && !this.reducedMotion
      ? { ...this.knifeCurrentPose } : null;
    this.knifeInspect = true;
    this.knifeT = 0;
  }

  // ---------- viewmodel ----------
  setViewWeapon(weapon: WeaponType | 'none', animateSwitch = false): void {
    const previousWeapon = this.viewWeaponType;
    const sameWeapon = weapon === previousWeapon;
    if (sameWeapon) {
      if (animateSwitch) this.startWeaponSwitch(true);
      return;
    }
    if (this.viewWeapon) {
      this.viewRoot.remove(this.viewWeapon);
      disposeObject(this.viewWeapon);
    }
    this.viewWeapon = viewmodelFor(weapon, this.viewSkinColor);
    this.viewMechanism = weapon !== 'none' && WEAPONS[weapon].kind === 'hitscan'
      ? bindGunMechanism(this.viewWeapon) : undefined;
    this.viewWeaponType = weapon;
    this.reloadT = -1;
    this.reloadReturn = undefined;
    this.kickT = 1;
    this.weaponSwitchT = -1;
    this.aimBlend = 0;
    this.swingT = 1;
    this.knifeT = weapon === 'knife' ? 0 : -1;
    this.knifeInspect = false;
    this.knifeRestartFrom = null;
    this.knifeCurrentPose = weapon === 'knife' ? knifePose(0) : knifePose(-1);
    this.knifeAttackFrom = null;
    if (weapon === 'knife') applyKnifePose(this.viewWeapon, this.knifeCurrentPose);
    this.viewRoot.add(this.viewWeapon);
    if (animateSwitch && previousWeapon !== null) this.startWeaponSwitch(false);
  }

  private startWeaponSwitch(sameWeapon: boolean): void {
    this.weaponSwitchT = 0;
    if (this.viewWeaponType === 'knife') {
      this.knifeRestartFrom = sameWeapon && !this.reducedMotion ? { ...this.knifeCurrentPose } : null;
      this.knifeT = 0;
      this.knifeInspect = false;
    }
    this.weaponSwitchCount += 1;
    this.lastWeaponSwitchSameWeapon = sameWeapon;
  }

  setViewSkin(colorIndex: number): void {
    const next = PLAYER_COLORS[colorIndex % PLAYER_COLORS.length];
    if (next === this.viewSkinColor) return;
    this.viewSkinColor = next;
    if (this.viewWeaponType === null) return;
    const current = this.viewWeaponType;
    this.viewWeaponType = null;
    this.setViewWeapon(current);
  }

  setAiming(aiming: boolean): void { this.aiming = aiming; }

  setViewMotion(speed: number, sprinting: boolean, grounded: boolean, verticalSpeed = 0): void {
    this.viewSpeed = speed;
    this.viewSprinting = sprinting;
    this.viewGrounded = grounded;
    this.viewVerticalSpeed = verticalSpeed;
  }

  setReloading(reloading: boolean, duration = 1): void {
    if (reloading) {
      this.reloadReturn = undefined;
      if (this.reloadT < 0) this.reloadT = 0;
      this.reloadDuration = Math.max(0.2, duration);
    } else if (this.reloadT >= 0) {
      // The weapon is available immediately. Recover the arm from its last
      // rendered contact, even if the magazine was out when fire interrupted.
      const support = this.viewWeapon?.getObjectByName('support-hand');
      this.reloadReturn = { progress: this.reloadT / this.reloadDuration, elapsed: 0,
        contact: support?.userData.activeTarget?.clone() };
      this.reloadT = -1;
    }
  }

  setViewVisible(v: boolean): void { this.viewRoot.visible = v; }

  update(dt: number, time: number): void {
    const cameraPos = this.cameraPosition;
    this.camera.getWorldPosition(cameraPos);
    for (const [, m] of this.pickups) {
      const dropMotion = m.userData.dropMotion as {
        elapsed: number;
        start: { x: number; y: number; z: number };
        end: { x: number; y: number; z: number };
      } | undefined;
      if (dropMotion) {
        dropMotion.elapsed += dt;
        const pose = droppedPickupPose(
          dropMotion.start,
          dropMotion.end,
          dropMotion.elapsed,
          this.reducedMotion,
        );
        m.position.set(pose.position.x, pose.position.y, pose.position.z);
        m.rotation.x = pose.rotation;
        m.rotation.y += dt * (this.reducedMotion ? 2 : 7);
        m.rotation.z = pose.rotation * 0.28;
        const label = m.children.find((child) => child.userData.pickupLabel) as THREE.Sprite | undefined;
        if (label) label.visible = false;
        if (pose.done) {
          m.position.set(dropMotion.end.x, dropMotion.end.y, dropMotion.end.z);
          m.rotation.x = 0;
          m.rotation.z = 0;
          delete m.userData.dropMotion;
        }
        continue;
      }
      if (m.userData.spin) {
        m.rotation.y += dt * 1.6;
        m.position.y = m.userData.baseY + Math.sin(time * 2 + m.userData.phase) * 0.1;
        const distance = cameraPos.distanceTo(m.position);
        const label = m.children.find((child) => child.userData.pickupLabel) as THREE.Sprite | undefined;
        if (label) {
          label.visible = distance > 2.1 && distance < 14;
          (label.material as THREE.SpriteMaterial).opacity = Math.min(1, Math.max(0, (14 - distance) / 3));
        }
      }
    }
    for (const rig of this.players.values()) {
      if (rig.celebrating || rig.deathT >= 0) rig.poseTransition?.reset();
      else rig.poseTransition?.begin(!rig.grounded ? 'airborne' : rig.prone ? 'prone' : rig.sneaking ? 'crouched' : 'standing');
      if (rig.celebrating || rig.deathT >= 0 || !rig.grounded || rig.prone || rig.sneaking) rig.gait?.reset();
      // Procedural states must start from a fresh destination pose. Otherwise
      // the preceding transition's spine/toe rotations feed back into the next
      // frame and retain a crouch or running bend indefinitely in prone/air.
      if (!rig.celebrating && rig.deathT < 0 && (!rig.grounded || rig.prone || rig.sneaking)) rig.gait?.resetPose();
      if (rig.celebrating || rig.deathT >= 0 || !rig.grounded || rig.prone || !rig.sneaking) rig.crouchMotion?.reset();
      if (rig.celebrating) {
        rig.celebrationT += dt;
        const pose = sampleVictoryPose(rig.celebrationT, rig.celebrationWeight, rig.reducedCelebrationMotion);
        const settle = THREE.MathUtils.smoothstep(rig.celebrationT, 0, 0.32);
        const start = rig.celebrationStart;
        const from = (value: number | undefined, target: number): number =>
          THREE.MathUtils.lerp(value ?? target, target, settle);
        rig.group.position.y = rig.baseY;
        rig.group.rotation.x = from(start?.rootPitch, pose.rootPitch);
        rig.group.rotation.y = rig.celebrationYaw + pose.rootYaw;
        rig.group.rotation.z = from(start?.rootRoll, pose.rootRoll);
        rig.group.scale.set(1, 1, 1);
        rig.armLeft.rotation.x = from(start?.armLeft.x, rig.armLeftBase.x + pose.armLeftX);
        rig.armRight.rotation.x = from(start?.armRight.x, rig.armRightBase.x + pose.armRightX);
        rig.armLeft.rotation.z = from(start?.armLeft.z, rig.armLeftBase.z + pose.armLeftZ);
        rig.armRight.rotation.z = from(start?.armRight.z, rig.armRightBase.z + pose.armRightZ);
        rig.armLeft.rotation.y = from(start?.armLeft.y, rig.armLeftBase.y);
        rig.armRight.rotation.y = from(start?.armRight.y, rig.armRightBase.y);
        if (rig.forearmLeft && rig.forearmLeftBase) {
          rig.forearmLeft.rotation.x = from(start?.forearmLeft?.x, rig.forearmLeftBase.x + pose.forearmLeftX);
          rig.forearmLeft.rotation.z = from(start?.forearmLeft?.z, rig.forearmLeftBase.z);
          rig.forearmLeft.rotation.y = from(start?.forearmLeft?.y, rig.forearmLeftBase.y);
        }
        if (rig.forearmRight && rig.forearmRightBase) {
          rig.forearmRight.rotation.x = from(start?.forearmRight?.x, rig.forearmRightBase.x + pose.forearmRightX);
          rig.forearmRight.rotation.z = from(start?.forearmRight?.z, rig.forearmRightBase.z);
          rig.forearmRight.rotation.y = from(start?.forearmRight?.y, rig.forearmRightBase.y);
        }
        rig.legLeft.rotation.x = from(start?.legLeft.x, rig.legLeftBase.x + pose.legLeftX);
        rig.legRight.rotation.x = from(start?.legRight.x, rig.legRightBase.x + pose.legRightX);
        rig.legLeft.rotation.y = from(start?.legLeft.y, rig.legLeftBase.y);
        rig.legRight.rotation.y = from(start?.legRight.y, rig.legRightBase.y);
        rig.legLeft.rotation.z = from(start?.legLeft.z, rig.legLeftBase.z);
        rig.legRight.rotation.z = from(start?.legRight.z, rig.legRightBase.z);
        if (rig.shinLeft && rig.shinLeftBase) rig.shinLeft.rotation.x = from(start?.shinLeft?.x, rig.shinLeftBase.x);
        if (rig.shinRight && rig.shinRightBase) rig.shinRight.rotation.x = from(start?.shinRight?.x, rig.shinRightBase.x);
        if (rig.footLeft && rig.footLeftBase) rig.footLeft.rotation.x = from(start?.footLeft?.x, rig.footLeftBase.x);
        if (rig.footRight && rig.footRightBase) rig.footRight.rotation.x = from(start?.footRight?.x, rig.footRightBase.x);
        rig.headPivot.rotation.x = from(start?.head.x, rig.headBase.x + pose.headPitch);
        rig.headPivot.rotation.y = from(start?.head.y, rig.headBase.y + pose.headYaw);
        rig.headPivot.rotation.z = from(start?.head.z, rig.headBase.z);
        rig.weapon.visible = false;
      } else if (rig.deathT >= 0) {
        rig.deathT += dt;
        const progress = Math.min(1, rig.deathT / DEATH_ANIMATION_DURATION);
        const fall = 1 - Math.pow(1 - progress, 3);
        rig.group.rotation.z = rig.deathSide * fall * 1.32;
        rig.group.rotation.x = -fall * 0.14;
        rig.group.position.y = rig.baseY + Math.sin(progress * Math.PI) * 0.08 - Math.max(0, progress - 0.72) * 0.32;
        rig.group.scale.set(1, THREE.MathUtils.lerp(1, 0.82, fall), 1);
        rig.weapon.visible = rig.deathT < 0.28;
        if (rig.deathT >= DEATH_ANIMATION_DURATION) rig.group.visible = false;
      } else {
        const frame = rig.animation.update({
          speed: rig.speed,
          verticalVelocity: rig.verticalVelocity,
          grounded: rig.grounded,
          sprinting: rig.sprinting,
          sneaking: rig.sneaking,
          prone: rig.prone,
          aiming: rig.aiming,
          reloading: rig.reloading,
        }, dt);
        rig.locomotion = frame.locomotion;
        rig.fireT = Math.max(0, rig.fireT - dt);
        rig.meleeT = Math.max(0, rig.meleeT - dt);
        rig.hitT = Math.max(0, rig.hitT - dt);
        // Reload is an independent upper-body layer; being hit must not pause
        // its clock while the server continues the reload countdown.
        if (rig.reloading) rig.reloadElapsed = (rig.reloadElapsed ?? 0) + dt;
        rig.action = selectCharacterAction(
          { aiming: rig.aiming, reloading: rig.reloading },
          { fire: rig.fireT > 0, melee: rig.meleeT > 0, hit: rig.hitT > 0 },
        );

        const pose = frame.pose;
        let actionRootRoll = 0;
        let actionArmLeftX = 0;
        let actionArmRightX = 0;
        let actionWeaponPitch = 0;
        let actionWeaponRoll = 0;
        if (rig.action === 'hit') {
          const phase = 1 - rig.hitT / HIT_ACTION_DURATION;
          actionRootRoll = Math.sin(phase * Math.PI) * rig.deathSide * 0.095;
          actionArmLeftX = -Math.sin(phase * Math.PI) * 0.16;
        } else if (rig.action === 'melee') {
          const phase = 1 - rig.meleeT / MELEE_ACTION_DURATION;
          const strike = Math.sin(phase * Math.PI);
          actionArmRightX = strike * 1.15;
          actionWeaponPitch = strike * 0.62;
          actionWeaponRoll = -strike * 0.36;
        } else if (rig.action === 'fire') {
          const phase = rig.fireT / FIRE_ACTION_DURATION;
          actionWeaponPitch = -Math.sin(phase * Math.PI) * 0.16;
          actionArmLeftX = -Math.sin(phase * Math.PI) * 0.08;
          actionArmRightX = -Math.sin(phase * Math.PI) * 0.1;
        } else if (rig.action === 'reload') {
          const reload = reloadPose(Math.min(0.99, (rig.reloadElapsed ?? 0) / (WEAPONS[rig.currentWeapon ?? 'pistol'].reloadTime ?? 1)));
          actionArmLeftX = 0.25 + reload.reach * 0.4 + reload.magazine * 0.3;
          actionArmRightX = -0.2;
          actionWeaponPitch = 0.28;
          actionWeaponRoll = -0.35;
        } else if (rig.action === 'aim' && !rig.prone) {
          actionArmLeftX = 0.28;
          actionArmRightX = 0.34;
        }

        rig.group.scale.set(1, rig.skinned ? 1 : pose.rootScaleY, 1);
        rig.group.rotation.x = pose.rootPitch;
        rig.lean = THREE.MathUtils.lerp(rig.lean ?? 0, rig.leanTarget ?? 0, 1 - Math.exp(-dt * 9));
        rig.group.rotation.z = pose.rootRoll + actionRootRoll + (rig.prone ? 0 : rig.lean);
        rig.group.position.y = rig.baseY + pose.rootHeight;
        if (rig.skinned) {
          rig.armLeft.rotation.copy(rig.armLeftBase);
          rig.armRight.rotation.copy(rig.armRightBase);
          if (rig.forearmLeftBase) rig.forearmLeft?.rotation.copy(rig.forearmLeftBase);
          if (rig.forearmRightBase) rig.forearmRight?.rotation.copy(rig.forearmRightBase);
        }
        const armSwing = rig.currentWeapon !== 'knife' && !rig.sprinting && !rig.prone ? 0.15 : 1;
        rig.armLeft.rotation.x = rig.armLeftBase.x + pose.armLeftX * armSwing + actionArmLeftX;
        rig.armRight.rotation.x = rig.armRightBase.x + pose.armRightX * armSwing + actionArmRightX;
        rig.armLeft.rotation.z = rig.armLeftBase.z + pose.armLeftZ;
        rig.armRight.rotation.z = rig.armRightBase.z + pose.armRightZ;
        if (rig.forearmLeft && rig.forearmLeftBase) {
          rig.forearmLeft.rotation.x = rig.forearmLeftBase.x + pose.forearmLeftX;
        }
        if (rig.forearmRight && rig.forearmRightBase) {
          rig.forearmRight.rotation.x = rig.forearmRightBase.x + pose.forearmRightX;
        }
        const soldierWithGun = rig.skinned
          && (rig.currentWeapon === 'pistol' || rig.currentWeapon === 'rifle'
            || rig.currentWeapon === 'shotgun' || rig.currentWeapon === 'sniper');
        rig.gunPoseBlend = THREE.MathUtils.damp(rig.gunPoseBlend ?? 0, soldierWithGun ? 1 : 0, 13, dt);
        rig.aimPoseBlend = THREE.MathUtils.damp(rig.aimPoseBlend ?? 0, rig.aiming ? 1 : 0, 11, dt);
        rig.reloadPoseBlend = THREE.MathUtils.damp(rig.reloadPoseBlend ?? 0, rig.reloading ? 1 : 0, 14, dt);
        rig.strideYaw = THREE.MathUtils.lerp(rig.strideYaw ?? 0, rig.strideTarget ?? 0, 1 - Math.exp(-dt * 12));
        const strideSign = rig.backwards && !rig.prone ? -1 : 1;
        rig.legLeft.rotation.y = rig.legLeftBase.y + rig.strideYaw;
        rig.legRight.rotation.y = rig.legRightBase.y + rig.strideYaw;
        rig.legLeft.rotation.x = rig.legLeftBase.x + pose.legLeftX * strideSign;
        rig.legRight.rotation.x = rig.legRightBase.x + pose.legRightX * strideSign;
        if (rig.shinLeft && rig.shinLeftBase && rig.shinRight && rig.shinRightBase
          && rig.footLeft && rig.footLeftBase && rig.footRight && rig.footRightBase) {
          const reverse = rig.backwards && !rig.prone;
          rig.shinLeft.rotation.x = rig.shinLeftBase.x
            + (reverse ? pose.shinRightX : pose.shinLeftX);
          rig.shinRight.rotation.x = rig.shinRightBase.x
            + (reverse ? pose.shinLeftX : pose.shinRightX);
          rig.footLeft.rotation.x = rig.footLeftBase.x
            + (reverse ? -pose.footRightX : pose.footLeftX);
          rig.footRight.rotation.x = rig.footRightBase.x
            + (reverse ? -pose.footLeftX : pose.footRightX);
        }
        rig.legLeftY ??= rig.legLeft.position.y;
        rig.legRightY ??= rig.legRight.position.y;
        // Preserve boot height during the contact half of the stride. The other foot lifts.
        const contact = rig.grounded && !rig.prone && !rig.sneaking;
        if (!rig.skinned) {
          rig.legLeft.position.y = rig.legLeftY + (contact ? -0.83 * (1 - Math.cos(pose.legLeftX)) + Math.max(0, -pose.legLeftX) * 0.12 : 0);
          rig.legRight.position.y = rig.legRightY + (contact ? -0.83 * (1 - Math.cos(pose.legRightX)) + Math.max(0, -pose.legRightX) * 0.12 : 0);
        }
        rig.legLeft.rotation.z = rig.legLeftBase.z + pose.legLeftZ;
        rig.legRight.rotation.z = rig.legRightBase.z + pose.legRightZ;
        if (rig.skinned && rig.grounded && !rig.prone && !rig.sneaking && rig.gait) {
          rig.gait.update(dt, rig.baseY, rig.motionVelocity!, rig.sprinting,
            rig.currentWeapon === 'knife' && rig.action !== 'melee', frame.landing * 0.065);
          rig.footGroundOffset = 0;
        } else if (rig.skinned && rig.grounded && !rig.prone && rig.toeLeft && rig.toeRight) {
          rig.gait?.reset();
          rig.group.updateMatrixWorld(true);
          const leftHeight = rig.toeLeft.getWorldPosition(new THREE.Vector3()).y;
          const rightHeight = rig.toeRight.getWorldPosition(new THREE.Vector3()).y;
          // The snapshot position is about 10 cm above the terrain. The toe
          // joint is 4 cm above the sole; keep the lower boot near the ground.
          const toeGround = rig.baseY - 0.06;
          const desiredOffset = THREE.MathUtils.clamp(
            toeGround - Math.min(leftHeight, rightHeight), -0.12, 0.12);
          rig.footGroundOffset = THREE.MathUtils.damp(rig.footGroundOffset ?? 0,
            desiredOffset, 18, dt);
        } else {
          rig.gait?.reset();
          rig.footGroundOffset = THREE.MathUtils.damp(rig.footGroundOffset ?? 0, 0, 18, dt);
        }
        if (rig.skinned) rig.group.position.y += rig.footGroundOffset ?? 0;
        // The imported head's local +X points to the actor's left.
        const lookOffset = rig.lookPitch * (rig.skinned ? -0.65 : 0.8);
        const headPitch = rig.headBase.x + lookOffset + pose.headLift * (rig.skinned ? -1 : 1);
        if (rig.gait && rig.grounded && !rig.prone && !rig.sneaking) rig.headPivot.rotation.x += lookOffset;
        else rig.headPivot.rotation.x = headPitch;
        if (!rig.skinned) rig.helmet.rotation.x = headPitch;
        rig.weapon.position.x = rig.skinned ? rig.weaponBasePosition.x
          : THREE.MathUtils.lerp(rig.weaponBasePosition.x, 0, pose.weaponCenter);
        rig.weapon.rotation.x = rig.lookPitch
          + (rig.skinned ? 0 : Math.PI / 2 * pose.weaponCenter) + actionWeaponPitch;
        rig.weapon.rotation.z = actionWeaponRoll;
        rig.poseTransition?.apply(dt, rig.baseY);
        if (rig.sneaking && !rig.prone && rig.grounded) {
          rig.crouchMotion?.update(dt, rig.baseY, rig.motionVelocity!);
        }
      }
      rig.weapon.position.y = rig.skinned ? rig.weaponBasePosition.y : THREE.MathUtils.lerp(
        rig.weaponBasePosition.y,
        1.3,
        rig.aiming ? 1 : 0,
      );
      const heldGun = rig.skinned && !rig.celebrating && rig.deathT < 0 && !!rig.mechanism;
      const remoteReloadProgress = rig.reloading ? Math.min(0.99, (rig.reloadElapsed ?? 0)
        / (WEAPONS[rig.currentWeapon ?? 'pistol'].reloadTime ?? 1)) : -1;
      const remoteRecoil = weaponRecoil(1 - rig.fireT / FIRE_ACTION_DURATION);
      const remotePose = reloadPose(remoteReloadProgress);
      if (!rig.celebrating && rig.deathT < 0) rig.mechanism?.(remotePose, remoteRecoil);
      // Relax the support fingers in transit, close them on the new grip.
      const reach = remotePose.reach;
      const supportCurl = 0.82 - 1.6 * reach * (1 - reach) + 0.12 * remotePose.boltHand;
      rig.hands?.update(dt, rig.celebrating ? 0.4 : rig.currentWeapon === 'knife'
        ? 0.38 + Math.min(1, rig.speed / 6) * 0.28 : supportCurl, 0.98, heldGun ? remoteRecoil : undefined);
      const gunPlaced = heldGun && rig.gunHold?.update(dt, rig.weapon, {
        pistol: rig.currentWeapon === 'pistol', aiming: rig.aimPoseBlend ?? 0,
        sprinting: rig.sprinting && rig.grounded, speed: rig.speed, pitch: rig.lookPitch, firing: rig.fireT > 0,
        baseY: rig.grounded ? rig.baseY : undefined,
        stance: rig.prone ? 'prone' : rig.sneaking ? 'crouched' : 'standing',
        reloadProgress: remoteReloadProgress,
        recoil: remoteRecoil * 0.08,
        weight: rig.gunPoseBlend ?? 0,
      });
      if (!heldGun) rig.gunHold?.reset();
      if (rig.skinned && rig.currentWeapon === 'knife') {
        attachSoldierKnife(rig.weapon);
      } else if (rig.skinned && rig.weapon.parent && !gunPlaced) {
        const desired = new THREE.Quaternion().setFromEuler(new THREE.Euler(
          rig.weapon.rotation.x, 0, rig.weapon.rotation.z,
        ));
        rig.group.updateMatrixWorld(true);
        const handWorld = rig.weapon.parent.getWorldQuaternion(new THREE.Quaternion());
        const actorWorld = rig.group.getWorldQuaternion(new THREE.Quaternion());
        rig.weapon.quaternion.copy(handWorld.invert()).multiply(actorWorld).multiply(desired);
      }
      if (!rig.celebrating && rig.deathT < 0) rig.poseTransition?.remember(rig.baseY);
      rig.flashT = Math.max(0, rig.flashT - dt);
      rig.blindedBlend += (rig.blindedTarget - rig.blindedBlend) * (1 - Math.exp(-dt * 11));
      const flash = Math.min(1, rig.flashT / 0.08);
      const bodyMat = rig.body.material as LitPlayerMaterial;
      const headMat = rig.head.material as LitPlayerMaterial;
      bodyMat.emissive.copy(rig.bodyBaseEmissive).lerp(HIT_FLASH_BODY, flash * 0.72);
      headMat.emissive
        .copy(rig.headBaseEmissive)
        .lerp(HIT_FLASH_HEAD, flash * 0.78)
        .lerp(FLASH_FACE_WHITE, rig.blindedBlend);
      headMat.emissiveIntensity = rig.headBaseEmissiveIntensity + rig.blindedBlend * 3.4;
    }
    this.swingT = Math.min(1, this.swingT + dt * 3.2);
    this.kickT = Math.min(1, this.kickT + dt * 7);
    // The sniper uses the HUD scope. Moving the hidden solid optic onto
    // the camera axis would cover the target on the first frame of unzoom.
    const ironSights = this.aiming && this.viewMechanism && this.viewWeaponType !== 'sniper' && this.reloadT < 0;
    this.aimBlend = THREE.MathUtils.damp(this.aimBlend, ironSights ? 1 : 0, 14, dt);
    const sprinting = this.viewSprinting && this.viewGrounded && !this.aiming && this.reloadT < 0 && this.kickT >= 1;
    this.sprintBlend = THREE.MathUtils.damp(this.sprintBlend, sprinting ? 1 : 0, sprinting ? 10 : this.kickT < 1 ? 50 : 18, dt);
    this.viewMotionSpeed = THREE.MathUtils.damp(this.viewMotionSpeed, this.viewSpeed, 12, dt);
    this.viewGroundBlend = THREE.MathUtils.damp(this.viewGroundBlend, this.viewGrounded ? 1 : 0, 14, dt);
    this.stridePhase += this.viewMotionSpeed * this.viewGroundBlend * dt * 1.9;
    const landing = this.viewLanding.update(dt, this.viewGrounded, this.viewVerticalSpeed);
    this.viewLift = THREE.MathUtils.damp(this.viewLift, this.viewGrounded ? 0
      : -THREE.MathUtils.clamp(this.viewVerticalSpeed / 6.5, -1, 1), 15, dt);
    const knifeView = this.viewWeaponType === 'knife';
    const longGunView = this.viewWeaponType === 'rifle'
      || this.viewWeaponType === 'shotgun' || this.viewWeaponType === 'sniper';
    const pistolView = this.viewWeaponType === 'pistol';
    const hipX = knifeView ? 0.23 : longGunView ? 0.19 : pistolView ? 0.23 : 0.38;
    const hipY = knifeView ? -0.20 : this.viewWeaponType === 'sniper' ? -0.205
      : longGunView ? -0.16 : pistolView ? -0.185 : -0.28;
    const hipZ = knifeView ? -0.86 : longGunView ? -0.44 : pistolView ? -0.59 : -0.72;
    // Sight heights in model space. Keep the notch below the reticle,
    // including the tip of the pistol's front post.
    const aimY = -(pistolView ? 0.193 : 0.176) * (this.viewWeapon?.scale.y ?? 1);
    const aspect = (this.camera as THREE.PerspectiveCamera).aspect ?? 1;
    const fov = THREE.MathUtils.lerp(75, 60, this.aimBlend);
    if (this.viewCamera.aspect !== aspect || Math.abs(this.viewCamera.fov - fov) > 0.01) {
      this.viewCamera.aspect = aspect;
      this.viewCamera.fov = fov;
      this.viewCamera.updateProjectionMatrix();
    }
    this.viewRoot.position.set(
      THREE.MathUtils.lerp(hipX, 0, this.aimBlend),
      THREE.MathUtils.lerp(hipY, aimY, this.aimBlend ** 2),
      THREE.MathUtils.lerp(hipZ, pistolView ? -0.53 : -0.39, this.aimBlend),
    );
    if (this.viewWeapon) {
      const baseRotation = this.viewWeapon.userData.viewmodelBaseRotation as {
        x: number; y: number; z: number;
      } | undefined;
      const isKnife = knifeView;
      const swing = meleeEnvelope(this.swingT) * 1.1;
      const recoil = weaponRecoil(this.kickT) * (this.reducedMotion ? 0.45 : 1);
      const kick = recoil * 0.045;
      let reloadDrop = 0;
      let reloadRoll = 0;
      let switchDrop = 0;
      let switchRoll = 0;
      let switchSide = 0;
      let progress = -1;
      let recovery = 1;
      if (this.reloadT >= 0) {
        this.reloadT += dt;
        progress = Math.min(1, this.reloadT / this.reloadDuration);
        if (progress >= 1) this.reloadT = -1;
      } else if (this.reloadReturn) {
        this.reloadReturn.elapsed += dt;
        recovery = 1 - THREE.MathUtils.smoothstep(this.reloadReturn.elapsed, 0, 0.18);
        if (recovery > 0) progress = this.reloadReturn.progress;
        else this.reloadReturn = undefined;
      }
      if (progress >= 0) {
        reloadDrop = Math.sin(progress * Math.PI) * recovery;
        reloadRoll = Math.sin(progress * Math.PI * 2) * 0.14 * recovery - reloadDrop * 0.48;
      }
      if (this.weaponSwitchT >= 0) {
        this.weaponSwitchT += dt;
        const progress = Math.min(1, this.weaponSwitchT / 0.3);
        // A newly equipped model enters from below the frame. Only a
        // same-model slot change starts from the already visible pose.
        const envelope = this.lastWeaponSwitchSameWeapon ? Math.sin(progress * Math.PI)
          : 1 - THREE.MathUtils.smoothstep(progress, 0, 1);
        switchDrop = envelope * (this.reducedMotion ? 0.075 : 0.22);
        switchRoll = envelope * (this.reducedMotion ? 0.06 : 0.28);
        switchSide = envelope * (this.reducedMotion ? 0.02 : 0.075);
        if (progress >= 1) this.weaponSwitchT = -1;
      }
      this.viewWeapon.rotation.x = (baseRotation?.x ?? 0) - swing * (isKnife ? 0.42 : 0.9) + reloadDrop * 0.16
        + recoil * THREE.MathUtils.lerp(0.035, 0.014, this.aimBlend);
      this.viewWeapon.rotation.y = (baseRotation?.y ?? -0.08) * (1 - this.aimBlend);
      this.viewWeapon.rotation.z = (baseRotation?.z ?? 0) + reloadRoll + switchRoll;
      this.viewWeapon.position.x = reloadDrop * 0.028 + switchSide;
      this.viewWeapon.position.z = swing * (isKnife ? -0.28 : -0.25) + kick + reloadDrop * 0.04 + switchDrop * 0.2;
      const breath = this.reducedMotion ? 0 : Math.sin(time * 1.7) * 0.006 * (1 - this.aimBlend);
      this.viewWeapon.position.y = breath + reloadDrop * 0.105 - switchDrop;
      if (isKnife) {
        const duration = this.knifeInspect ? KNIFE_INSPECT_SECONDS : KNIFE_DRAW_SECONDS;
        if (this.knifeT >= 0) {
          this.knifeT += dt;
          if (this.knifeT >= duration) {
            this.knifeT = -1;
            this.knifeRestartFrom = null;
          }
        }
        const targetPose = knifePose(this.knifeT < 0 ? -1 : this.knifeT / duration, this.knifeInspect, this.reducedMotion);
        let pose = targetPose;
        if (this.knifeRestartFrom && this.knifeT >= 0) {
          const u = THREE.MathUtils.clamp(this.knifeT / 0.12, 0, 1);
          const from = this.knifeRestartFrom;
          pose = blendKnifePose(from, targetPose, u);
          if (u >= 1) this.knifeRestartFrom = null;
        }
        if (this.knifeAttackFrom) {
          // Catch the blade before the thrust peak instead of teleporting a
          // half-folded mechanism to the combat pose. Damage timing is unchanged.
          const catchProgress = this.swingT / 0.32;
          pose = blendKnifePose(this.knifeAttackFrom, knifePose(-1), catchProgress);
          if (catchProgress >= 1) { this.knifeAttackFrom = null; pose = knifePose(-1); }
        }
        applyKnifePose(this.viewWeapon, pose);
        this.knifeCurrentPose = pose;
        const hand = this.viewWeapon.getObjectByName('trigger-hand');
        const beforeWrist = this.viewWeapon.quaternion.clone();
        if (hand?.userData.anatomicalHand) {
          // The palm stays on the safe handle while lower fingers clear the
          // moving handle only during the hinge's release phase.
          const release = pose.grip;
          hand.position.copy(hand.userData.restPosition as THREE.Vector3);
          applyKnifeFingers(hand, release);
          hand.userData.gripRelease = release;
          const knife = this.viewWeapon.getObjectByName('butterfly-knife');
          if (knife) articulateKnifeWrist(hand, knife, pose, swing);
        }
        this.viewWeapon.rotation.z += pose.wrist * 0.18 + pose.turn * 0.06;
        this.viewWeapon.rotation.x -= pose.inspect * 0.09;
        this.viewWeapon.rotation.y += pose.inspect * 0.10 - pose.turn * 0.12;
        // Rotate around the hand, not around the blade hinge: the wrist should
        // not orbit the knife when the player rolls it to examine the finish.
        if (hand) {
          const pivot = hand.position.clone().multiply(this.viewWeapon.scale);
          this.viewWeapon.position.add(pivot.clone().applyQuaternion(beforeWrist))
            .sub(pivot.applyQuaternion(this.viewWeapon.quaternion));
        }
        // 0.1 keeps the reopening bite handle's arc right of the crosshair.
        this.viewWeapon.position.x += pose.inspect * 0.1 - swing * 0.16;
        this.viewWeapon.position.y += pose.inspect * 0.015 + pose.wrist * 0.035;
        this.viewWeapon.position.z += pose.inspect * 0.018;
      }
      const mechanism = reloadPose(progress);
      if (this.reloadReturn) {
        mechanism.magazine = mechanism.bolt = 0;
        mechanism.magazineHand *= recovery;
        mechanism.boltHand *= recovery;
      }
      this.viewMechanism?.(mechanism, recoil);
      const support = this.viewWeapon.getObjectByName('support-hand');
      if (support) {
        const rest = support.userData.restPosition as THREE.Vector3;
        const restQuaternion = support.userData.restQuaternion as THREE.Quaternion | undefined;
        if (restQuaternion) {
          support.quaternion.copy(restQuaternion);
          const magazineQuaternion = support.userData.magazineQuaternion as THREE.Quaternion | undefined;
          if (magazineQuaternion) support.quaternion.slerp(magazineQuaternion,
            Math.max(mechanism.magazineHand, mechanism.boltHand));
          support.rotateX(-mechanism.boltHand * 0.18);
        }
        const restTarget = support.userData.restTarget as THREE.Vector3 | undefined;
        if (restTarget && this.reloadReturn?.contact) {
          const contact = restTarget.clone().lerp(this.reloadReturn.contact, recovery);
          support.position.copy(contact).sub(handGripOffset(support));
          support.userData.activeTarget = contact;
        } else if (restTarget && progress >= 0) {
          this.viewWeapon.updateMatrixWorld(true);
          const contact = restTarget.clone();
          const magazineGrip = this.viewWeapon.getObjectByName('weapon-magazine-grip');
          const boltGrip = this.viewWeapon.getObjectByName('weapon-bolt-grip');
          if (magazineGrip) {
            const target = this.viewWeapon.worldToLocal(magazineGrip.getWorldPosition(new THREE.Vector3()));
            contact.lerp(target, mechanism.magazineHand);
          }
          if (boltGrip) {
            const target = this.viewWeapon.worldToLocal(boltGrip.getWorldPosition(new THREE.Vector3()));
            contact.lerp(target, mechanism.boltHand);
          }
          // Swing around the left side instead of cutting through the receiver.
          contact.x -= 0.11 * Math.sin(Math.PI * mechanism.reach);
          support.position.copy(contact).sub(handGripOffset(support));
          support.userData.activeTarget = contact;
        } else {
          support.position.copy(rest);
          if (restTarget) support.userData.activeTarget = restTarget;
        }
        const close = mechanism.magazineHand * (1 - mechanism.boltHand);
        const boltCurl = mechanism.boltHand * 0.75;
        support.traverse((object) => {
          const mesh = object as THREE.Mesh;
          const closeIndex = mesh.morphTargetDictionary?.close;
          const boltIndex = mesh.morphTargetDictionary?.bolt;
          if (closeIndex !== undefined && mesh.morphTargetInfluences) mesh.morphTargetInfluences[closeIndex] = close;
          if (boltIndex !== undefined && mesh.morphTargetInfluences) mesh.morphTargetInfluences[boltIndex] = boltCurl;
        });
        support.userData.gripClose = close;
      }
      const handlingWeight = 1 - Math.max(isKnife ? this.knifeCurrentPose.inspect * 0.85 : 0, reloadDrop * 0.8);
      const free = this.reducedMotion ? 0 : (1 - this.aimBlend) * handlingWeight;
      const motion = free * this.viewGroundBlend * Math.min(1, this.viewMotionSpeed / 6);
      const sprint = this.sprintBlend * free;
      this.viewWeapon.position.x += Math.sin(this.stridePhase) * 0.023 * motion + sprint * 0.025;
      this.viewWeapon.position.y += Math.cos(this.stridePhase * 2) * 0.011 * motion
        - sprint * 0.042 + free * (this.viewLift * 0.024 - landing * 0.047);
      this.viewWeapon.rotation.x += sprint * (isKnife ? 0.16 : -0.095) + free * (this.viewLift * 0.035 - landing * 0.05);
      this.viewWeapon.rotation.z -= sprint * 0.22;
    }
    for (let i = this.fx.length - 1; i >= 0; i--) {
      const f = this.fx[i];
      f.life -= dt;
      if (f.velocity) {
        f.obj.position.addScaledVector(f.velocity, dt);
        f.velocity.y -= 8 * dt;
      }
      if (f.expand) f.obj.scale.addScalar(f.expand * dt);
      if (f.spin) f.obj.rotation.y += f.spin * dt;
      const k = Math.max(0, f.life / f.maxLife);
      if (f.volumePop) {
        const width = 1 + Math.sin((1 - k) * Math.PI) * 0.24;
        f.obj.scale.set(width, 1 / (width * width), width);
      }
      const anyObj = f.obj as THREE.Mesh & THREE.PointLight;
      if ((anyObj as THREE.PointLight).isPointLight) anyObj.intensity = (f.lightIntensity ?? 1) * k;
      else if (f.fadeChildren) setObjectOpacity(f.obj, k);
      else if (anyObj.material) (anyObj.material as THREE.Material & { opacity: number }).opacity = k * 0.85;
      if (f.life <= 0) {
        this.scene.remove(f.obj);
        disposeObject(f.obj);
        this.fx.splice(i, 1);
      }
    }
  }

  viewmodelStats(): {
    weapon: WeaponType | 'none' | null;
    visible: boolean;
    switchCount: number;
    lastSwitchSameWeapon: boolean;
    switching: boolean;
    knifeAnimating: boolean;
    knifeInspecting: boolean;
    knifeWristAngle: number;
    knifeForearmRoll: number;
    knifeSkinnedHands: number;
    knifeProgress: number;
    knifeBladeAngle: number;
    knifeGripRelease: number;
    referenceKnife: boolean;
    centerObstruction: string | null;
    primaryGripError: number | null;
    supportGripError: number | null;
    supportGripClose: number;
    stabbing: boolean;
    reloadProgress: number;
    magazineOffset: number;
    boltOffset: number;
    hands: Array<{
      anatomical: boolean;
      ndcMin: { x: number; y: number; z: number };
      ndcMax: { x: number; y: number; z: number };
    }>;
  } {
    this.viewCamera.updateMatrixWorld(true);
    this.viewRoot.updateMatrixWorld(true);
    const triggerHand = this.viewWeapon?.getObjectByName('trigger-hand');
    const primarySocket = this.viewWeapon?.getObjectByName(
      this.viewWeaponType === 'knife' ? 'knife-safe-grip' : 'weapon-primary-grip',
    );
    const primaryGripError = triggerHand?.userData.anatomicalHand && primarySocket
      ? viewHandGripWorld(triggerHand).distanceTo(primarySocket.getWorldPosition(new THREE.Vector3()))
      : null;
    const supportHand = this.viewWeapon?.getObjectByName('support-hand');
    const supportGripError = supportHand?.userData.anatomicalHand && supportHand.userData.activeTarget
      ? new THREE.Vector3().copy(supportHand.userData.gripCenter as THREE.Vector3)
        .applyMatrix4(supportHand.matrixWorld)
        .distanceTo(this.viewWeapon!.localToWorld((supportHand.userData.activeTarget as THREE.Vector3).clone()))
      : null;
    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(new THREE.Vector2(0, 0), this.viewCamera);
    const centerObstruction = this.viewRoot.visible && this.viewWeapon
      ? raycaster.intersectObject(this.viewWeapon, true)[0]?.object.name ?? null
      : null;
    const hands: Array<{
      anatomical: boolean;
      ndcMin: { x: number; y: number; z: number };
      ndcMax: { x: number; y: number; z: number };
    }> = [];
    this.viewWeapon?.traverse((object) => {
      if (object.name !== 'view_hand_root' && object.name !== 'trigger-hand' && object.name !== 'support-hand') return;
      const bounds = new THREE.Box3().setFromObject(object);
      const ndcMin = new THREE.Vector3(Infinity, Infinity, Infinity);
      const ndcMax = new THREE.Vector3(-Infinity, -Infinity, -Infinity);
      for (const x of [bounds.min.x, bounds.max.x]) {
        for (const y of [bounds.min.y, bounds.max.y]) {
          for (const z of [bounds.min.z, bounds.max.z]) {
            const projected = new THREE.Vector3(x, y, z).project(this.viewCamera);
            ndcMin.min(projected);
            ndcMax.max(projected);
          }
        }
      }
      hands.push({
        anatomical: object.userData.anatomicalHand === true,
        ndcMin: { x: ndcMin.x, y: ndcMin.y, z: ndcMin.z },
        ndcMax: { x: ndcMax.x, y: ndcMax.y, z: ndcMax.z },
      });
    });
    return {
      weapon: this.viewWeaponType,
      visible: this.viewRoot.visible,
      switchCount: this.weaponSwitchCount,
      lastSwitchSameWeapon: this.lastWeaponSwitchSameWeapon,
      switching: this.weaponSwitchT >= 0,
      knifeAnimating: this.knifeT >= 0,
      knifeInspecting: this.knifeT >= 0 && this.knifeInspect,
      knifeWristAngle: (triggerHand?.userData.wrist as THREE.Bone | undefined)?.quaternion.angleTo(new THREE.Quaternion()) ?? 0,
      knifeForearmRoll: (triggerHand?.userData.forearmTwist as THREE.Bone | undefined)?.rotation.y ?? 0,
      knifeSkinnedHands: triggerHand ? (() => { let count = 0; triggerHand.traverse(o => { if ((o as THREE.SkinnedMesh).isSkinnedMesh) count++; }); return count; })() : 0,
      knifeProgress: this.knifeT < 0 ? -1 : this.knifeT / (this.knifeInspect ? KNIFE_INSPECT_SECONDS : KNIFE_DRAW_SECONDS),
      knifeBladeAngle: this.viewWeapon?.getObjectByName('knife-blade-pivot')?.rotation.z ?? 0,
      knifeGripRelease: this.viewWeapon?.getObjectByName('trigger-hand')?.userData.gripRelease ?? 0,
      referenceKnife: this.viewWeapon?.getObjectByName('butterfly-knife')?.userData.referenceKnife === true,
      centerObstruction,
      primaryGripError,
      supportGripError,
      supportGripClose: supportHand?.userData.gripClose ?? 0,
      stabbing: this.viewWeaponType === 'knife' && this.swingT < 1,
      reloadProgress: this.reloadT < 0 ? -1 : Math.min(1, this.reloadT / this.reloadDuration),
      magazineOffset: this.viewWeapon?.getObjectByName('moving-magazine')?.position.y ?? 0,
      boltOffset: this.viewWeapon?.getObjectByName('moving-bolt')?.position.z ?? 0,
      hands,
    };
  }

  spectatorLabelStats(): { enabled: boolean; total: number; visible: number } {
    let visible = 0;
    for (const rig of this.players.values()) {
      if (rig.nameLabel.visible) visible += 1;
    }
    return {
      enabled: this.spectatorLabelsVisible,
      total: this.players.size,
      visible,
    };
  }

  stats(): { players: number; pickups: number; projectiles: number; effects: number } {
    return {
      players: this.players.size,
      pickups: this.pickups.size,
      projectiles: this.projectiles.size,
      effects: this.fx.length,
    };
  }

  characterReviewStats() {
    this.camera.updateMatrixWorld(true);
    return [...this.players.entries()].map(([id, rig]) => {
      const pos = rig.group.getWorldPosition(new THREE.Vector3());
      const center = rig.group.localToWorld(new THREE.Vector3(0, 1.1, 0));
      const ndc = center.project(this.camera);
      return { id, x: pos.x, y: pos.y, z: pos.z, ndcX: ndc.x, ndcY: ndc.y, action: rig.action, locomotion: rig.locomotion,
        grounded: rig.grounded, gait: rig.gait?.reviewState() ?? null };
    });
  }

  dispose(): void {
    this.endVictoryCelebration();
    this.clearPlayers();
    this.clearPickups();
    this.clearProjectiles();
    this.clearSmokes();
    this.smokeGeometry.dispose();
    for (const f of this.fx) { this.scene.remove(f.obj); disposeObject(f.obj); }
    this.fx.length = 0;
    if (this.careBeacon) { this.scene.remove(this.careBeacon); disposeObject(this.careBeacon); }
    this.careBeacon = null;
    this.viewScene.clear();
    disposeObject(this.viewRoot);
    this.viewRoot.clear();
    this.viewWeapon = null;
    this.viewMechanism = undefined;
    this.viewWeaponType = null;
  }
}
