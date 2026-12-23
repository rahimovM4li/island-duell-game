import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { SoldierGunHold } from '../client/src/soldier-gun-hold';
import { firstPersonWeapon, reloadPose } from '../client/src/first-person-weapon';

function actor(weaponType: 'pistol' | 'rifle' | 'shotgun' | 'sniper') {
  const root = new THREE.Group(), chest = new THREE.Bone();
  chest.name = 'DEF-Chest'; chest.position.y = 1.3; root.add(chest);
  const hands = ['L', 'R'].map((suffix, i) => {
    const side = i ? 1 : -1;
    const arm = new THREE.Bone(), forearm = new THREE.Bone(), hand = new THREE.Bone();
    arm.name = `DEF-arm${suffix}`; forearm.name = `DEF-lowerarm${suffix}`; hand.name = `DEF-hand${suffix}`;
    arm.position.set(side * 0.22, 0.2, 0); forearm.position.set(side * 0.06, -0.33, 0); hand.position.set(side * 0.04, -0.30, 0);
    chest.add(arm); arm.add(forearm); forearm.add(hand);
    arm.userData.armRestQuaternion = arm.quaternion.clone(); forearm.userData.armRestQuaternion = forearm.quaternion.clone();
    return hand;
  });
  const socket = new THREE.Group(); socket.scale.setScalar(0.48); socket.add(firstPersonWeapon(weaponType)!); hands[1].add(socket);
  return { root, chest, hands, socket, hold: new SoldierGunHold(root) };
}

