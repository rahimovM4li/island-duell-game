import * as THREE from 'three';
import { TwoBoneIK } from './two-bone-ik';
import { reloadPose } from './first-person-weapon';
import type { FootGroundSampler } from './soldier-locomotion';

const PALM = new THREE.Vector3(0, 0.085, -0.018);
const UP = new THREE.Vector3(0, 1, 0);
const basis = (x: number[], y: number[], z: number[]) => new THREE.Quaternion().setFromRotationMatrix(
  new THREE.Matrix4().makeBasis(new THREE.Vector3(...x as [number, number, number]),
    new THREE.Vector3(...y as [number, number, number]), new THREE.Vector3(...z as [number, number, number])));
// Bone +Y points from wrist to knuckles, -Z points into the curled fingers.
// The trigger wrist approaches the grip from below, the support wrist from
// behind and to the left. Pointing both hands straight down the barrel bent
// the trigger wrist almost 90 degrees even when its palm hit the socket.
const TRIGGER_HAND = basis([0, -1, 0], [0, 0, -1], [1, 0, 0]);
const SUPPORT_HAND = basis([-1, 0, 0], [0, 0, -1], [0, -1, 0])
  .premultiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0.18, -0.6, 0, 'YXZ')));
const PISTOL_SUPPORT = basis([0, 1, 0], [0, 0, -1], [-1, 0, 0])
  .premultiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0.35, -0.35, 0, 'YXZ')));
const MAGAZINE_HAND = basis([0, Math.SQRT1_2, -Math.SQRT1_2], [0, -Math.SQRT1_2, -Math.SQRT1_2], [-1, 0, 0]);
const BOLT_HAND = basis([0, -1, 0], [0, 0, -1], [1, 0, 0])
  .premultiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0.9, -0.55, 0, 'YXZ')));

export interface GunHoldState {
  pistol: boolean; aiming: number; sprinting: boolean; speed: number;
  pitch: number; reloadProgress: number; recoil: number; weight: number;
  firing?: boolean;
  stance?: 'standing' | 'crouched' | 'prone';
  baseY?: number;
}

