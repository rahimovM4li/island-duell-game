import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { WeaponType } from '@shared/constants';
import { islandMaterial } from './art-direction';

const smooth = (a: number, b: number, t: number): number => {
  const k = THREE.MathUtils.clamp((t - a) / (b - a), 0, 1);
  return k * k * (3 - 2 * k);
};

/** A fast impulse and a longer recovery, with no discontinuity on completion. */
export function weaponRecoil(progress: number): number {
  const t = THREE.MathUtils.clamp(progress, 0, 1);
  return (t * (1 - t) ** 4) / (0.2 * 0.8 ** 4);
}

export function meleeEnvelope(progress: number): number {
  return progress < 0.32 ? smooth(0, 0.32, progress) : 1 - smooth(0.32, 1, progress);
}

export function reloadPose(progress: number): { magazine: number; bolt: number; reach: number; magazineHand: number; boltHand: number } {
  if (progress < 0 || progress >= 1) return { magazine: 0, bolt: 0, reach: 0, magazineHand: 0, boltHand: 0 };
  // The bolt contact blends *from* the seated magazine. Releasing the
  // magazine first sent the wrist back to the foregrip between contacts.
  const magazineHand = smooth(0.015, 0.15, progress) * (1 - smooth(0.79, 0.86, progress));
  const boltHand = smooth(0.66, 0.79, progress) * (1 - smooth(0.89, 1, progress));
  return {
    magazine: smooth(0.15, 0.34, progress) * (1 - smooth(0.48, 0.66, progress)),
    bolt: smooth(0.79, 0.83, progress) * (1 - smooth(0.85, 0.89, progress)),
    reach: Math.max(magazineHand, boltHand),
    magazineHand,
    boltHand,
  };
}

/** Resolve the moving parts once per equip. Apply the same mechanism before
 * either view's hand solver reads the magazine and charging handle sockets. */
export function bindGunMechanism(root: THREE.Object3D) {
  const magazine = root.getObjectByName('moving-magazine');
  const bolt = root.getObjectByName('moving-bolt');
  const trigger = root.getObjectByName('trigger');
  const fingers: { weights: number[]; index: number }[] = [];
  root.getObjectByName('trigger-hand')?.traverse(object => {
    const mesh = object as THREE.Mesh;
    const index = mesh.morphTargetDictionary?.pull;
    if (index !== undefined && mesh.morphTargetInfluences) fingers.push({ weights: mesh.morphTargetInfluences, index });
  });
  return (pose: ReturnType<typeof reloadPose>, recoil: number) => {
    if (magazine) {
      magazine.position.y = -pose.magazine * 0.52;
      magazine.rotation.z = -pose.magazine * 0.15;
    }
    if (bolt) bolt.position.z = pose.bolt * 0.13 + recoil * 0.055;
    if (trigger) trigger.rotation.x = 0.18 - recoil * 0.32;
    for (const finger of fingers) finger.weights[finger.index] = recoil;
  };
}

