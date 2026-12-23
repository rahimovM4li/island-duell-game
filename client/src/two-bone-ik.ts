import * as THREE from 'three';

/** Analytic, allocation-free limb solve. The pole is a world-space direction. */
export class TwoBoneIK {
  readonly upperLength: number;
  readonly lowerLength: number;
  private origin = new THREE.Vector3();
  private axis = new THREE.Vector3();
  private bend = new THREE.Vector3();
  private joint = new THREE.Vector3();
  private end = new THREE.Vector3();
  private from = new THREE.Vector3();
  private to = new THREE.Vector3();
  private parentRotation = new THREE.Quaternion();
  private delta = new THREE.Quaternion();
  private inverse = new THREE.Quaternion();
  private upperAxis = new THREE.Vector3();
  private desiredNormal = new THREE.Vector3();
  private currentNormal = new THREE.Vector3();
  private cross = new THREE.Vector3();

  constructor(readonly upper: THREE.Object3D, readonly lower: THREE.Object3D, readonly tip: THREE.Object3D) {
    upper.updateWorldMatrix(true, true);
    upper.getWorldPosition(this.origin); lower.getWorldPosition(this.joint); tip.getWorldPosition(this.end);
    this.upperLength = this.origin.distanceTo(this.joint);
    this.lowerLength = this.joint.distanceTo(this.end);
  }

  private point(bone: THREE.Object3D, child: THREE.Object3D, target: THREE.Vector3) {
    bone.getWorldPosition(this.origin);
    child.getWorldPosition(this.from).sub(this.origin).normalize();
    this.to.copy(target).sub(this.origin).normalize();
    this.delta.setFromUnitVectors(this.from, this.to);
    bone.parent!.getWorldQuaternion(this.parentRotation);
    this.inverse.copy(this.parentRotation).invert().multiply(this.delta).multiply(this.parentRotation);
    bone.quaternion.premultiply(this.inverse).normalize();
    bone.updateWorldMatrix(false, true);
  }

  solve(target: THREE.Vector3, pole: THREE.Vector3, alignBendPlane = false) {
    this.upper.getWorldPosition(this.origin);
    this.axis.copy(target).sub(this.origin);
    const distance = THREE.MathUtils.clamp(this.axis.length(),
      Math.abs(this.upperLength - this.lowerLength) + 0.001, this.upperLength + this.lowerLength - 0.002);
    this.axis.normalize();
    this.bend.copy(pole).addScaledVector(this.axis, -pole.dot(this.axis));
    if (this.bend.lengthSq() < 1e-6) this.bend.set(0, 0, 1).addScaledVector(this.axis, -this.axis.z);
    this.bend.normalize();
    const along = (this.upperLength ** 2 - this.lowerLength ** 2 + distance ** 2) / (2 * distance);
    const height = Math.sqrt(Math.max(0, this.upperLength ** 2 - along ** 2));
    this.joint.copy(this.origin).addScaledVector(this.axis, along).addScaledVector(this.bend, height);
    this.end.copy(this.origin).addScaledVector(this.axis, distance);
    this.upperAxis.copy(this.joint).sub(this.origin).normalize();
    this.desiredNormal.crossVectors(this.upperAxis, this.to.copy(this.end).sub(this.joint)).normalize();
    this.point(this.upper, this.lower, this.joint);
    if (alignBendPlane) {
      // Swing alone puts the elbow in the right place but can bend it sideways
      // through the sleeve. Rotate the humerus so the original hinge plane
      // follows the solved plane before flexing the forearm.
      this.tip.getWorldPosition(this.to).sub(this.lower.getWorldPosition(this.from));
      this.currentNormal.crossVectors(this.upperAxis, this.to);
      if (this.currentNormal.lengthSq() > 1e-8) {
        this.currentNormal.normalize();
        const angle = Math.atan2(this.cross.crossVectors(this.currentNormal, this.desiredNormal).dot(this.upperAxis),
          this.currentNormal.dot(this.desiredNormal));
        this.delta.setFromAxisAngle(this.upperAxis, angle);
        this.upper.parent!.getWorldQuaternion(this.parentRotation);
        this.inverse.copy(this.parentRotation).invert().multiply(this.delta).multiply(this.parentRotation);
        this.upper.quaternion.premultiply(this.inverse).normalize();
        this.upper.updateWorldMatrix(false, true);
      }
    }
    this.point(this.lower, this.tip, this.end);
  }
}
