import * as THREE from 'three';
import type { KnifePose } from './butterfly-knife';

const FOREARM_AXIS = new THREE.Vector3(0.107856, 0.781956, 0.080892).normalize();

/** Index/thumb retain contact. Pinky releases first; middle catches first. */
export function applyKnifeFingers(hand: THREE.Object3D, release: number) {
  const amounts = [THREE.MathUtils.smoothstep(release, 0.25, 1),
    THREE.MathUtils.smoothstep(release, 0.10, 0.90), THREE.MathUtils.smoothstep(release, 0, 0.75)];
  hand.traverse(object => {
    const mesh = object as THREE.Mesh;
    const dictionary = mesh.morphTargetDictionary, influences = mesh.morphTargetInfluences;
    if (!dictionary || !influences) return;
    const names = ['release_middle', 'release_ring', 'release_pinky'];
    const separate = names.every(name => dictionary[name] !== undefined);
    if (dictionary.release !== undefined) influences[dictionary.release] = separate ? 0 : release;
    if (separate) names.forEach((name, i) => { influences[dictionary[name]] = amounts[i]; });
  });
}

/** Canonical hand axes: wrist at zero, fingers +Y, palm +Z.
 * Elbow swing, distributed forearm twist and wrist flexion form one chain.
 * Finger morphs run before skinning and retain their authored contact shapes. */
export function rigViewWrist(hand: THREE.Group) {
  const upper = new THREE.Bone(), forearm = new THREE.Bone(), twist = new THREE.Bone(), wrist = new THREE.Bone();
  upper.name = 'view-upper-arm'; forearm.name = 'view-forearm';
  twist.name = 'view-forearm-twist'; wrist.name = 'view-wrist';
  // Measured from source.blend using the canonical frame and .22 * 1.35
  // bake scale in build_view_hands.py (forearm length 0.793494).
  forearm.position.set(-0.107856, -0.781956, -0.080892);
  twist.position.copy(forearm.position).negate();
  hand.add(upper); upper.add(forearm); forearm.add(twist); twist.add(wrist);
  hand.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton([upper, forearm, twist, wrist]);
  const meshes: THREE.Mesh[] = [];
  hand.traverse(object => { if ((object as THREE.Mesh).isMesh) meshes.push(object as THREE.Mesh); });
  for (const mesh of meshes) {
    const geometry = mesh.geometry.clone();
    geometry.userData.assetShared = false;
    const positions = geometry.getAttribute('position');
    const indices = [], weights = [];
    const toHand = hand.matrixWorld.clone().invert().multiply(mesh.matrixWorld);
    for (let i = 0; i < positions.count; i++) {
      const y = new THREE.Vector3().fromBufferAttribute(positions, i).applyMatrix4(toHand).y;
      const wristWeight = THREE.MathUtils.smoothstep(y, -0.10, 0.055);
      const twistWeight = (1 - wristWeight) * THREE.MathUtils.smoothstep(y, -0.60, -0.10);
      const forearmWeight = (1 - wristWeight - twistWeight) * THREE.MathUtils.smoothstep(y, -0.94, -0.62);
      indices.push(0, 1, 2, 3);
      weights.push(1 - wristWeight - twistWeight - forearmWeight, forearmWeight, twistWeight, wristWeight);
    }
    geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(indices, 4));
    geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weights, 4));
    const skinned = new THREE.SkinnedMesh(geometry, mesh.material);
    skinned.name = mesh.name;
    skinned.position.copy(mesh.position); skinned.quaternion.copy(mesh.quaternion); skinned.scale.copy(mesh.scale);
    skinned.morphTargetDictionary = mesh.morphTargetDictionary;
    skinned.morphTargetInfluences = mesh.morphTargetInfluences?.slice();
    skinned.frustumCulled = false;
    mesh.parent!.add(skinned);
    skinned.bind(skeleton, mesh.matrixWorld.clone());
    mesh.removeFromParent();
  }
  hand.userData.wrist = wrist;
  hand.userData.forearm = forearm;
  hand.userData.forearmTwist = twist;
}

export function articulateKnifeWrist(hand: THREE.Object3D, knife: THREE.Object3D, pose: KnifePose, attack: number) {
  const wrist = hand.userData.wrist as THREE.Bone | undefined;
  if (!wrist) return;
  const forearm = hand.userData.forearm as THREE.Bone;
  const twist = hand.userData.forearmTwist as THREE.Bone;
  forearm.rotation.set(pose.arm * 0.08, 0, -pose.arm * 0.11);
  twist.quaternion.setFromAxisAngle(FOREARM_AXIS, pose.roll);
  // Axial turn belongs to the forearm; the wrist bends across the palm.
  wrist.quaternion.setFromEuler(new THREE.Euler(
    pose.wrist - attack * 0.12, 0, pose.wrist * 0.22, 'YXZ',
  ));
  const restPosition = knife.userData.wristRestPosition ??= knife.position.clone();
  const restRotation = knife.userData.wristRestRotation ??= knife.quaternion.clone();
  hand.updateWorldMatrix(true, true);
  const localWrist = hand.matrixWorld.clone().invert().multiply(wrist.matrixWorld);
  const wristRotation = new THREE.Quaternion().setFromRotationMatrix(localWrist);
  const delta = hand.quaternion.clone().multiply(wristRotation).multiply(hand.quaternion.clone().invert());
  const translation = new THREE.Vector3().setFromMatrixPosition(localWrist).multiply(hand.scale).applyQuaternion(hand.quaternion);
  knife.quaternion.copy(delta).multiply(restRotation);
  knife.position.copy(restPosition).sub(hand.position).applyQuaternion(delta).add(hand.position).add(translation);
}

export function viewHandGripWorld(hand: THREE.Object3D): THREE.Vector3 {
  const wrist = hand.userData.wrist as THREE.Bone | undefined;
  return (wrist ?? hand).localToWorld((hand.userData.gripCenter as THREE.Vector3).clone());
}
