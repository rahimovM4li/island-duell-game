import { expect, it } from 'vitest';
import * as THREE from 'three';
import { rigViewWrist, articulateKnifeWrist, viewHandGripWorld, applyKnifeFingers } from '../client/src/view-hand-wrist';
import { knifePose } from '../client/src/butterfly-knife';

it('stages the lower fingers and keeps the aggregate morph disabled to avoid double deformation', () => {
  const hand = new THREE.Group(), mesh = new THREE.Mesh();
  mesh.morphTargetDictionary = { release: 0, release_middle: 1, release_ring: 2, release_pinky: 3 };
  mesh.morphTargetInfluences = [0, 0, 0, 0]; hand.add(mesh);
  applyKnifeFingers(hand, 0.5);
  const [combined, middle, ring, pinky] = mesh.morphTargetInfluences;
  expect(combined).toBe(0);
  expect(pinky).toBeGreaterThan(ring);
  expect(ring).toBeGreaterThan(middle);
  applyKnifeFingers(hand, 1);
  expect(mesh.morphTargetInfluences).toEqual([0, 1, 1, 1]);
  applyKnifeFingers(hand, 0);
  expect(mesh.morphTargetInfluences).toEqual([0, 0, 0, 0]);
});

it('articulates forearm and wrist separately while keeping the knife in contact throughout inspection', () => {
  const scene = new THREE.Group(), hand = new THREE.Group(), knife = new THREE.Group();
  hand.position.set(0.2, -0.1, -0.4); hand.rotation.set(0.5, 0.2, 0.7);
  hand.userData.gripCenter = new THREE.Vector3(0, 0.3, 0.055);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([0, -1.0, 0, 0, 0.3, 0.055, 0.06, -0.3, 0.05], 3));
  hand.add(new THREE.Mesh(geometry, new THREE.MeshBasicMaterial()));
  scene.add(hand, knife); scene.updateMatrixWorld(true);
  knife.position.copy(viewHandGripWorld(hand));
  rigViewWrist(hand);
  const mesh = hand.children.find(child => (child as THREE.SkinnedMesh).isSkinnedMesh) as THREE.SkinnedMesh;
  const vertex = (i: number) => mesh.getVertexPosition(i, new THREE.Vector3()).applyMatrix4(mesh.matrixWorld);
  scene.updateMatrixWorld(true); mesh.skeleton.update();
  const upperArmRest = vertex(0), palmRest = vertex(1), forearmRest = vertex(2);
  let excursion = 0, forearmExcursion = 0;
  for (let i = 0; i <= 120; i++) {
    articulateKnifeWrist(hand, knife, knifePose(i / 120, true), 0);
    scene.updateMatrixWorld(true); mesh.skeleton.update();
    expect(viewHandGripWorld(hand).distanceTo(knife.getWorldPosition(new THREE.Vector3()))).toBeLessThan(1e-6);
    expect(vertex(0).distanceTo(upperArmRest)).toBeLessThan(1e-6);
    expect(vertex(1).distanceTo(viewHandGripWorld(hand))).toBeLessThan(1e-6);
    excursion = Math.max(excursion, vertex(1).distanceTo(palmRest));
    forearmExcursion = Math.max(forearmExcursion, vertex(2).distanceTo(forearmRest));
  }
  expect(excursion).toBeGreaterThan(0.1);
  expect(forearmExcursion).toBeGreaterThan(0.03);
  expect(vertex(1).distanceTo(palmRest)).toBeLessThan(1e-6);
});
