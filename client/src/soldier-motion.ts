import * as THREE from 'three';
import data from './soldier-motion-data.json';
import directions from './soldier-directional-data.json';
import { directionalPose } from './soldier-blend-space';
import { TwoBoneIK } from './two-bone-ik';
import type { FootGroundSampler } from './soldier-locomotion';
import { SoldierIdleTurn } from './soldier-idle-turn';

type Clip = typeof data.walk;
const UP = new THREE.Vector3(0, 1, 0);
const wrap = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle));
const qNext = new THREE.Quaternion();
function sampleRotation(clip: Clip, track: number, phase: number, out: THREE.Quaternion) {
  const f = ((phase % 1 + 1) % 1) * clip.frames, a = Math.floor(f), b = Math.min(a + 1, clip.frames);
  out.fromArray(clip.rotations[track].values, a * 4);
  qNext.fromArray(clip.rotations[track].values, b * 4);
  return out.slerp(qNext, f - a);
}
function samplePosition(clip: Clip, phase: number, out: THREE.Vector3) {
  const f = phase * clip.frames, a = Math.floor(f), b = Math.min(a + 1, clip.frames), t = f - a;
  return out.set(THREE.MathUtils.lerp(clip.pelvis[a * 3], clip.pelvis[b * 3], t),
    THREE.MathUtils.lerp(clip.pelvis[a * 3 + 1], clip.pelvis[b * 3 + 1], t),
    THREE.MathUtils.lerp(clip.pelvis[a * 3 + 2], clip.pelvis[b * 3 + 2], t));
}

/** Authored directional motion -> upper-body mask -> stance-foot correction.
 * Actor translation remains authoritative; no animation can move the capsule. */
export class SoldierMotion {
  private bones: Array<{ bone: THREE.Object3D; rest: THREE.Quaternion; position: THREE.Vector3;
    restWorld: THREE.Quaternion; arm: boolean; upperWeight: number }>;
  private phase = 0;
  private idlePhase = 0;
  private speed = 0;
  private blend = 0;
  private run = 0;
  private weaponBlend = 0;
  private active = false;
  private idleTurn = new SoldierIdleTurn();
  private visualYaw = 0;
  private leanRotation = new THREE.Euler(0, 0, 0, 'YXZ');
  private turnState = { yaw: 0, offset: 0, feet: [{ yaw: 0, lift: 0 }, { yaw: 0, lift: 0 }], turning: false };
  private acceleration = new THREE.Vector3();
  private lastVelocity = new THREE.Vector3();
  private lean = new THREE.Vector3();
  private lastRoot = new THREE.Vector3();
  private velocity = new THREE.Vector3();
  private localVelocity = new THREE.Vector3();
  private current = new THREE.Vector3();
  private travel = new THREE.Vector3();
  private a = new THREE.Vector3();
  private b = new THREE.Vector3();
  private p = new THREE.Vector3();
  private q = new THREE.Quaternion();
  private r = new THREE.Quaternion();
  private yawRotation = new THREE.Quaternion();
  private feet: Array<{ ik: TwoBoneIK; toe: THREE.Object3D; anchor: THREE.Vector3; offset: THREE.Vector3;
    target: THREE.Vector3; pole: THREE.Vector3; releaseOffset: THREE.Vector3; releaseTime: number;
    rotation: THREE.Quaternion; plantedRotation: THREE.Quaternion;
    forward: THREE.Vector3;
    neutral: THREE.Vector3; restRotation: THREE.Quaternion;
    plantedToe: THREE.Quaternion; locked: boolean; contact: boolean; sole: number[] }>;
  private boots: THREE.SkinnedMesh;
  private weights = directionalPose(0, 1);
  private pelvisFrame = new THREE.Quaternion();
  private inversePelvisFrame = new THREE.Quaternion();
  private warp = new THREE.Quaternion();
  private layers: Array<{ clip: Clip; weight: number; yaw: number }> = [
    { clip: data.walk, weight: 1, yaw: 0 }, { clip: data.run, weight: 0, yaw: 0 },
    { clip: directions.back, weight: 0, yaw: 0 }, { clip: directions.left, weight: 0, yaw: 0 }, { clip: directions.right, weight: 0, yaw: 0 },
  ];

