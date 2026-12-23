import * as THREE from 'three';
import { TwoBoneIK } from './two-bone-ik';

const UP = new THREE.Vector3(0, 1, 0);
const STANCE = 0.58;
const ease = (t: number) => t * t * t * (10 + t * (-15 + t * 6));

/** Short, alternating crouch steps. Contact points stay in world space while
 * the low pelvis moves over them; swing feet travel to a predicted landing. */
export class SoldierCrouchMotion {
  private active = false;
  private phase = 0;
  private weight = 0;
  private velocity = new THREE.Vector3();
  private lastRoot = new THREE.Vector3();
  private origin = new THREE.Vector3();
  private point = new THREE.Vector3();
  private pole = new THREE.Vector3();
  private rotation = new THREE.Quaternion();
  private inverse = new THREE.Quaternion();
  private beforeUpper = new THREE.Quaternion();
  private beforeLower = new THREE.Quaternion();
  private beforeFoot = new THREE.Quaternion();
  private feet: Array<{ foot: THREE.Object3D; solver: TwoBoneIK; rest: THREE.Quaternion;
    neutral: THREE.Vector3; anchor: THREE.Vector3; from: THREE.Vector3;
    landing: THREE.Vector3; swinging: boolean }>;

  constructor(private root: THREE.Object3D) {
    root.updateMatrixWorld(true);
    this.feet = ['L', 'R'].map(side => {
      const thigh = root.getObjectByName(`DEF-leg${side}`)!;
      const shin = root.getObjectByName(`DEF-shin-${side}`)!;
      const foot = root.getObjectByName(`DEF-foot${side}`)!;
      return { foot, solver: new TwoBoneIK(thigh, shin, foot), rest: foot.getWorldQuaternion(new THREE.Quaternion()),
        neutral: new THREE.Vector3(side === 'L' ? -0.14 : 0.14, 0.127, -0.02),
        anchor: new THREE.Vector3(), from: new THREE.Vector3(), landing: new THREE.Vector3(), swinging: false };
    });
  }

  reset(): void { this.active = false; this.weight = 0; }

  update(dt: number, baseY: number, velocity: THREE.Vector3): void {
    const root = this.root, yaw = root.rotation.y;
    dt = THREE.MathUtils.clamp(dt, 0, .1);
    root.updateMatrixWorld(true);
    const origin = this.origin.set(root.position.x, baseY - .1, root.position.z);
    const reset = !this.active || origin.distanceTo(this.lastRoot) > 1.5;
    if (reset) {
      this.phase = 0; this.velocity.copy(velocity);
      for (const foot of this.feet) {
        foot.anchor.copy(foot.neutral).applyAxisAngle(UP, yaw).add(origin);
        foot.swinging = false;
      }
    } else this.velocity.lerp(velocity, 1 - Math.exp(-dt * 12));
    this.lastRoot.copy(origin); this.active = true;
    const speed = this.velocity.length();
    const lateral = speed > .08 ? Math.abs(this.velocity.x * Math.cos(yaw) - this.velocity.z * Math.sin(yaw)) / speed : 0;
    // A lateral crouch uses a wider, shorter shuffle. The trailing boot must
    // land beside the leading boot, never cross through the other shin.
    for (const [index, foot] of this.feet.entries()) foot.neutral.x = (index ? 1 : -1) * THREE.MathUtils.lerp(.14, .27, lateral);
    const stride = THREE.MathUtils.lerp(1.15, .9, lateral);
    const frequency = speed > .08 || this.feet.some(foot => foot.swinging)
      ? THREE.MathUtils.clamp(speed / stride, .9, 3.6) : 0;
    this.phase = (this.phase + dt * frequency) % 1;
    this.weight = THREE.MathUtils.damp(this.weight, 1, 18, dt);
    this.pole.set(0, -.15, -1).applyAxisAngle(UP, yaw);
    for (const [index, foot] of this.feet.entries()) {
      const phase = (this.phase + index * .5) % 1;
      const swing = frequency > 0 && phase >= STANCE;
      if (swing && !foot.swinging) {
        foot.from.copy(foot.anchor);
        // Predict the body at touchdown, then place the foot just ahead of it.
        const lead = (1 - phase + STANCE / 2) / frequency;
        foot.landing.copy(foot.neutral).applyAxisAngle(UP, yaw).add(origin).addScaledVector(this.velocity, lead);
      }
      if (!swing && foot.swinging) foot.anchor.copy(foot.landing);
      foot.swinging = swing;
      const target = foot.anchor;
      if (swing) {
        const t = (phase - STANCE) / (1 - STANCE);
        target.copy(foot.from).lerp(foot.landing, ease(t));
        target.y += Math.sin(t * Math.PI) * .095;
      }
      // Turning without travel repositions a low stance smoothly; moving
      // contacts stay fixed until their next swing.
      if (speed < .08 && !swing) {
        this.point.copy(foot.neutral).applyAxisAngle(UP, yaw).add(this.lastRoot);
        target.lerp(this.point, 1 - Math.exp(-dt * 12));
      }
      this.beforeUpper.copy(foot.solver.upper.quaternion);
      this.beforeLower.copy(foot.solver.lower.quaternion);
      this.beforeFoot.copy(foot.foot.quaternion);
      foot.solver.solve(target, this.pole);
      foot.solver.upper.quaternion.slerp(this.beforeUpper, 1 - this.weight);
      foot.solver.lower.quaternion.slerp(this.beforeLower, 1 - this.weight);
      foot.solver.upper.updateWorldMatrix(false, true);
      this.rotation.setFromAxisAngle(UP, yaw).multiply(foot.rest);
      foot.foot.parent!.getWorldQuaternion(this.inverse).invert();
      foot.foot.quaternion.copy(this.inverse).multiply(this.rotation).slerp(this.beforeFoot, 1 - this.weight);
      foot.foot.updateWorldMatrix(false, true);
    }
  }
}
