import * as THREE from 'three';

const UP = new THREE.Vector3(0, 1, 0);
const smooth = (t: number) => { t = THREE.MathUtils.clamp(t, 0, 1); return t * t * t * (t * (t * 6 - 15) + 10); };
export type FootGroundSampler = (x: number, z: number, baseY: number) =>
  { height: number; normal: THREE.Vector3 } | null;

/** Physical step timing: distance travelled during stance equals step length. */
export function gaitTiming(speed: number, sprinting: boolean) {
  const run = THREE.MathUtils.smoothstep(speed, 2.3, 4.6);
  // Cycles per second, each containing TWO steps. Avoid a rapid marching gait.
  const frequency = THREE.MathUtils.lerp(0.85, sprinting ? 2.55 : 2.25, Math.min(1, speed / (sprinting ? 9 : 6.3)));
  const stance = THREE.MathUtils.lerp(0.62, sprinting ? 0.28 : 0.32, run);
  return { run, frequency, stance, reach: Math.min(0.62, speed * stance / frequency / 2) };
}

// Contact, weight acceptance, passing and push-off have different durations.
// A sinusoidal bob alone makes the pelvis travel like a mechanical crank.
function bodyHeight(phase: number, run: number) {
  const keys = [[0, 0, 0], [0.18, -0.025, -0.045], [0.52, 0.014, 0.014],
    [0.78, 0.028, 0.050], [1, 0, 0]];
  const t = (phase * 2) % 1;
  const i = keys.findIndex((key, index) => index > 0 && t <= key[0]);
  const a = keys[i - 1], b = keys[i];
  return THREE.MathUtils.lerp(THREE.MathUtils.lerp(a[1], a[2], run),
    THREE.MathUtils.lerp(b[1], b[2], run), smooth((t - a[0]) / (b[0] - a[0])));
}

type Leg = {
  thigh: THREE.Object3D; shin: THREE.Object3D; foot: THREE.Object3D;
  restThigh: THREE.Quaternion; restShin: THREE.Quaternion; restFootWorld: THREE.Quaternion;
  restAnkle: THREE.Vector3; upper: number; lower: number;
  anchor: THREE.Vector3; liftOff: THREE.Vector3; wasStance: boolean;
  lastTarget: THREE.Vector3; settling: number; settleFrom: THREE.Vector3;
  landing: THREE.Vector3;
  rotation: THREE.Quaternion; plantRotation: THREE.Quaternion; swingRotation: THREE.Quaternion;
  settleRotation: THREE.Quaternion;
  resumeFrom: THREE.Vector3; resumeRotation: THREE.Quaternion;
  swingStart: number;
  plantForward: THREE.Vector3; plantNormal: THREE.Vector3;
  contactPoint: THREE.Vector3; contactOffset: THREE.Vector3; contactKind: string;
};

/** Aim a bone in world space without overwriting the imported bone roll. */
function pointBone(bone: THREE.Object3D, child: THREE.Object3D, target: THREE.Vector3) {
  const origin = bone.getWorldPosition(new THREE.Vector3());
  const from = child.getWorldPosition(new THREE.Vector3()).sub(origin).normalize();
  const to = target.clone().sub(origin).normalize();
  const delta = new THREE.Quaternion().setFromUnitVectors(from, to);
  const parent = bone.parent!.getWorldQuaternion(new THREE.Quaternion());
  bone.quaternion.premultiply(parent.clone().invert().multiply(delta).multiply(parent));
  bone.updateMatrixWorld(true);
}

