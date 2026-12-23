import * as THREE from 'three';

const CURL_AXIS = new THREE.Vector3(1, 0, 0);
const FINGER_CURL = [0.62, 0.92, 0.55];
const THUMB_CURL = [0.12, 0.28, 0.25];

/** The imported fingers bend toward -local Z around their local X axis. */
export class SoldierHands {
  private fingers: Array<{ bone: THREE.Object3D; rest: THREE.Quaternion; side: number; joint: number; thumb: boolean; index: boolean }> = [];
  private curl = [0, 0];
  private curlRotation = new THREE.Quaternion();
  constructor(root: THREE.Object3D) {
    for (const [side, suffix] of ['L', 'R'].entries()) {
      for (let index = 1; index <= 15; index++) {
        const bone = root.getObjectByName(`DEF-finger0${index}${suffix}`);
        if (bone) this.fingers.push({ bone, rest: bone.quaternion.clone(), side, joint: (index - 1) % 3,
          thumb: index >= 13, index: suffix === 'R' && index >= 10 && index <= 12 });
      }
      for (const name of ['arm', 'lowerarm']) {
        const bone = root.getObjectByName(`DEF-${name}${suffix}`);
        if (bone) bone.userData.armRestQuaternion = bone.quaternion.clone();
      }
    }
  }

  update(dt: number, left: number, right: number, trigger?: number) {
    this.curl[0] = THREE.MathUtils.damp(this.curl[0], left, 14, dt);
    this.curl[1] = THREE.MathUtils.damp(this.curl[1], right, 14, dt);
    for (const { bone, rest, side, joint, thumb, index } of this.fingers) {
      const curl = index && trigger !== undefined ? this.curl[side] * (0.62 + 0.28 * trigger) : this.curl[side];
      const angle = (thumb ? THUMB_CURL : FINGER_CURL)[joint] * curl;
      bone.quaternion.copy(rest).multiply(this.curlRotation.setFromAxisAngle(CURL_AXIS, -angle));
    }
  }
}

/** Keep the knife rigidly in the curled hand instead of counter-rotating it to world up. */
export function attachSoldierKnife(socket: THREE.Object3D) {
  socket.rotation.set(0, 0, Math.PI / 2);
  socket.updateMatrixWorld(true);
  const grip = socket.getObjectByName('knife-safe-grip');
  if (!grip) return;
  const localGrip = socket.worldToLocal(grip.getWorldPosition(new THREE.Vector3()));
  // Finger roots start about 8 cm beyond the wrist in the hand's local +Y.
  socket.position.set(0, 0.085, -0.018)
    .sub(localGrip.multiply(socket.scale).applyQuaternion(socket.quaternion));
}