describe('remote gun grip constraints', () => {
  it('raises the entire hold around the shoulders instead of bending only the wrists', () => {
    const poses = [-1.1, 0, 1.1].map(pitch => {
      const { root, hands, socket, hold } = actor('rifle');
      for (let frame = 0; frame < 120; frame++) hold.update(1 / 60, socket, {
        pistol: false, aiming: 1, sprinting: false, speed: 0, pitch, reloadProgress: -1, recoil: 0, weight: 1,
      });
      return { height: socket.getObjectByName('weapon-primary-grip')!.getWorldPosition(new THREE.Vector3()).y,
        wrists: hands.map(hand => {
          const direction = hand.getWorldPosition(new THREE.Vector3()).sub(hand.parent!.getWorldPosition(new THREE.Vector3()));
          return direction.angleTo(new THREE.Vector3(0, 1, 0).applyQuaternion(hand.getWorldQuaternion(new THREE.Quaternion())));
        }) };
    });
    expect(poses[2].height).toBeGreaterThan(poses[1].height + 0.2);
    // The down pose also moves in front of the vest, shortening the arc.
    expect(poses[0].height).toBeLessThan(poses[1].height - 0.15);
    for (const pose of poses) for (const wrist of pose.wrists) {
      expect(wrist).toBeLessThan(Math.PI / 4);
    }
  });

  it.each(['standing', 'crouched', 'prone'] as const)('matches the server shot direction when aiming %s', stance => {
    const { root, socket, hold } = actor('rifle');
    const yaw = 2.2;
    root.rotation.set(stance === 'prone' ? -Math.PI / 2 : stance === 'crouched' ? -0.12 : 0,
      yaw, stance === 'prone' ? 0 : 0.07, 'YXZ');
    for (const pitch of [-0.65, 0, 0.65]) {
      for (let frame = 0; frame < 60; frame++) hold.update(1 / 60, socket, {
        stance, pistol: false, aiming: 1, sprinting: false, speed: 0, pitch, reloadProgress: -1, recoil: 0, weight: 1,
      });
      // Same -Z forward axis and positive elevation as Game's hitscan ray.
      const cp = Math.cos(pitch);
      const expected = new THREE.Vector3(-Math.sin(yaw) * cp, Math.sin(pitch), -Math.cos(yaw) * cp);
      const muzzle = socket.getObjectByName('muzzle')!.getWorldPosition(new THREE.Vector3());
      const barrel = socket.getObjectByName('barrel')!.getWorldPosition(new THREE.Vector3());
      expect(muzzle.sub(barrel).angleTo(expected)).toBeLessThan(0.001);
    }
  });

  it('keeps the support palm on the rifle from the first equip frame', () => {
    const { hands, socket, hold } = actor('rifle');
    for (let frame = 1; frame <= 60; frame++) {
      hold.update(1 / 120, socket, { pistol: false, aiming: 0, sprinting: false, speed: 0,
        pitch: 0, reloadProgress: -1, recoil: 0, weight: 1 - Math.exp(-13 * frame / 120) });
      const palm = hands[0].localToWorld(new THREE.Vector3(0, 0.085, -0.018));
      expect(palm.distanceTo(socket.getObjectByName('weapon-support-grip')!.getWorldPosition(new THREE.Vector3())))
        .toBeLessThan(0.004);
    }
  });

  it('brings the muzzle out of sprint carry when firing without aiming', () => {
    const { socket, hold } = actor('rifle');
    const state = { pistol: false, aiming: 0, sprinting: true, speed: 9, pitch: 0.1, reloadProgress: -1, recoil: 0, weight: 1 };
    for (let frame = 0; frame < 60; frame++) hold.update(1 / 60, socket, state);
    const direction = () => socket.getWorldDirection(new THREE.Vector3()).negate();
    expect(direction().y).toBeLessThan(-0.2);
    for (let frame = 0; frame < 4; frame++) hold.update(1 / 60, socket, { ...state, firing: true });
    expect(direction().y).toBeCloseTo(Math.sin(state.pitch), 1);
  });

  it('applies the firing impulse after carry smoothing so its attack is not filtered away', () => {
    const { socket, hold } = actor('rifle');
    const state = { pistol: false, aiming: 1, sprinting: false, speed: 0, pitch: 0, reloadProgress: -1, recoil: 0, weight: 1 };
    for (let frame = 0; frame < 120; frame++) hold.update(1 / 60, socket, state);
    const rest = socket.getWorldQuaternion(new THREE.Quaternion());
    hold.update(1 / 120, socket, { ...state, recoil: 0.08 });
    expect(rest.angleTo(socket.getWorldQuaternion(new THREE.Quaternion()))).toBeGreaterThan(0.075);
    hold.update(1 / 60, socket, state);
    expect(rest.angleTo(socket.getWorldQuaternion(new THREE.Quaternion()))).toBeLessThan(1e-6);
  });

  it.each(['pistol', 'rifle', 'shotgun', 'sniper'] as const)('%s keeps elbows beside or in front of the torso', type => {
    const { root, hands, socket, hold } = actor(type);
    for (let frame = 0; frame < 120; frame++) {
      hold.update(1 / 60, socket, { pistol: type === 'pistol', aiming: frame > 60 ? 1 : 0,
        sprinting: false, speed: 4, pitch: 0, reloadProgress: -1, recoil: 0, weight: 1 });
      const left = root.worldToLocal(hands[0].parent!.getWorldPosition(new THREE.Vector3()));
      const right = root.worldToLocal(hands[1].parent!.getWorldPosition(new THREE.Vector3()));
      // An elbow in front of the vest is valid. Requiring both elbows to be
      // wider than the shoulders rewarded an unnatural flared arm pose.
      for (const elbow of [left, right]) {
        const clearance = (elbow.x / 0.19) ** 2 + (elbow.z / 0.14) ** 2;
        expect(clearance, 'elbow must clear the torso cross-section').toBeGreaterThan(1);
      }
    }
  });
  it.each(['pistol', 'rifle', 'shotgun', 'sniper'] as const)('%s keeps both palms on the moving weapon at arbitrary headings', type => {
    const { root, chest, hands, socket, hold } = actor(type);
    for (let frame = 0; frame < 180; frame++) {
      const t = frame / 60;
      root.position.set(t, 0.1, -t * 3); root.rotation.y = t * 0.8;
      chest.rotation.set(Math.sin(t * 12) * 0.08, Math.sin(t * 6) * 0.12, 0);
      chest.position.y = 1.3 + Math.sin(t * 12) * 0.025;
      hold.update(1 / 60, socket, { pistol: type === 'pistol', aiming: frame > 120 ? 1 : 0,
        sprinting: frame > 60 && frame <= 120, speed: 6.3, pitch: 0.12, reloadProgress: -1, recoil: 0, weight: 1 });
      root.updateMatrixWorld(true);
      for (const [i, name] of ['weapon-support-grip', 'weapon-primary-grip'].entries()) {
        const palm = hands[i].localToWorld(new THREE.Vector3(0, 0.085, -0.018));
        const grip = socket.getObjectByName(name)!.getWorldPosition(new THREE.Vector3());
        expect(palm.distanceTo(grip), `${type} frame ${frame}, hand ${i}`).toBeLessThan(0.004);
      }
    }
  });

  it.each(['pistol', 'rifle', 'shotgun', 'sniper'] as const)('%s follows moving reload parts without folding the support wrist', type => {
    const { hands, socket, hold } = actor(type);
    for (let frame = 0; frame <= 120; frame++) {
      const progress = frame / 120, pose = reloadPose(progress);
      const magazine = socket.getObjectByName('moving-magazine')!;
      magazine.position.y = -pose.magazine * 0.52;
      magazine.rotation.z = -pose.magazine * 0.15;
      socket.getObjectByName('moving-bolt')!.position.z = pose.bolt * 0.13;
      hold.update(1 / 60, socket, { pistol: type === 'pistol', aiming: 0,
        sprinting: false, speed: 0, pitch: 0, reloadProgress: progress, recoil: 0, weight: 1 });
      const target = socket.getObjectByName('weapon-support-grip')!.getWorldPosition(new THREE.Vector3())
        .lerp(socket.getObjectByName('weapon-magazine-grip')!.getWorldPosition(new THREE.Vector3()), pose.magazineHand)
        .lerp(socket.getObjectByName('weapon-bolt-grip')!.getWorldPosition(new THREE.Vector3()), pose.boltHand);
      expect(hands[0].localToWorld(new THREE.Vector3(0, 0.085, -0.018)).distanceTo(target)).toBeLessThan(0.004);
      const direction = hands[0].getWorldPosition(new THREE.Vector3())
        .sub(hands[0].parent!.getWorldPosition(new THREE.Vector3()));
      expect(direction.angleTo(new THREE.Vector3(0, 1, 0)
        .applyQuaternion(hands[0].getWorldQuaternion(new THREE.Quaternion())))).toBeLessThan(Math.PI / 4);
    }
  });
});