/** Keep running elbows down and behind the torso instead of letting CCD flare them out. */
export function poseRunningArm(root: THREE.Object3D, arm: THREE.Object3D,
  forearm: THREE.Object3D, hand: THREE.Object3D, localTarget: THREE.Vector3, side: number, weight: number) {
  if (weight < 0.001) return;
  root.updateMatrixWorld(true);
  const beforeArm = arm.quaternion.clone();
  const beforeForearm = forearm.quaternion.clone();
  if (arm.userData.armRestQuaternion) arm.quaternion.copy(arm.userData.armRestQuaternion);
  if (forearm.userData.armRestQuaternion) forearm.quaternion.copy(forearm.userData.armRestQuaternion);
  root.updateMatrixWorld(true);
  const shoulder = arm.getWorldPosition(new THREE.Vector3());
  const elbow = forearm.getWorldPosition(new THREE.Vector3());
  const wrist = hand.getWorldPosition(new THREE.Vector3());
  const upper = shoulder.distanceTo(elbow), lower = elbow.distanceTo(wrist);
  const target = root.localToWorld(localTarget.clone());
  const axis = target.clone().sub(shoulder);
  const distance = THREE.MathUtils.clamp(axis.length(), Math.abs(upper - lower) + 0.001, upper + lower - 0.003);
  axis.normalize();
  const pole = new THREE.Vector3(side * 0.12, -1, 0.28).transformDirection(root.matrixWorld);
  pole.addScaledVector(axis, -pole.dot(axis)).normalize();
  const along = (upper * upper - lower * lower + distance * distance) / (2 * distance);
  const bend = Math.sqrt(Math.max(0, upper * upper - along * along));
  pointBone(arm, forearm, shoulder.clone().addScaledVector(axis, along).addScaledVector(pole, bend));
  pointBone(forearm, hand, shoulder.clone().addScaledVector(axis, distance));
  const solvedArm = arm.quaternion.clone(), solvedForearm = forearm.quaternion.clone();
  arm.quaternion.slerpQuaternions(beforeArm, solvedArm, weight);
  forearm.quaternion.slerpQuaternions(beforeForearm, solvedForearm, weight);
}

/** Two-bone IK with an explicit forward knee pole; both knees bend anatomically. */
function solveLeg(leg: Leg, target: THREE.Vector3, forward: THREE.Vector3, footRotation: THREE.Quaternion) {
  leg.thigh.quaternion.copy(leg.restThigh);
  leg.shin.quaternion.copy(leg.restShin);
  leg.thigh.updateMatrixWorld(true);
  const hip = leg.thigh.getWorldPosition(new THREE.Vector3());
  const axis = target.clone().sub(hip);
  const distance = THREE.MathUtils.clamp(axis.length(), 0.12, leg.upper + leg.lower - 0.002);
  axis.normalize();
  const pole = forward.clone().addScaledVector(axis, -forward.dot(axis)).normalize();
  const along = (leg.upper ** 2 - leg.lower ** 2 + distance ** 2) / (2 * distance);
  const bend = Math.sqrt(Math.max(0, leg.upper ** 2 - along ** 2));
  const knee = hip.clone().addScaledVector(axis, along).addScaledVector(pole, bend);
  const reachable = hip.clone().addScaledVector(axis, distance);
  pointBone(leg.thigh, leg.shin, knee);
  pointBone(leg.shin, leg.foot, reachable);
  leg.foot.quaternion.copy(leg.foot.parent!.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(footRotation));
  leg.foot.updateMatrixWorld(true);
}