/** Detailed models shared by held weapons, world pickups and remote players. */
export function firstPersonWeapon(type: WeaponType | 'none'): THREE.Group | null {
  if (!['pistol', 'rifle', 'shotgun', 'sniper'].includes(type)) return null;
  const root = new THREE.Group();
  root.name = `view-${type}`;
  const steel = islandMaterial('steel');
  const dark = islandMaterial('dark');
  const rubber = islandMaterial('rubber');
  const wood = islandMaterial('wood');
  const brass = islandMaterial('brass');
  const glass = new THREE.MeshStandardMaterial({ color: 0x76c8c1, metalness: 0.35, roughness: 0.15, emissive: 0x173b35, emissiveIntensity: 0.3 });
  const box = (name: string, size: number[], pos: number[], mat: THREE.Material, parent: THREE.Object3D = root): THREE.Mesh => {
    const mesh = new THREE.Mesh(new RoundedBoxGeometry(size[0], size[1], size[2], 2, Math.min(...size) * 0.13), mat);
    mesh.name = name;
    mesh.position.set(pos[0], pos[1], pos[2]);
    parent.add(mesh);
    return mesh;
  };
  const tube = (name: string, radius: number, length: number, pos: number[], mat: THREE.Material): THREE.Mesh => {
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, length, 12), mat);
    mesh.name = name;
    mesh.rotation.x = Math.PI / 2;
    mesh.position.set(pos[0], pos[1], pos[2]);
    root.add(mesh);
    return mesh;
  };
  const magazine = new THREE.Group();
  magazine.name = 'moving-magazine';
  const bolt = new THREE.Group();
  bolt.name = 'moving-bolt';
  root.add(magazine, bolt);
  const socket = (parent: THREE.Object3D, name: string, x: number, y: number, z: number): void => {
    const anchor = new THREE.Object3D();
    anchor.name = name;
    anchor.position.set(x, y, z);
    parent.add(anchor);
  };
  if (type === 'pistol') {
    socket(root, 'weapon-primary-grip', 0, -0.21, 0.04);
    socket(root, 'weapon-support-grip', -0.082, -0.243, 0.05);
    socket(magazine, 'weapon-magazine-grip', -0.06, -0.25, 0.025);
    socket(bolt, 'weapon-bolt-grip', -0.09, 0.065, -0.04);
    box('frame', [0.15, 0.1, 0.5], [0, -0.045, -0.15], dark);
    box('slide', [0.16, 0.15, 0.53], [0, 0.065, -0.15], steel, bolt);
    box('grip', [0.102, 0.27, 0.139], [0, -0.2, 0.035], rubber).rotation.x = -0.18;
    box('magazine-body', [0.082, 0.21, 0.09], [0, -0.23, 0.04], dark, magazine).rotation.x = -0.18;
    box('magazine-base', [0.112, 0.035, 0.15], [0, -0.345, 0.06], steel, magazine);
    box('front-sight', [0.026, 0.036, 0.04], [0, 0.154, -0.36], brass, bolt);
    for (const x of [-0.047, 0.047]) box('rear-sight', [0.022, 0.046, 0.03], [x, 0.159, 0.08], dark, bolt);
    for (let i = 0; i < 5; i++) box('slide-serration', [0.166, 0.095, 0.01], [0, 0.065, -0.02 + i * 0.024], dark, bolt);
    tube('muzzle', 0.04, 0.04, [0, 0.045, -0.425], dark);
  } else {
    const sniper = type === 'sniper', shotgun = type === 'shotgun';
    socket(root, 'weapon-primary-grip', 0, -0.21, 0.04);
    socket(root, 'weapon-support-grip', 0, -0.025, sniper ? -0.68 : -0.61);
    socket(magazine, 'weapon-magazine-grip', shotgun ? -0.028 : -0.055,
      shotgun ? -0.065 : sniper ? -0.19 : -0.26, shotgun ? -0.17 : -0.21);
    socket(bolt, 'weapon-bolt-grip', -0.12, 0.075, 0.01);
    box('receiver', [0.16, 0.19, 0.62], [0, 0.01, -0.14], steel);
    // Narrow the wrist of the stock behind the receiver so the thumb
    // clears its underside. The cheek rest starts behind the grip.
    const stockMaterial = shotgun ? wood : rubber;
    box('stock', [0.086, 0.092, 0.51], [0, -0.012, 0.415], stockMaterial);
    box('stock-collar', [0.11, 0.12, 0.052], [0, -0.012, 0.19], steel);
    box('cheek-rest', [0.125, 0.146, 0.31], [0, -0.028, 0.505], stockMaterial);
    box('stock-heel', [0.112, 0.11, 0.16], [0, -0.117, 0.58], stockMaterial);
    box('butt-pad', [0.16, 0.25, 0.055], [0, -0.05, 0.67], rubber);
    box('grip', [0.098, 0.28, 0.135], [0, -0.20, 0.04], rubber).rotation.x = -0.23;
    const barrelLength = sniper ? 1.0 : 0.7;
    tube('barrel', shotgun ? 0.045 : 0.027, barrelLength, [0, 0.04, -0.74 - barrelLength * 0.22], steel);
    tube('muzzle', shotgun ? 0.052 : 0.041, 0.09, [0, 0.04, -0.74 - barrelLength * 0.72], dark);
    box('handguard', [0.13, 0.11, 0.48], [0, -0.02, -0.62], shotgun ? wood : rubber);
    for (let i = 0; i < 7; i++) box('handguard-rib', [0.137, 0.117, 0.018], [0, -0.02, -0.8 + i * 0.06], dark);
    box('ejection-port', [0.008, 0.075, 0.18], [0.081, 0.04, -0.12], dark);
    // Left-side charging handle is reachable by the support hand during reload.
    box('bolt-handle', [0.15, 0.027, 0.035], [-0.12, 0.075, 0.01], steel, bolt);
    if (shotgun) {
      tube('tube-magazine', 0.035, 0.85, [0, -0.055, -0.78], dark);
      box('loading-shell', [0.048, 0.05, 0.11], [0, -0.055, -0.17], brass, magazine);
    } else {
      box('magazine-body', [0.105, sniper ? 0.16 : 0.3, 0.19], [0, sniper ? -0.16 : -0.24, -0.21], dark, magazine);
      for (let i = 0; i < (sniper ? 2 : 3); i++) box('magazine-rib', [0.115, 0.025, 0.19], [0, -0.16 - i * 0.055, -0.21], steel, magazine);
    }
    for (let i = 0; i < 11; i++) box('rail-tooth', [0.08, 0.032, 0.024], [0, 0.116, -0.42 + i * 0.05], dark);
    if (sniper) {
      tube('scope', 0.069, 0.48, [0, 0.24, -0.14], dark);
      for (const z of [-0.36, 0.08]) {
        tube('scope-ring', 0.085, 0.065, [0, 0.24, z], steel);
        tube('scope-glass', 0.065, 0.005, [0, 0.24, z + (z > 0 ? 0.035 : -0.035)], glass);
      }
      for (const z of [-0.24, -0.02]) box('scope-mount', [0.08, 0.14, 0.05], [0, 0.17, z], dark);
    } else {
      // Leave a real notch around the reticle while aiming. A solid center
      // post previously covered it in ADS and hid targets behind the sight.
      for (const z of [-0.65, 0.08]) {
        const base = z < 0 ? 0.03 : 0.10;
        box('sight-mount', [0.112, 0.14 - base, 0.05], [0, (base + 0.14) / 2, z], dark);
        for (const x of [-0.044, 0.044]) {
          box('iron-sight', [0.018, 0.062, 0.032], [x, 0.16, z], dark);
        }
      }
      box('sight-dot', [0.013, 0.013, 0.006], [0.044, 0.18, -0.633], brass);
    }
  }
  box('trigger', [0.022, 0.057, 0.018], [0, -0.108, -0.057], dark).rotation.x = 0.18;
  box('trigger-guard', [0.045, 0.08, 0.025], [0, -0.12, -0.105], dark);
  box('trigger-guard-base', [0.055, 0.025, 0.14], [0, -0.16, -0.045], dark);
  root.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = true; });
  return root;
}
