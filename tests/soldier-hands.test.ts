import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { SoldierHands, attachSoldierKnife } from '../client/src/soldier-hands';
import { meleeEnvelope, weaponRecoil } from '../client/src/first-person-weapon';
import { knifePose } from '../client/src/butterfly-knife';

describe('hand contact and animation rhythm', () => {
  it('uses absolute finger poses without accumulating curl across frames', () => {
    const root = new THREE.Group();
    const finger = new THREE.Bone(); finger.name = 'DEF-finger02R';
    root.add(finger);
    const hands = new SoldierHands(root);
    for (let i = 0; i < 300; i++) hands.update(1 / 60, 0.5, 1);
    const closed = finger.quaternion.clone();
    for (let i = 0; i < 300; i++) hands.update(1 / 60, 0.5, 1);
    expect(finger.quaternion.angleTo(closed)).toBeLessThan(1e-6);
    expect(finger.rotation.x).toBeLessThan(-0.8);
    expect(finger.rotation.x).toBeGreaterThan(-1);
    for (let i = 0; i < 300; i++) hands.update(1 / 60, 0, 0);
    expect(finger.quaternion.angleTo(new THREE.Quaternion())).toBeLessThan(1e-6);
  });

  it('isolates the trigger pull from the other curled fingers', () => {
    const root = new THREE.Group();
    const index = new THREE.Bone(), middle = new THREE.Bone();
    index.name = 'DEF-finger011R'; middle.name = 'DEF-finger08R';
    root.add(index, middle);
    const hands = new SoldierHands(root);
    hands.update(2, 1, 1, 0);
    const before = index.rotation.x, grip = middle.rotation.x;
    hands.update(1 / 60, 1, 1, 1);
    expect(index.rotation.x).toBeLessThan(before - 0.1);
    expect(middle.rotation.x).toBeCloseTo(grip);
    hands.update(1 / 60, 1, 1, 0);
    expect(index.rotation.x).toBeCloseTo(before);
  });

  it('keeps a scaled knife grip inside the hand while the wrist rotates', () => {
    const hand = new THREE.Group(), socket = new THREE.Group(), model = new THREE.Group();
    hand.add(socket); socket.add(model); socket.scale.setScalar(0.48); model.scale.set(0.65, 0.78, 0.72);
    const grip = new THREE.Object3D(); grip.name = 'knife-safe-grip'; grip.position.set(-0.058, -0.26, 0); model.add(grip);
    for (const yaw of [0, 0.4, -1.2, 2.7]) {
      hand.rotation.set(0.3, yaw, -0.8); hand.position.set(4, 1, 7);
      hand.updateMatrixWorld(true); attachSoldierKnife(socket); hand.updateMatrixWorld(true);
      const expected = hand.localToWorld(new THREE.Vector3(0, 0.085, -0.018));
      expect(grip.getWorldPosition(new THREE.Vector3()).distanceTo(expected)).toBeLessThan(1e-6);
    }
  });

  it('carries hinge velocity through passing poses and stops at the actual closed hold', () => {
    const velocity = (t: number) => (knifePose(t + 1e-6, true).blade - knifePose(t - 1e-6, true).blade) / 2e-6;
    // The current passing key is 0.18; 0.28 is inside the braking segment.
    expect(Math.abs(velocity(0.18))).toBeGreaterThan(1);
    expect(velocity(0.18 - 1e-4)).toBeCloseTo(velocity(0.18 + 1e-4), 1);
    expect(velocity(0.43)).toBeCloseTo(0, 6);
    expect(knifePose(0.99999, true).turn).toBeCloseTo(0, 6);
  });

  it('returns recoil and attacks to rest with a fast attack and longer recovery', () => {
    expect(weaponRecoil(0)).toBe(0); expect(weaponRecoil(1)).toBe(0);
    expect(weaponRecoil(0.2)).toBeCloseTo(1);
    expect(weaponRecoil(0.7)).toBeLessThan(0.1);
    expect(meleeEnvelope(0)).toBe(0); expect(meleeEnvelope(1)).toBe(0);
    expect(meleeEnvelope(0.32)).toBe(1);
  });
});