  constructor(private root: THREE.Object3D, private ground?: FootGroundSampler) {
    root.updateMatrixWorld(true);
    this.bones = data.walk.rotations.map(track => {
      const bone = root.getObjectByName(track.name);
      if (!bone) throw new Error(`Missing soldier motion bone: ${track.name}`);
      const upperWeight = track.name === 'DEF-spine' ? 0.35 : track.name === 'DEF-Chest' ? 0.85
        : /shoulder/.test(track.name) ? 0.9 : /neck|head/.test(track.name) ? 0.7 : 0;
      return { bone, rest: bone.quaternion.clone(), position: bone.position.clone(),
        restWorld: bone.getWorldQuaternion(new THREE.Quaternion()),
        arm: /arm|hand/i.test(track.name), upperWeight };
    });
    this.bones[0].bone.parent!.getWorldQuaternion(this.pelvisFrame);
    this.inversePelvisFrame.copy(this.pelvisFrame).invert();
    this.boots = root.getObjectByName('player_boots') as THREE.SkinnedMesh;
    this.feet = ['L', 'R'].map(suffix => {
      const thigh = root.getObjectByName(`DEF-leg${suffix}`)!;
      const shin = root.getObjectByName(`DEF-shin-${suffix}`)!;
      const foot = root.getObjectByName(`DEF-foot${suffix}`)!;
      return { ik: new TwoBoneIK(thigh, shin, foot), toe: root.getObjectByName(`DEF-toes${suffix}`)!,
        anchor: new THREE.Vector3(), offset: new THREE.Vector3(), target: new THREE.Vector3(), pole: new THREE.Vector3(),
        releaseOffset: new THREE.Vector3(), releaseTime: 1,
        rotation: new THREE.Quaternion(), plantedRotation: new THREE.Quaternion(), plantedToe: new THREE.Quaternion(),
        forward: new THREE.Vector3(0, 0, -1).applyQuaternion(foot.getWorldQuaternion(new THREE.Quaternion()).invert()),
        neutral: root.worldToLocal(foot.getWorldPosition(new THREE.Vector3())).setX(suffix === 'L' ? -.14 : .14),
        restRotation: foot.getWorldQuaternion(new THREE.Quaternion()),
        locked: false, contact: false, sole: [] as number[] };
    });
    // Four measured sole corners per boot replace hundreds of CPU-skinned
    // vertices per actor/frame. Corner indices retain the true skin weights.
    const candidates: Array<Array<{ index: number; position: THREE.Vector3 }>> = [[], []];
    for (let i = 0; i < this.boots.geometry.attributes.position.count; i++) {
      this.boots.getVertexPosition(i, this.a).applyMatrix4(this.boots.matrixWorld);
      if (this.a.y < 0.035) candidates[this.a.x < 0 ? 0 : 1].push({ index: i, position: this.a.clone() });
    }
    this.feet.forEach((foot, side) => {
      for (const [x, z] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) {
        const corner = candidates[side].reduce((best, v) =>
          v.position.x * x + v.position.z * z > best.position.x * x + best.position.z * z ? v : best);
        foot.sole.push(corner.index);
      }
    });
  }

  /** Fresh input for a procedural stance, before its offsets and transition. */
  resetPose() {
    for (const { bone, rest, position } of this.bones) { bone.quaternion.copy(rest); bone.position.copy(position); }
  }
  reset() {
    if (!this.active) return;
    this.resetPose();
    this.active = false; this.blend = 0; this.speed = 0; this.velocity.set(0, 0, 0);
    this.idleTurn.reset(); this.acceleration.set(0, 0, 0); this.lastVelocity.set(0, 0, 0); this.lean.set(0, 0, 0);
    for (const foot of this.feet) {
      foot.locked = false; foot.contact = false; foot.offset.set(0, 0, 0); foot.releaseOffset.set(0, 0, 0); foot.releaseTime = 1;
    }
  }
  reviewState() {
    return { active: this.active, speed: this.speed, phase: this.phase, source: 'directional-clips',
      weights: { ...this.weights }, localVelocity: this.localVelocity.toArray(), contacts: this.feet.map(f => f.contact),
      turning: this.turnState.turning, stanceYaw: this.turnState.yaw, lean: this.lean.toArray() };
  }