/** One weapon frame drives both hands, including their wrist orientation. */
export class SoldierGunHold {
  private chest: THREE.Object3D;
  private chestRest: THREE.Vector3;
  private chestRestRotation: THREE.Quaternion;
  private arms: Array<[THREE.Object3D, THREE.Object3D, THREE.Object3D]>;
  private solvers: TwoBoneIK[];
  private pole = new THREE.Vector3();
  private position = new THREE.Vector3();
  private rotation = new THREE.Quaternion();
  private sprint = 0;
  private fireHold = 0;
  private pitch = 0;
  private initialized = false;
  private forearmDirection = new THREE.Vector3();
  private handDirection = new THREE.Vector3();
  private jointPoint = new THREE.Vector3();
  private palmOffset = new THREE.Vector3();
  private wrist = new THREE.Vector3();
  private handCorrection = new THREE.Quaternion();
  private limitedCorrection = new THREE.Quaternion();
  constructor(private root: THREE.Object3D, private sampleGround?: FootGroundSampler) {
    root.updateMatrixWorld(true);
    this.chest = root.getObjectByName('DEF-Chest')!;
    this.chestRest = root.worldToLocal(this.chest.getWorldPosition(new THREE.Vector3()));
    this.chestRestRotation = root.getWorldQuaternion(new THREE.Quaternion()).invert()
      .multiply(this.chest.getWorldQuaternion(new THREE.Quaternion()));
    this.arms = ['L', 'R'].map(suffix => ['arm', 'lowerarm', 'hand'].map(name =>
      root.getObjectByName(`DEF-${name}${suffix}`)!) as [THREE.Object3D, THREE.Object3D, THREE.Object3D]);
    this.solvers = this.arms.map(([arm, forearm, hand]) => new TwoBoneIK(arm, forearm, hand));
  }
  reset() { this.initialized = false; this.sprint = this.fireHold = this.pitch = 0; }
  update(dt: number, weapon: THREE.Object3D, state: GunHoldState) {
    const primary = weapon.getObjectByName('weapon-primary-grip');
    const support = weapon.getObjectByName('weapon-support-grip');
    if (!primary || !support || state.weight < 0.001) return false;
    const root = this.root;
    root.updateMatrixWorld(true);
    const prone = state.stance === 'prone';
    // The actor uses YXZ. Read yaw directly, even at the prone singularity.
    // Stance pitch and lateral lean move the shoulders, never the aim ray.
    const actorRotation = new THREE.Quaternion().setFromAxisAngle(UP, root.rotation.y);
    if (root.parent) actorRotation.premultiply(root.parent.getWorldQuaternion(new THREE.Quaternion()));
    const inverseActor = actorRotation.clone().invert();
    const rootPosition = root.getWorldPosition(new THREE.Vector3());
    const shoulders = this.arms.map(([arm]) => arm.getWorldPosition(new THREE.Vector3())
      .sub(rootPosition).applyQuaternion(inverseActor));
    const aimPivot = shoulders[0].clone().add(shoulders[1]).multiplyScalar(0.5);
    const chestDelta = this.chest.getWorldPosition(new THREE.Vector3()).sub(rootPosition)
      .applyQuaternion(inverseActor).sub(this.chestRest);
    const chestRotation = inverseActor.clone().multiply(this.chest.getWorldQuaternion(new THREE.Quaternion()))
      .multiply(this.chestRestRotation.clone().invert());
    // Keep the muzzle raised through the interval between automatic shots.
    this.fireHold = state.firing ? 0.1 : Math.max(0, this.fireHold - dt);
    const firing = this.fireHold > 0 && state.reloadProgress < 0;
    this.sprint = THREE.MathUtils.damp(this.sprint, state.sprinting && !firing && state.speed > 1 && state.aiming < 0.5 ? 1 : 0, 9, dt);
    const aim = state.aiming;
    const triggerHand = TRIGGER_HAND.clone().premultiply(new THREE.Quaternion().setFromEuler(
      new THREE.Euler(THREE.MathUtils.lerp(0.35, 0.75, aim), state.pistol ? 0.35 : 0.65, 0, 'YXZ')));
    // Compact low-ready carry; the arms absorb chest sway, with a higher
    // shouldered pose on aim and a lower muzzle during sprint.
    const desiredPosition = new THREE.Vector3(
      state.pistol ? 0.045 : 0.16,
      THREE.MathUtils.lerp(state.pistol ? 1.23 : 1.30, 1.43, aim) - this.sprint * 0.08,
      THREE.MathUtils.lerp(state.pistol ? -0.40 : -0.34, state.pistol ? -0.49 : -0.35, aim),
    ).addScaledVector(chestDelta, state.stance === 'crouched' ? 1 : THREE.MathUtils.lerp(0.65, 0.25, aim));
    if (prone) desiredPosition.copy(aimPivot).add(new THREE.Vector3(state.pistol ? 0.04 : 0.13, 0.02, state.pistol ? -0.39 : -0.31));
    const reload = reloadPose(state.reloadProgress);
    // Blend the common weapon frame during equip. Crossfading the two
    // solved arms independently tears the support palm off the foregrip.
    const equip = prone ? 0 : 1 - state.weight;
    desiredPosition.y -= equip * 0.16;
    const carryPitch = (prone ? 0 : -(1 - aim) * (0.22 + this.sprint * 0.28))
      - reload.reach * 0.12 - equip * 0.30;
    const desiredRotation = new THREE.Quaternion().slerp(chestRotation, prone ? 0 : (1 - aim) * 0.22)
      .multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(carryPitch, this.sprint * -0.10, -reload.reach * 0.20, 'YXZ')));
    if (firing) desiredRotation.identity();
    const blend = 1 - Math.exp(-dt * 18);
    const alignment = firing ? 1 - Math.exp(-dt * 72) : blend;
    this.position.lerp(desiredPosition, this.initialized ? blend : 1);
    this.rotation.slerp(desiredRotation, this.initialized ? alignment : 1);
    this.pitch = THREE.MathUtils.lerp(this.pitch, state.pitch, this.initialized ? alignment : 1);
    this.initialized = true;
    // Aim is an additive shoulder rotation of the complete hold. Rotating
    // only the weapon at a fixed trigger point folded the wrist by ~80°.
    const weaponScale = weapon.getWorldScale(new THREE.Vector3());
    const primaryLocal = weapon.worldToLocal(primary.getWorldPosition(new THREE.Vector3()));
    let elevation = this.pitch;
    if (prone && state.baseY !== undefined && elevation < 0) {
      // Limit the shoulder arc only where the actual muzzle meets terrain.
      // A ledge with empty space below still permits a steep downward shot.
      const muzzle = weapon.getObjectByName('muzzle');
      if (muzzle) {
        const tip = weapon.worldToLocal(muzzle.getWorldPosition(this.jointPoint))
          .sub(primaryLocal).multiply(weaponScale).applyQuaternion(this.rotation)
          .add(this.position).sub(aimPivot);
        const radius = Math.hypot(tip.y, tip.z);
        const neutral = Math.atan2(tip.y, -tip.z);
        tip.z = -radius * Math.cos(neutral + elevation);
        tip.add(aimPivot).applyQuaternion(actorRotation).add(rootPosition);
        const ground = this.sampleGround ? this.sampleGround(tip.x, tip.z, state.baseY)?.height : state.baseY - 0.10;
        if (ground !== undefined && radius > 0.001) {
          const height = ground + 0.045 - rootPosition.y - aimPivot.y;
          elevation = Math.max(elevation, Math.asin(THREE.MathUtils.clamp(height / radius, -1, 1)) - neutral);
        }
      }
    }
    const aimRotation = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), elevation);
    // Recoil is already a shaped impulse; applying it after carry damping
    // preserves the fast attack and lets the elbows absorb the kick.
    const worldRotation = actorRotation.clone().multiply(aimRotation).multiply(this.rotation)
      .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), state.recoil));
    const supportLocal = weapon.worldToLocal(support.getWorldPosition(new THREE.Vector3()));
    const supportHand = (state.pistol ? PISTOL_SUPPORT : SUPPORT_HAND).clone();
    // Position and wrist orientation follow the same action target. The
    // foregrip pose cannot grip an upright magazine or a charging handle.
    for (const [name, weight, orientation] of [
      ['weapon-magazine-grip', reload.magazineHand, MAGAZINE_HAND],
      ['weapon-bolt-grip', reload.boltHand, BOLT_HAND],
    ] as const) {
      const socket = weapon.getObjectByName(name);
      if (!socket || weight <= 0) continue;
      supportLocal.lerp(weapon.worldToLocal(socket.getWorldPosition(new THREE.Vector3())), weight);
      supportHand.slerp(orientation, weight);
    }
    const aimedPosition = this.position.clone().sub(aimPivot).applyQuaternion(aimRotation).add(aimPivot);
    // Looking down needs space in front of the vest. A rigid shoulder arc
    // alone would carry the trigger behind the chest and the elbow behind
    // the back, despite mathematically perfect wrist alignment.
    if (!prone) aimedPosition.z = Math.min(aimedPosition.z, aimPivot.z - 0.26);
    const primaryWorld = aimedPosition.applyQuaternion(actorRotation).add(rootPosition)
      .add(new THREE.Vector3(0, 0, Math.abs(state.recoil) * 0.22).applyQuaternion(worldRotation));
    // Keep the shared weapon inside BOTH arms' reach. Clamping an individual
    // IK chain leaves its palm floating beside a long rifle's foregrip.
    const reachConstraints = this.arms.map(([arm, , hand], index) => {
      const shoulder = arm.getWorldPosition(new THREE.Vector3());
      const orientation = worldRotation.clone().multiply(index === 1 ? triggerHand : supportHand);
      const offset = PALM.clone().multiply(hand.getWorldScale(new THREE.Vector3())).applyQuaternion(orientation).negate();
      if (index === 0) offset.add(supportLocal.clone().sub(primaryLocal).multiply(weaponScale).applyQuaternion(worldRotation));
      // Leave a small amount of flexion without forcing the support elbow
      // sideways. Its forearm approaches the foregrip in front of the vest.
      const { upperLength, lowerLength } = this.solvers[index];
      const reach = upperLength + lowerLength - 0.045;
      return { center: shoulder.sub(offset), reach };
    });
    for (let pass = 0; pass < 6; pass++) {
      let adjusted = false;
      for (const { center, reach } of reachConstraints) {
        const offset = this.jointPoint.copy(primaryWorld).sub(center);
        if (offset.lengthSq() > reach * reach + 1e-10) {
          primaryWorld.copy(center).add(offset.setLength(reach));
          adjusted = true;
        }
      }
      if (!adjusted) break;
    }
    const placeHand = (index: number, palmWorld: THREE.Vector3, handBasis: THREE.Quaternion) => {
      const [arm, forearm, hand] = this.arms[index];
      const handWorld = worldRotation.clone().multiply(handBasis);
      const handScale = hand.getWorldScale(new THREE.Vector3());
      if (arm.userData.armRestQuaternion) arm.quaternion.copy(arm.userData.armRestQuaternion);
      if (forearm.userData.armRestQuaternion) forearm.quaternion.copy(forearm.userData.armRestQuaternion);
      arm.updateWorldMatrix(true, true);
      // Relaxed elbows point down, with a little lateral clearance. The
      // support elbow is allowed in front of the chest, as in a real hold.
      // The trigger elbow rests beside the body in prone. A mostly downward
      // pole drove its sleeve through the floor when the chest was lowered.
      // Brace outside the torso without pushing sleeves below the low chest.
      if (prone) this.pole.set(index === 0 ? -0.95 : 0.95, -0.55, 0.12);
      else this.pole.set(index === 0 ? -0.35 : 0.3, -1, 0.04);
      const elbowPitch = elevation < 0 ? elevation * (1 - THREE.MathUtils.smoothstep(-elevation, 0.15, 0.9)) : elevation;
      this.pole.applyAxisAngle(new THREE.Vector3(1, 0, 0), elbowPitch).applyQuaternion(actorRotation);
      // Socket orientation is a preference, bounded by the wrist's flexion.
      // Recompute the wrist from the fixed palm after each correction, so
      // relaxing an extreme aim/reload pose cannot detach the hand.
      for (let pass = 0; pass < 6; pass++) {
        this.wrist.copy(palmWorld).sub(this.palmOffset.copy(PALM).multiply(handScale).applyQuaternion(handWorld));
        this.solvers[index].solve(this.wrist, this.pole, true);
        hand.getWorldPosition(this.forearmDirection).sub(forearm.getWorldPosition(this.jointPoint)).normalize();
        this.handDirection.set(0, 1, 0).applyQuaternion(handWorld);
        const angle = this.handDirection.angleTo(this.forearmDirection);
        if (angle < 0.70 || pass === 5) break;
        this.handCorrection.setFromUnitVectors(this.handDirection, this.forearmDirection);
        handWorld.premultiply(this.limitedCorrection.identity().slerp(this.handCorrection, (angle - 0.68) / angle));
      }
      const local = hand.parent!.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(handWorld);
      hand.quaternion.copy(local);
      hand.updateWorldMatrix(false, true);
    };
    placeHand(1, primaryWorld, triggerHand);
    const rightPalm = this.arms[1][2].localToWorld(PALM.clone());
    const origin = rightPalm.clone().sub(primaryLocal.clone().multiply(weaponScale).applyQuaternion(worldRotation));
    const leftTarget = origin.clone().add(supportLocal.multiply(weaponScale).applyQuaternion(worldRotation));
    placeHand(0, leftTarget, supportHand);
    // Preserve the existing socket hierarchy while imposing the common
    // weapon transform after both arm chains have been solved.
    weapon.position.copy(weapon.parent!.worldToLocal(origin));
    weapon.quaternion.copy(weapon.parent!.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(worldRotation));
    weapon.updateMatrixWorld(true);
    return true;
  }
}
