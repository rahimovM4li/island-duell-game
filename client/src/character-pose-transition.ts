import * as THREE from 'three';

export type PoseFamily = 'standing' | 'crouched' | 'prone' | 'airborne';

/** Crossfade the pose that was rendered, rather than a scalar approximation of
 * an unrelated locomotion clip. Combat hand IK runs after this skeletal layer. */
export class CharacterPoseTransition {
  private bones: Array<{ bone: THREE.Object3D; previous: THREE.Quaternion; from: THREE.Quaternion;
    previousPosition: THREE.Vector3; fromPosition: THREE.Vector3 }> = [];
  private family?: PoseFamily;
  private elapsed = 1;
  private duration = 0;
  private previousRoot = new THREE.Vector3();
  private fromRoot = new THREE.Vector3();

  constructor(private root: THREE.Object3D) {
    root.traverse(bone => {
      if ((bone as THREE.Bone).isBone && /^DEF-(pelvis|spine|Chest|neck|head|shoulder|arm|lowerarm|hand|leg|shin|foot|toes)/.test(bone.name)) {
        this.bones.push({ bone, previous: bone.quaternion.clone(), from: bone.quaternion.clone(),
          previousPosition: bone.position.clone(), fromPosition: bone.position.clone() });
      }
    });
  }

  reset(): void { this.family = undefined; this.duration = 0; }

  begin(family: PoseFamily): void {
    if (this.family && family !== this.family) {
      this.duration = family === 'prone' || this.family === 'prone' ? 0.30
        : family === 'airborne' ? 0.12 : this.family === 'airborne' ? 0.14 : 0.18;
      this.elapsed = 0;
      this.fromRoot.copy(this.previousRoot);
      for (const pose of this.bones) {
        pose.from.copy(pose.previous); pose.fromPosition.copy(pose.previousPosition);
      }
    }
    this.family = family;
  }

  apply(dt: number, baseY: number): void {
    this.elapsed += Math.max(0, dt);
    if (this.elapsed >= this.duration) return;
    const t = this.elapsed / this.duration;
    const eased = t * t * t * (10 + t * (-15 + 6 * t));
    for (const { bone, from, fromPosition } of this.bones) {
      bone.quaternion.slerp(from, 1 - eased);
      bone.position.lerp(fromPosition, 1 - eased);
    }
    this.root.rotation.x = THREE.MathUtils.lerp(this.fromRoot.x, this.root.rotation.x, eased);
    this.root.rotation.z = THREE.MathUtils.lerp(this.fromRoot.z, this.root.rotation.z, eased);
    this.root.position.y = baseY + THREE.MathUtils.lerp(this.fromRoot.y, this.root.position.y - baseY, eased);
  }

  remember(baseY: number): void {
    this.previousRoot.set(this.root.rotation.x, this.root.position.y - baseY, this.root.rotation.z);
    for (const pose of this.bones) {
      pose.previous.copy(pose.bone.quaternion); pose.previousPosition.copy(pose.bone.position);
    }
  }
}