/** Visual only: the network root/capsule is never moved by the foot solver. */
export class SoldierLocomotion {
  private legs: Leg[];
  private phase = 0;
  private speed = 0;
  private sprintBlend = 0;
  private active = false;
  private stopped = true;
  private resumeBlend = 1;
  private lastRoot = new THREE.Vector3();
  private direction = new THREE.Vector3(0, 0, -1);
  private previousVelocity = new THREE.Vector3();
  private acceleration = new THREE.Vector3();
  private lean = new THREE.Vector2();
  private upperBodyTwist = 0;
  private armWave = 0;
  private bodyBones: Array<{ bone: THREE.Object3D; rest: THREE.Quaternion; position: THREE.Vector3; weight: number }> = [];
  constructor(private root: THREE.Object3D, bones: Array<[THREE.Object3D, THREE.Object3D, THREE.Object3D]>,
    private sampleGround?: FootGroundSampler) {
    root.updateMatrixWorld(true);
    this.legs = bones.map(([thigh, shin, foot]) => ({
      thigh, shin, foot, restThigh: thigh.quaternion.clone(), restShin: shin.quaternion.clone(),
      restFootWorld: foot.getWorldQuaternion(new THREE.Quaternion()),
      restAnkle: root.worldToLocal(foot.getWorldPosition(new THREE.Vector3())),
      upper: thigh.getWorldPosition(new THREE.Vector3()).distanceTo(shin.getWorldPosition(new THREE.Vector3())),
      lower: shin.getWorldPosition(new THREE.Vector3()).distanceTo(foot.getWorldPosition(new THREE.Vector3())),
      anchor: new THREE.Vector3(), liftOff: new THREE.Vector3(), wasStance: false,
      lastTarget: new THREE.Vector3(), settling: -1, settleFrom: new THREE.Vector3(),
      landing: new THREE.Vector3(),
      rotation: foot.getWorldQuaternion(new THREE.Quaternion()),
      plantRotation: foot.getWorldQuaternion(new THREE.Quaternion()),
      swingRotation: foot.getWorldQuaternion(new THREE.Quaternion()),
      settleRotation: foot.getWorldQuaternion(new THREE.Quaternion()),
      resumeFrom: new THREE.Vector3(), resumeRotation: new THREE.Quaternion(),
      swingStart: 0,
      plantForward: new THREE.Vector3(0, 0, -1), plantNormal: UP.clone(),
      contactPoint: new THREE.Vector3(), contactOffset: new THREE.Vector3(), contactKind: 'none',
    }));
    for (const [name, weight] of [['DEF-pelvis', 1], ['DEF-spine', -0.45], ['DEF-Chest', -0.35]] as const) {
      const bone = root.getObjectByName(name);
      if (bone) this.bodyBones.push({ bone, rest: bone.quaternion.clone(), position: bone.position.clone(), weight });
    }
  }

  reset() {
    this.active = false;
    for (const { bone, rest, position } of this.bodyBones) { bone.quaternion.copy(rest); bone.position.copy(position); }
  }

  reviewState() { return { active: this.active, speed: this.speed, phase: this.phase }; }

  reviewContacts() {
    return this.legs.map(leg => ({ kind: leg.contactKind, expected: leg.contactPoint.clone(),
      actual: leg.foot.localToWorld(leg.contactOffset.clone()) }));
  }