  update(dt: number, baseY: number, velocity: THREE.Vector3, sprinting: boolean, animateArms = true, landingCompression = 0) {
    dt = THREE.MathUtils.clamp(dt, 0, 0.1);
    const root = this.root, yaw = root.rotation.y;
    this.current.set(root.position.x, baseY, root.position.z);
    this.travel.copy(this.current).sub(this.lastRoot).setY(0);
    const reset = !this.active || this.travel.length() > 1.5;
    if (reset) { this.idleTurn.reset(); this.lean.set(0, 0, 0); }
    if (reset) this.travel.copy(velocity);
    else if (dt > 0) this.travel.divideScalar(dt);
    else this.travel.copy(this.velocity);
    this.travel.clampLength(0, 12);
    if (reset) this.velocity.copy(this.travel);
    else this.velocity.lerp(this.travel, 1 - Math.exp(-dt * 14));
    this.speed = this.velocity.length();
    if (!reset && dt > 0) {
      this.a.copy(this.velocity).sub(this.lastVelocity).divideScalar(dt).clampLength(0, 16);
      this.acceleration.lerp(this.a, 1 - Math.exp(-dt * 10));
    } else this.acceleration.set(0, 0, 0);
    this.lastVelocity.copy(this.velocity);
    this.localVelocity.copy(this.velocity).applyAxisAngle(UP, -yaw);
    this.turnState = this.idleTurn.update(dt, yaw, this.speed);
    const desiredWeights = directionalPose(this.localVelocity.x, -this.localVelocity.z);
    // A reversal crosses zero velocity between packets. Filtering velocity
    // alone still flips a normalized direction by 180 degrees in one frame.
    const directionBlend = reset ? 1 : 1 - Math.exp(-dt * 12);
    if (this.speed > 0.1) for (const key of ['forward', 'back', 'left', 'right', 'forwardYaw', 'backYaw'] as const) {
      this.weights[key] = THREE.MathUtils.lerp(this.weights[key], desiredWeights[key], directionBlend);
    }
    const moving = THREE.MathUtils.smoothstep(this.speed, 0.08, 0.7);
    this.blend = THREE.MathUtils.damp(this.blend, moving, 12, dt);
    this.run = THREE.MathUtils.damp(this.run, THREE.MathUtils.smoothstep(this.speed, 2.1, 4.5), 10, dt);
    this.weaponBlend = THREE.MathUtils.damp(this.weaponBlend, animateArms ? 0 : 1, 12, dt);
    const w = this.weights;
    this.layers[0].weight = w.forward * (1 - this.run); this.layers[1].weight = w.forward * this.run;
    this.layers[2].weight = w.back; this.layers[3].weight = w.left; this.layers[4].weight = w.right;
    this.layers[0].yaw = this.layers[1].yaw = w.forwardYaw;
    this.layers[2].yaw = w.backYaw;
    const stride = w.forward * THREE.MathUtils.lerp(1.87, 3.01, this.run)
      + w.back * directions.back.stride + w.left * directions.left.stride + w.right * directions.right.stride;
    const frequency = THREE.MathUtils.clamp(this.speed / stride, 0, sprinting ? 2.8 : 2.6);
    this.phase = (this.phase + dt * frequency) % 1;
    this.idlePhase = (this.idlePhase + dt / data.idle.duration) % 1;
    for (const [i, item] of this.bones.entries()) {
      if (item.arm && !animateArms) continue;
      let total = 0;
      for (const { clip, weight, yaw: warpYaw } of this.layers) {
        if (weight < 0.00001) continue;
        sampleRotation(clip, i, this.phase, this.r);
        if (i === 0 && warpYaw) {
          this.warp.setFromAxisAngle(UP, warpYaw);
          this.warp.premultiply(this.inversePelvisFrame).multiply(this.pelvisFrame);
          this.r.premultiply(this.warp);
        }
        if (total === 0) this.q.copy(this.r); else this.q.slerp(this.r, weight / (total + weight));
        total += weight;
      }
      // A neutral ready stance gives starts/stops a stable destination. The
      // source idle held a long split stance, so fading into it slid both feet.
      if (i === 0 || /leg|shin|foot|toes/.test(item.bone.name)) this.r.copy(item.rest);
      else sampleRotation(data.idle, i, this.idlePhase, this.r);
      item.bone.quaternion.copy(this.r.slerp(this.q, this.blend));
    }
    this.p.set(0, 0, 0);
    for (const { clip, weight } of this.layers) if (weight > 0) this.p.addScaledVector(samplePosition(clip, this.phase, this.a), weight);
    this.b.copy(this.bones[0].position);
    this.b.y += Math.sin(this.idlePhase * Math.PI * 2) * .003;
    this.bones[0].bone.position.copy(this.b.lerp(this.p, this.blend));
    // An instant 180° input must not twist the torso around planted hips.
    // Only the rendered idle heading waits for the replant; actor translation
    // and the movement heading stay authoritative.
    const facingDelta = wrap(yaw - this.turnState.yaw);
    const allowedYaw = yaw - facingDelta + THREE.MathUtils.clamp(facingDelta, -Math.PI * 75 / 180, Math.PI * 75 / 180);
    this.visualYaw = reset ? yaw : this.visualYaw + wrap(allowedYaw - this.visualYaw) * (1 - Math.exp(-dt * 18));
    const visualYaw = yaw + wrap(this.visualYaw - yaw) * (1 - this.blend);
    root.rotation.set(0, visualYaw, 0, 'YXZ'); root.position.y = baseY - 0.10;
    this.yawRotation.setFromAxisAngle(UP, visualYaw);
    this.a.copy(this.acceleration).applyAxisAngle(UP, -yaw);
    this.lean.x = THREE.MathUtils.damp(this.lean.x, THREE.MathUtils.clamp(this.a.z * .008 + this.localVelocity.z * .005, -.10, .10), 9, dt);
    this.lean.z = THREE.MathUtils.damp(this.lean.z, THREE.MathUtils.clamp(-this.a.x * .009, -.10, .10), 9, dt);
    this.warp.setFromEuler(this.leanRotation.set(this.lean.x, wrap(this.turnState.yaw - visualYaw) * (1 - this.blend), this.lean.z));
    this.warp.premultiply(this.inversePelvisFrame).multiply(this.pelvisFrame);
    this.bones[0].bone.quaternion.premultiply(this.warp);
    root.updateMatrixWorld(true);
    // Aim stays independent of travel. Distribute compensation across spine,
    // chest and clavicles instead of twisting the entire waist by 90 degrees.
    for (const item of this.bones) {
      if (!item.upperWeight || this.weaponBlend < 0.001) continue;
      item.bone.getWorldQuaternion(this.q);
      // Preserve the clip's pitch and roll; compensate heading without
      // erasing the weight transfer and acceleration lean of the whole body.
      this.r.copy(this.yawRotation).multiply(item.restWorld).invert();
      this.warp.copy(this.q).multiply(this.r);
      this.a.set(0, 0, -1).applyQuaternion(this.warp);
      const heading = Math.atan2(-this.a.x, -this.a.z);
      this.r.setFromAxisAngle(UP, -heading).multiply(this.q);
      this.q.slerp(this.r, item.upperWeight * this.weaponBlend);
      item.bone.parent!.getWorldQuaternion(this.r).invert();
      item.bone.quaternion.copy(this.r.multiply(this.q));
      item.bone.updateWorldMatrix(false, true);
    }
    const strideScale = frequency > 0.01 ? THREE.MathUtils.clamp(this.speed / (frequency * stride), 1, 2.4) : 1;
    let pelvisDrop = 0;
    for (const [index, foot] of this.feet.entries()) {
      const tip = foot.ik.tip;
      tip.getWorldPosition(foot.target); tip.getWorldQuaternion(foot.rotation);
      // Idle turns replant feet separately rather than spinning both soles.
      const idleWeight = 1 - this.blend;
      this.a.copy(foot.neutral).applyAxisAngle(UP, this.turnState.feet[index].yaw);
      this.a.add(this.current).addScaledVector(UP, -.1 + this.turnState.feet[index].lift);
      foot.target.lerp(this.a, idleWeight);
      this.r.setFromAxisAngle(UP, this.turnState.feet[index].yaw).multiply(foot.restRotation);
      foot.rotation.slerp(this.r, idleWeight);
      foot.ik.upper.getWorldPosition(this.a);
      foot.ik.lower.getWorldPosition(foot.pole).sub(this.a);
      // Speed above the comfortable clip cadence lengthens the step. Scaling
      // around the hip preserves the lateral stance width of the source pose.
      this.a.copy(foot.target).sub(this.current).setY(0);
      this.b.copy(this.velocity).normalize();
      // Lateral speed must not stretch a short side-step into a split. The
      // authored sideways excursion already uses the available ankle range.
      foot.target.addScaledVector(this.b, this.a.dot(this.b) * (strideScale - 1) * (1 - w.left - w.right));
      const floor = this.ground?.(foot.target.x, foot.target.z, baseY)?.height ?? baseY - 0.1;
      let soleY = Infinity;
      for (const index of foot.sole) {
        this.boots.getVertexPosition(index, this.a).applyMatrix4(this.boots.matrixWorld);
        soleY = Math.min(soleY, this.a.y);
      }
      const phase = (this.phase + index * 0.5) % 1;
      const fastDirectional = this.run * (1 - w.forward);
      // Raw retargeted backward FK reaches stable support near phase .33.
      // The forward .23 marker grabbed that foot while it was still landing.
      const stanceStart = 0.23 + this.run * w.forward * 0.12 + fastDirectional * 0.15
        + .10 * w.back * (1 - this.run);
      const authoredEnd = 0.63 - fastDirectional * 0.03;
      // At sprint speed a fixed contact duration dragged the body more than
      // 70 cm past the planted side-step. Push off before exceeding its reach.
      const sideEnd = Math.min(authoredEnd, stanceStart + 0.4 * frequency / Math.max(this.speed, 0.1));
      const stanceEnd = THREE.MathUtils.lerp(authoredEnd, sideEnd, w.left + w.right);
      const contact = phase >= stanceStart && phase < stanceEnd && this.blend > 0.8 && !reset && this.speed > 0.15;
      // A fast lateral/backward gait has a short support and a flight phase.
      // Preserve the authored recovery, adding clearance outside support so
      // accelerated clips do not leave a translating sole on the ground.
      if (fastDirectional > 0 && !contact) {
        const outside = phase < stanceStart ? (stanceStart - phase) : (phase - stanceEnd);
        const clearance = THREE.MathUtils.lerp(0.085, 0.035, w.left + w.right);
        foot.target.y += fastDirectional * clearance * THREE.MathUtils.smoothstep(outside, 0, 0.12);
      }
      if (reset) {
        foot.locked = false; foot.offset.set(0, 0, 0); foot.releaseOffset.set(0, 0, 0); foot.releaseTime = 1;
      }
      foot.target.y += Math.max(0, floor - soleY + 0.008);
      if (contact && !foot.locked) {
        foot.target.y += floor - soleY + 0.006 - Math.max(0, floor - soleY + 0.008);
        foot.anchor.copy(foot.target).add(foot.offset);
        foot.plantedRotation.copy(foot.rotation); foot.plantedToe.copy(foot.toe.quaternion);
      }
      if (contact) {
        foot.offset.copy(foot.anchor).sub(foot.target).setY(0);
        foot.locked = true;
        foot.rotation.copy(foot.plantedRotation); foot.toe.quaternion.copy(foot.plantedToe);
        foot.target.y = foot.anchor.y;
      } else {
        if (foot.locked) { foot.releaseOffset.copy(foot.offset); foot.releaseTime = 0; }
        foot.locked = false;
        foot.releaseTime = Math.min(1, foot.releaseTime + dt / 0.14);
        const t = foot.releaseTime;
        const release = t * t * t * (t * (t * 6 - 15) + 10);
        foot.offset.copy(foot.releaseOffset).multiplyScalar(1 - release);
      }
      foot.contact = foot.locked;
      foot.target.add(foot.offset);
      // Side-step knees flex in the direction of the toes. Using the old
      // hip-to-knee vector as a pole after moving the ankle tipped the knee
      // sideways, especially during the added flight clearance.
      this.p.copy(foot.forward).applyQuaternion(foot.rotation).setY(0).normalize();
      foot.pole.normalize().lerp(this.p, Math.max(w.left + w.right, 1 - this.blend)).normalize();
      foot.ik.upper.getWorldPosition(this.a);
      const length = foot.ik.upperLength + foot.ik.lowerLength - 0.008;
      const horizontal = Math.hypot(this.a.x - foot.target.x, this.a.z - foot.target.z);
      const vertical = Math.sqrt(Math.max(0.01, length * length - horizontal * horizontal));
      pelvisDrop = Math.max(pelvisDrop, this.a.y - foot.target.y - vertical);
    }
    root.position.y -= Math.min(0.16, pelvisDrop) + THREE.MathUtils.clamp(landingCompression, 0, .08);
    root.updateMatrixWorld(true);
    for (const foot of this.feet) {
      // Use the authored knee pole for longitudinal motion and the toe-aligned
      // pole for side steps; both were captured before modifying the chain.
      foot.ik.solve(foot.target, foot.pole);
      foot.ik.tip.parent!.getWorldQuaternion(this.r).invert();
      foot.ik.tip.quaternion.copy(this.r.multiply(foot.rotation));
      foot.ik.tip.updateWorldMatrix(false, true);
    }
    this.lastRoot.copy(this.current); this.active = true;
    return { armSwing: 0, run: this.run, moving, clipDriven: true };
  }
}
