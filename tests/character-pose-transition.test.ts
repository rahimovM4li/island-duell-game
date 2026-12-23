import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { CharacterPoseTransition } from '../client/src/character-pose-transition';

describe('rendered character pose transitions', () => {
  it('crossfades actual retargeted bones when the stance system replaces a gait pose', () => {
    const root = new THREE.Group();
    const thigh = new THREE.Bone(); thigh.name = 'DEF-legL'; root.add(thigh);
    const transition = new CharacterPoseTransition(root);
    transition.begin('standing');
    thigh.rotation.set(0.4, 0.3, -0.2);
    root.position.y = 1.02;
    transition.remember(1);
    const visible = thigh.quaternion.clone();
    transition.begin('crouched');
    thigh.rotation.set(-0.7, 0, 0);
    root.position.y = 0.7;
    transition.apply(0, 1);
    expect(thigh.quaternion.angleTo(visible)).toBeLessThan(0.000001);
    expect(root.position.y).toBeCloseTo(1.02);
    thigh.rotation.set(-0.7, 0, 0);
    transition.apply(0.2, 1);
    expect(thigh.rotation.x).toBeCloseTo(-0.7);
  });

  it('continues from the last rendered pose when a transition is interrupted', () => {
    const root = new THREE.Group();
    const pelvis = new THREE.Bone(); pelvis.name = 'DEF-pelvis'; root.add(pelvis);
    const transition = new CharacterPoseTransition(root);
    transition.begin('standing'); transition.remember(0);
    transition.begin('prone'); pelvis.rotation.x = 1; root.rotation.x = -1.5;
    transition.apply(0.08, 0); transition.remember(0);
    const visible = pelvis.quaternion.clone(); const pitch = root.rotation.x;
    transition.begin('airborne'); pelvis.rotation.x = -0.5; root.rotation.x = 0;
    transition.apply(0, 0);
    expect(pelvis.quaternion.angleTo(visible)).toBeLessThan(0.000001);
    expect(root.rotation.x).toBeCloseTo(pitch);
  });

  it('leaves normal planted locomotion untouched and does not smooth network yaw', () => {
    const root = new THREE.Group(); const transition = new CharacterPoseTransition(root);
    transition.begin('standing'); transition.remember(0);
    transition.begin('standing'); root.rotation.y = 2; root.position.y = -0.05;
    transition.apply(1 / 60, 0);
    expect(root.position.y).toBe(-0.05);
    expect(root.rotation.y).toBe(2);
  });
});