  update(dt: number, baseY: number, velocity: THREE.Vector3, sprinting: boolean) {
    const root = this.root;
    const yaw = new THREE.Quaternion().setFromAxisAngle(UP, root.rotation.y);
    const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(yaw);
    const rootPosition = new THREE.Vector3(root.position.x, baseY, root.position.z);
    const displacement = rootPosition.clone().sub(this.lastRoot).setY(0);
    const reset = !this.active || displacement.length() > 1.5;
    // Match the interpolated actor on screen, not the newer network snapshot.
    const travel = !reset && dt > 0 ? displacement.divideScalar(dt) : velocity;
    const rawSpeed = Math.min(12, travel.length());
    const resuming = !reset && this.stopped && rawSpeed >= 0.12;
    if (resuming) {
      this.resumeBlend = 0;
      for (const leg of this.legs) { leg.resumeFrom.copy(leg.lastTarget); leg.resumeRotation.copy(leg.rotation); }
    }
    this.resumeBlend = rawSpeed < 0.12 || reset ? 1 : Math.min(1, this.resumeBlend + dt / 0.08);
    if (reset) this.previousVelocity.copy(travel);
    const acceleration = travel.clone().sub(this.previousVelocity).divideScalar(Math.max(dt, 0.001)).clampLength(0, 20);
    this.acceleration.lerp(acceleration, 1 - Math.exp(-dt * 8));
    this.previousVelocity.copy(travel);
    this.speed = THREE.MathUtils.damp(this.speed, rawSpeed, 12, dt);
    if (rawSpeed > 0.1) {
      const desired = Math.atan2(travel.x, -travel.z);
      const current = Math.atan2(this.direction.x, -this.direction.z);
      const difference = Math.atan2(Math.sin(desired - current), Math.cos(desired - current));
      const heading = this.active ? current + difference * (1 - Math.exp(-dt * 14)) : desired;
      this.direction.set(Math.sin(heading), 0, -Math.cos(heading));
    }
    this.sprintBlend = THREE.MathUtils.damp(this.sprintBlend, sprinting ? 1 : 0, 10, dt);
    const timing = gaitTiming(this.speed, false);
    const sprint = gaitTiming(this.speed, true);
    timing.frequency = THREE.MathUtils.lerp(timing.frequency, sprint.frequency, this.sprintBlend);
    timing.stance = THREE.MathUtils.lerp(timing.stance, sprint.stance, this.sprintBlend);
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(yaw);
    const lateral = THREE.MathUtils.smoothstep(Math.abs(this.direction.dot(right)), 0.35, 0.95);
    // A lateral shuffle has a wider base, shorter contact and low clearance.
    // The camera/torso can keep facing the opponent while the feet travel sideways.
    timing.frequency = THREE.MathUtils.lerp(timing.frequency, 2.4 + this.speed * 0.17, lateral);
    timing.stance = THREE.MathUtils.lerp(timing.stance, 0.26, lateral);
    timing.reach = Math.min(0.62, this.speed * timing.stance / timing.frequency / 2);
    const moving = THREE.MathUtils.smoothstep(this.speed, 0.12, 0.8);
    if (resuming) {
      // The foot behind the body recovers first; the leading foot supports
      // the restart. Reusing an unrelated pre-stop phase causes a long snap.
      this.phase = this.legs[0].lastTarget.clone().sub(this.legs[1].lastTarget).dot(this.direction) < 0 ? 0.5 : 0;
    }
    this.phase = (this.phase + dt * timing.frequency * moving) % 1;
    // Lower the pelvis slightly to leave the knees room to absorb each landing.
    // Running has a short flight phase; walking keeps one foot planted.
    const cycle = this.phase * Math.PI * 2;
    const forwardAmount = this.direction.dot(forward);
    const desiredPitch = -forwardAmount * moving * (0.025 + timing.run * 0.065)
      - this.acceleration.dot(forward) * 0.003;
    const desiredRoll = -this.acceleration.dot(right) * 0.004;
    this.lean.x = THREE.MathUtils.damp(this.lean.x, desiredPitch, 9, dt);
    this.lean.y = THREE.MathUtils.damp(this.lean.y, desiredRoll, 9, dt);
    root.position.y = baseY - 0.10 - moving * (0.018 + timing.reach ** 2 * 0.28 + lateral * 0.025)
      + bodyHeight(this.phase, timing.run) * moving * (1 - lateral * 0.7);
    // Lean in the character's facing frame, regardless of its world yaw.
    root.rotation.set(this.lean.x, root.rotation.y, root.rotation.z * 0.25 + this.lean.y, 'YXZ');
    // Pelvis leads the step, spine counter-rotates to steady the shoulders.
    this.upperBodyTwist = THREE.MathUtils.damp(this.upperBodyTwist,
      Math.sin(cycle) * moving * (0.075 + timing.run * 0.045) * (1 - lateral * 0.7), 24, dt);
    const transfer = Math.sin(cycle - 0.25) * moving * (1 - lateral * 0.8);
    for (const { bone, rest, position, weight } of this.bodyBones) {
      bone.quaternion.copy(rest);
      bone.position.copy(position);
      root.updateMatrixWorld(true);
      const parent = bone.parent!.getWorldQuaternion(new THREE.Quaternion());
      const twist = new THREE.Quaternion().setFromAxisAngle(UP, this.upperBodyTwist * weight);
      twist.multiply(new THREE.Quaternion().setFromAxisAngle(forward, transfer * 0.035 * weight));
      bone.quaternion.premultiply(parent.clone().invert().multiply(twist).multiply(parent));
      if (weight === 1) {
        // Move the body's mass over the support leg, with the chest counterbalancing.
        const shift = right.clone().multiplyScalar(-transfer * (0.034 - timing.run * 0.012));
        shift.applyQuaternion(parent.clone().invert()).divide(bone.parent!.getWorldScale(new THREE.Vector3()));
        bone.position.add(shift);
      }
    }
    root.updateMatrixWorld(true);
    const solutions: Array<{ leg: Leg; target: THREE.Vector3; rotation: THREE.Quaternion }> = [];
    for (const [index, leg] of this.legs.entries()) {
      const phase = (this.phase + index * 0.5) % 1;
      const stance = phase < timing.stance;
      const rest = leg.restAnkle.clone().applyQuaternion(yaw).add(rootPosition);
      rest.addScaledVector(this.direction, timing.run * moving * 0.085 * (1 - lateral));
      rest.addScaledVector(right, Math.sign(leg.restAnkle.x) * lateral * moving * 0.10);
      rest.y -= 0.10;
      const ground = this.sampleGround?.(rest.x, rest.z, baseY);
      if (ground) rest.y = ground.height + leg.restAnkle.y;
      const landing = rest.clone().addScaledVector(this.direction, timing.reach);
      const desiredRotation = yaw.clone().multiply(leg.restFootWorld);
      if (ground) desiredRotation.premultiply(new THREE.Quaternion().setFromUnitVectors(UP, ground.normal));
      if (reset) {
        leg.anchor.copy(rest);
        leg.liftOff.copy(rest);
        leg.lastTarget.copy(rest);
        leg.landing.copy(landing);
        leg.rotation.copy(desiredRotation);
        leg.plantRotation.copy(desiredRotation);
        leg.swingRotation.copy(desiredRotation);
        leg.settling = -1;
        leg.swingStart = timing.stance;
        leg.wasStance = stance;
      }
      if (resuming) {
        leg.anchor.copy(leg.lastTarget); leg.liftOff.copy(leg.lastTarget);
        leg.landing.copy(landing); leg.plantRotation.copy(leg.rotation);
        leg.swingRotation.copy(leg.rotation); leg.wasStance = stance;
        leg.swingStart = stance ? timing.stance : phase;
      }
      if (stance && !leg.wasStance) { leg.anchor.copy(leg.landing); leg.plantRotation.copy(desiredRotation); }
      if (reset || resuming || (stance && !leg.wasStance)) {
        leg.plantNormal.copy(ground?.normal ?? UP);
        leg.plantForward.copy(forward).addScaledVector(leg.plantNormal, -forward.dot(leg.plantNormal)).normalize();
      }
      if (!stance && leg.wasStance) {
        leg.liftOff.copy(leg.lastTarget); leg.swingRotation.copy(leg.rotation); leg.swingStart = timing.stance;
      }
      // Terrain height follows the existing network foot plane; horizontal
      // contact is locked in world coordinates, including while the body turns.
      if (!this.sampleGround) leg.anchor.y = rest.y;
      const target = leg.anchor.clone();
      const footRotation = leg.plantRotation.clone();
      leg.contactKind = 'none';
      if (stance && rawSpeed >= 0.12) {
        const s = phase / timing.stance;
        const heel = 0.22 * (1 - timing.run) * (1 - smooth(s / 0.20));
        const push = (0.46 + timing.run * 0.14) * smooth((s - 0.58) / 0.42);
        const pitch = (heel - push) * moving * (1 - lateral * 0.85) * Math.max(0, forwardAmount);
        // The ankle is allowed to move: the physical heel/toe contact stays
        // planted while the boot rolls over it. Locking the ankle prevents push-off.
        leg.contactKind = pitch > 1e-8 ? 'heel' : pitch < -1e-8 ? 'toe' : 'flat';
        // Measured sole extents relative to this soldier's ankle. A pivot
        // inside the rigid boot would drive the front of the sole underground.
        const pivot = leg.anchor.clone().addScaledVector(leg.plantNormal, -leg.restAnkle.y)
          .addScaledVector(leg.plantForward, leg.contactKind === 'heel' ? -0.07 : leg.contactKind === 'toe' ? 0.272 : 0);
        const axis = new THREE.Vector3().crossVectors(leg.plantForward, leg.plantNormal).normalize();
        const roll = new THREE.Quaternion().setFromAxisAngle(axis, pitch);
        target.sub(pivot).applyQuaternion(roll).add(pivot);
        footRotation.premultiply(roll);
        leg.contactPoint.copy(pivot);
      }
      if (!stance) {
        const u = THREE.MathUtils.clamp((phase - leg.swingStart) / (1 - leg.swingStart), 0, 1);
        const future = landing.addScaledVector(this.direction, this.speed * (1 - phase) / timing.frequency);
        // Commit the landing before contact. Late input changes should not
        // pull the foot sideways just as it touches the ground.
        if (u < 0.75 || reset || leg.wasStance) {
          const landingGround = this.sampleGround?.(future.x, future.z, baseY);
          if (landingGround) future.y = landingGround.height + leg.restAnkle.y;
          leg.landing.copy(future);
        }
        // Cubic travel preserves zero world velocity at contact without the
        // quintic's high mid-swing speed and excessive forward overshoot.
        target.lerpVectors(leg.liftOff, leg.landing, u * u * (3 - 2 * u));
        footRotation.slerpQuaternions(leg.swingRotation, desiredRotation, smooth(Math.min(1, u / 0.8)));
        // Heel recovery peaks early, then the shin extends before touchdown.
        const liftPhase = u < 0.42 ? 0.5 * u / 0.42 : 0.5 + 0.5 * (u - 0.42) / 0.58;
        target.y = THREE.MathUtils.lerp(leg.liftOff.y, leg.landing.y, smooth(u)) + Math.sin(Math.PI * liftPhase) ** 2
          * THREE.MathUtils.lerp(0.095 + timing.run * 0.24, 0.075, lateral) * moving;
        // Swing the recovering foot along its own lane. World-space stance
        // anchors remain untouched; the feet must not scissor through each other.
        const side = Math.sign(leg.restAnkle.x);
        const outward = target.clone().sub(rootPosition).dot(right) * side;
        const constrained = THREE.MathUtils.clamp(outward, 0.085, 0.36);
        // Fade the lane correction around lift-off/touchdown to preserve
        // both the contact position and velocity at either end of the swing.
        const clearance = smooth(Math.min(1, u / 0.15)) * smooth(Math.min(1, (1 - u) / 0.15));
        target.addScaledVector(right, side * (constrained - outward) * lateral * clearance);
      }
      // Finish a short recovery step instead of sliding both planted feet to idle.
      if (rawSpeed < 0.12 && !reset) {
        const other = this.legs[1 - index];
        const otherGround = this.sampleGround?.(other.lastTarget.x, other.lastTarget.z, baseY);
        const otherAirborne = other.lastTarget.y - (other.restAnkle.y + (otherGround?.height ?? baseY - 0.10));
        const thisAirborne = leg.lastTarget.y - rest.y;
        if (leg.settling < 0 && other.settling < 0 && leg.lastTarget.distanceTo(rest) > 0.012
          && (thisAirborne >= otherAirborne - 0.005 || otherAirborne < 0.015)) {
          leg.settling = 0;
          leg.settleFrom.copy(leg.lastTarget);
          leg.settleRotation.copy(leg.rotation);
        }
        if (leg.settling >= 0) {
          leg.settling = Math.min(1, leg.settling + dt / 0.22);
          target.lerpVectors(leg.settleFrom, rest, smooth(leg.settling));
          footRotation.slerpQuaternions(leg.settleRotation, desiredRotation, smooth(leg.settling));
          target.y += Math.sin(leg.settling * Math.PI) ** 2 * 0.055;
          if (leg.settling >= 1) { leg.settling = -1; leg.anchor.copy(rest); leg.plantRotation.copy(desiredRotation); }
        } else { target.copy(leg.lastTarget); footRotation.copy(leg.rotation); }
      } else { leg.settling = -1; if (moving < 0.05) target.copy(rest); }
      // Feet follow travel modestly during sidesteps, but never reverse the knee.
      if (!stance && moving > 0.1 && leg.settling < 0 && rawSpeed >= 0.12) {
        const u = THREE.MathUtils.clamp((phase - leg.swingStart) / (1 - leg.swingStart), 0, 1);
        // Toes trail after push-off, then lift to clear the ground before landing.
        const touchdown = 0.22 * (1 - timing.run) * smooth((u - 0.72) / 0.28)
          * moving * (1 - lateral * 0.85) * Math.max(0, forwardAmount);
        const pitch = (0.20 * Math.sin(Math.PI * u) ** 2 - 0.30 * Math.sin(2 * Math.PI * u)
          * Math.sin(Math.PI * u)) * moving * (1 - lateral * 0.8)
          * (forwardAmount >= 0 ? forwardAmount : forwardAmount * 0.3);
        footRotation.premultiply(new THREE.Quaternion().setFromAxisAngle(right, pitch + touchdown));
        const heelToAnkle = (ground?.normal ?? UP).clone().multiplyScalar(leg.restAnkle.y).addScaledVector(forward, 0.07);
        target.add(heelToAnkle.clone().applyAxisAngle(right, touchdown).sub(heelToAnkle));
      }
      if (this.resumeBlend < 1) {
        leg.contactKind = 'none';
        const blend = this.resumeBlend ** 2 * (3 - 2 * this.resumeBlend);
        const clearance = Math.min(1, target.distanceTo(leg.resumeFrom) / 0.15);
        target.lerpVectors(leg.resumeFrom, target, blend);
        target.y += Math.sin(this.resumeBlend * Math.PI) ** 2 * 0.065 * clearance;
        footRotation.slerpQuaternions(leg.resumeRotation, footRotation, blend);
      }
      solutions.push({ leg, target, rotation: footRotation });
      leg.contactOffset.copy(leg.contactPoint).sub(target).applyQuaternion(footRotation.clone().invert())
        .divide(leg.foot.getWorldScale(new THREE.Vector3()));
      leg.rotation.copy(footRotation);
      leg.lastTarget.copy(target);
      leg.wasStance = stance;
    }
    // Keep the actual imported limbs within reach, including pelvis rotation
    // and forward lean. A clamped IK endpoint would make the boot skate.
    let lowerPelvis = 0;
    for (const { leg, target } of solutions) {
      const hip = leg.thigh.getWorldPosition(new THREE.Vector3());
      const horizontal = (hip.x - target.x) ** 2 + (hip.z - target.z) ** 2;
      const length = (leg.upper + leg.lower) * 0.995;
      const height = Math.sqrt(Math.max(0.01, length ** 2 - horizontal));
      lowerPelvis = Math.max(lowerPelvis, hip.y - target.y - height);
    }
    root.position.y -= Math.min(0.18, lowerPelvis) * moving;
    root.updateMatrixWorld(true);
    for (const { leg, target, rotation } of solutions) solveLeg(leg, target, forward, rotation);
    this.active = true;
    this.stopped = rawSpeed < 0.12;
    this.lastRoot.copy(rootPosition);
    this.armWave = THREE.MathUtils.damp(this.armWave,
      Math.cos(cycle) * moving * (1 - lateral * 0.65) * forwardAmount, 24, dt);
    return { armSwing: this.armWave, run: timing.run, moving };
  }
}
