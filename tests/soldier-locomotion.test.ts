import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { SoldierLocomotion, type FootGroundSampler } from '../client/src/soldier-locomotion';

function character(ground?: FootGroundSampler) {
  const root = new THREE.Group();
  const chains = [-1, 1].map(side => {
    const thigh = new THREE.Bone(), shin = new THREE.Bone(), foot = new THREE.Bone();
    thigh.position.set(side * 0.12, 1.115, 0);
    shin.position.set(0, -0.545, 0);
    foot.position.set(0, -0.46, 0);
    root.add(thigh); thigh.add(shin); shin.add(foot);
    return [thigh, shin, foot] as [THREE.Bone, THREE.Bone, THREE.Bone];
  });
  return { root, feet: chains.map(chain => chain[2]), gait: new SoldierLocomotion(root, chains, ground) };
}

describe('soldier planted-foot locomotion', () => {
  it.each([30, 60, 120])('rolls the ankle over stable heel/toe contacts at %i fps', fps => {
    const { root, feet, gait } = character();
    let previous: ReturnType<SoldierLocomotion['reviewContacts']> = [];
    const kinds = new Set<string>();
    let heelLift = 0, toeLift = 0, contacts = 0;
    for (let frame = 0; frame < fps * 4; frame++) {
      root.position.set(0, 0.1, -frame * 2 / fps);
      gait.update(1 / fps, 0.1, new THREE.Vector3(0, 0, -2), false);
      const current = gait.reviewContacts();
      if (frame > fps) current.forEach((contact, i) => {
        if (contact.kind === 'none') return;
        kinds.add(contact.kind);
        expect(contact.actual.distanceTo(contact.expected)).toBeLessThan(0.002);
        expect(Math.abs(contact.actual.y)).toBeLessThan(0.002);
        if (previous[i].kind === contact.kind) {
          expect(contact.actual.distanceTo(previous[i].actual)).toBeLessThan(0.002);
          contacts++;
        }
        const heel = feet[i].localToWorld(new THREE.Vector3(0, -0.11, 0.07));
        const toe = feet[i].localToWorld(new THREE.Vector3(0, -0.11, -0.272));
        expect(Math.min(heel.y, toe.y)).toBeGreaterThan(-0.002);
        if (contact.kind === 'toe') heelLift = Math.max(heelLift, heel.y);
        if (contact.kind === 'heel') toeLift = Math.max(toeLift, toe.y);
      });
      previous = current;
    }
    expect([...kinds].sort()).toEqual(['flat', 'heel', 'toe']);
    expect(heelLift).toBeGreaterThan(0.10);
    expect(toeLift).toBeGreaterThan(0.015);
    expect(contacts).toBeGreaterThan(fps);
  });
  it('can resume movement during a stopping step without snapping a foot', () => {
    const { root, feet, gait } = character();
    let z = 0, previous: THREE.Vector3[] = [];
    for (let frame = 0; frame < 240; frame++) {
      const speed = frame > 60 && frame % 36 < 6 ? 0 : 4;
      z -= speed / 60; root.position.set(0, 0.1, z);
      gait.update(1 / 60, 0.1, new THREE.Vector3(0, 0, -speed), false);
      const current = feet.map(foot => foot.getWorldPosition(new THREE.Vector3()));
      if (frame > 30) current.forEach((foot, i) => {
        // A recovery foot moves faster than the root; reject teleports while
        // allowing the first accelerated stride (under 14.4 m/s at 60 Hz).
        expect(foot.distanceTo(previous[i]), `restart frame ${frame}, foot ${i}`).toBeLessThan(0.24);
      });
      previous = current;
    }
  });
  it('plants on the sampled slope instead of moving a stance foot with the actor height', () => {
    const normal = new THREE.Vector3(0, 1, 0.15).normalize();
    const { root, feet, gait } = character((x, z) => ({ height: -z * 0.15, normal }));
    let previous: THREE.Vector3[] = [], contacts = 0;
    for (let frame = 0; frame < 240; frame++) {
      const z = -frame * 2 / 60, y = -z * 0.15 + 0.1;
      root.position.set(0, y, z);
      gait.update(1 / 60, y, new THREE.Vector3(0, 0, -2), false);
      const points = feet.map(foot => foot.getWorldPosition(new THREE.Vector3()));
      if (frame > 60) points.forEach((point, i) => {
        const contact = Math.abs(point.y - (-point.z * 0.15 + 0.11)) < 1e-4;
        const wasContact = Math.abs(previous[i].y - (-previous[i].z * 0.15 + 0.11)) < 1e-4;
        if (contact && wasContact) {
          expect(point.distanceTo(previous[i])).toBeLessThan(0.002);
          contacts++;
        }
      });
      previous = points;
    }
    expect(contacts).toBeGreaterThan(40);
  });
  it('keeps both the position and rotation of a planted boot while rounding a corner', () => {
    const { root, feet, gait } = character();
    let x = 0, z = 0, contacts = 0;
    let previous: Array<{ position: THREE.Vector3; rotation: THREE.Quaternion }> = [];
    for (let frame = 0; frame < 240; frame++) {
      const yaw = frame / 60 * 0.6;
      const velocity = new THREE.Vector3(-Math.sin(yaw) * 4, 0, -Math.cos(yaw) * 4);
      x += velocity.x / 60; z += velocity.z / 60;
      root.position.set(x, 0.1, z); root.rotation.y = yaw;
      gait.update(1 / 60, 0.1, velocity, false);
      const current = feet.map(foot => ({ position: foot.getWorldPosition(new THREE.Vector3()),
        rotation: foot.getWorldQuaternion(new THREE.Quaternion()) }));
      if (frame > 60) current.forEach((foot, i) => {
        if (Math.abs(foot.position.y - 0.11) < 1e-5 && Math.abs(previous[i].position.y - 0.11) < 1e-5) {
          expect(foot.position.distanceTo(previous[i].position)).toBeLessThan(0.002);
          expect(foot.rotation.angleTo(previous[i].rotation)).toBeLessThan(0.001);
          contacts++;
        }
      });
      previous = current;
    }
    expect(contacts).toBeGreaterThan(30);
  });
  it('leans and steps in the same local direction at every world heading', () => {
    const reference = character();
    const rotated = character();
    const turn = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI * 0.7);
    for (let frame = 0; frame < 180; frame++) {
      const position = new THREE.Vector3(0, 0.1, -frame * 4 / 60);
      const velocity = new THREE.Vector3(0, 0, -4);
      reference.root.position.copy(position);
      rotated.root.position.copy(position.clone().applyQuaternion(turn));
      rotated.root.rotation.y = Math.PI * 0.7;
      reference.gait.update(1 / 60, 0.1, velocity, false);
      rotated.gait.update(1 / 60, 0.1, velocity.clone().applyQuaternion(turn), false);
      if (frame < 30) continue;
      for (let i = 0; i < 2; i++) {
        const expected = reference.feet[i].getWorldPosition(new THREE.Vector3()).applyQuaternion(turn);
        expect(rotated.feet[i].getWorldPosition(new THREE.Vector3()).distanceTo(expected)).toBeLessThan(0.001);
      }
      const expectedUp = new THREE.Vector3(0, 1, 0).applyQuaternion(reference.root.quaternion).applyQuaternion(turn);
      const actualUp = new THREE.Vector3(0, 1, 0).applyQuaternion(rotated.root.quaternion);
      expect(actualUp.distanceTo(expectedUp)).toBeLessThan(0.001);
    }
  });
  it('lifts the recovering foot when stopping instead of dragging both soles to idle', () => {
    const { root, feet, gait } = character();
    let previous: THREE.Vector3[] = [];
    for (let frame = 0; frame < 180; frame++) {
      root.position.set(0, 0.1, -Math.min(frame, 90) * 4 / 60);
      gait.update(1 / 60, 0.1, new THREE.Vector3(0, 0, frame < 90 ? -4 : 0), false);
      const current = feet.map(foot => foot.getWorldPosition(new THREE.Vector3()));
      if (frame > 90) current.forEach((point, i) => {
        if (point.y < 0.115 && previous[i].y < 0.115) {
          expect(Math.hypot(point.x - previous[i].x, point.z - previous[i].z),
            `frame ${frame}, foot ${i}, ${previous[i].toArray()} -> ${point.toArray()}`).toBeLessThan(0.012);
        }
      });
      previous = current;
    }
  });
  it.each([-4, 4])('keeps lateral steps low and prevents crossed feet at %i m/s', vx => {
    const { root, feet, gait } = character();
    for (let frame = 0; frame < 240; frame++) {
      root.position.set(vx * frame / 60, 0.1, 0);
      gait.update(1 / 60, 0.1, new THREE.Vector3(vx, 0, 0), false);
      const [left, right] = feet.map(foot => foot.getWorldPosition(new THREE.Vector3()));
      if (frame < 60) continue;
      expect(right.x - left.x).toBeGreaterThan(0.10);
      expect(right.x - left.x).toBeLessThan(0.80);
      expect(Math.max(left.y, right.y)).toBeLessThan(0.20);
      expect(root.position.y).toBeGreaterThan(-0.10);
    }
  });
  it.each([30, 60, 120])('keeps contact feet still in world space at %i fps', fps => {
    for (const [vx, vz, sprint] of [[0, -2, false], [0, -6.3, false], [0, -9, true], [0, 3, false], [4, 0, false]] as const) {
      const { root, feet, gait } = character();
      const velocity = new THREE.Vector3(vx, 0, vz);
      let previous: THREE.Vector3[] = [], contacts = 0;
      for (let frame = 0; frame < fps * 4; frame++) {
        root.position.set(vx * frame / fps, 0.1, vz * frame / fps);
        gait.update(1 / fps, 0.1, velocity, sprint);
        root.updateMatrixWorld(true);
        const current = feet.map(foot => foot.getWorldPosition(new THREE.Vector3()));
        if (frame > fps) current.forEach((point, i) => {
          expect(point.y).toBeGreaterThanOrEqual(0.11 - 0.001);
          if (Math.abs(point.y - 0.11) < 1e-5 && Math.abs(previous[i].y - 0.11) < 1e-5) {
            expect(point.distanceTo(previous[i])).toBeLessThan(0.002);
            contacts++;
          }
        });
        previous = current;
      }
      expect(contacts).toBeGreaterThan(fps / 2);
    }
  });

  it('settles when rendered movement stops even if the latest snapshot still says running', () => {
    const { root, feet, gait } = character();
    const staleVelocity = new THREE.Vector3(0, 0, -6.3);
    for (let frame = 0; frame < 120; frame++) {
      root.position.set(0, 0.1, -Math.min(frame, 40) * 6.3 / 60);
      gait.update(1 / 60, 0.1, staleVelocity, false);
    }
    const positions = feet.map(foot => foot.getWorldPosition(new THREE.Vector3()));
    expect(positions[0].z).toBeCloseTo(root.position.z, 3);
    expect(positions[1].z).toBeCloseTo(root.position.z, 3);
    expect(root.position.y).toBeCloseTo(0, 3);
  });

  it('resets world-space foot anchors after a teleport', () => {
    const { root, feet, gait } = character();
    gait.update(1 / 60, 0.1, new THREE.Vector3(), false);
    root.position.set(30, 0.1, -40);
    gait.update(1 / 60, 0.1, new THREE.Vector3(), false);
    for (const foot of feet) expect(foot.getWorldPosition(new THREE.Vector3()).distanceTo(root.position)).toBeLessThan(1.1);
  });
});
