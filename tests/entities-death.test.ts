import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { Entities } from '../client/src/entities';

describe('remote elimination presentation', () => {
  it.each(['round', 'respawn'])('clears combat pulses and the previous pose after a %s reset', (kind) => {
    const scene = new THREE.Scene();
    const entities = new Entities(scene, new THREE.PerspectiveCamera(), 2);
    entities.ensurePlayer('rival', 0);
    entities.updatePlayer('rival', 0, 0, 0, 0, 0, true, 'rifle', false, true, true, false,
      { speed: 1.8, grounded: true, reloading: true });
    entities.update(1, 1);
    entities.triggerPlayerFire('rival');
    entities.triggerPlayerMelee('rival');
    entities.flashPlayer('rival', false);
    entities.update(1 / 60, 1);
    expect(entities.characterReviewStats()[0].action).toBe('hit');
    if (kind === 'round') entities.resetPlayerAnimations();
    else entities.updatePlayer('rival', 0, 0, 0, 0, 0, false, 'rifle', false, false, false);
    entities.updatePlayer('rival', 0, 0, 0, 0, 0, true, 'rifle', false, false, false, false,
      { speed: 0, grounded: true, reloading: false });
    for (let i = 0; i < 30; i++) {
      entities.update(1 / 60, 2 + i / 60);
      expect(entities.characterReviewStats()[0]).toMatchObject({ action: 'none', locomotion: 'idle' });
      const rig = scene.children.find(child => child.type === 'Group')!;
      expect(Math.abs(rig.rotation.x)).toBeLessThan(.01);
    }
    entities.dispose();
  });

  it('shows remote names only while spectating and hides them for eliminated players', () => {
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera();
    const entities = new Entities(scene, camera, 2);
    entities.ensurePlayer('rival', 0, 'Rival');
    entities.updatePlayer('rival', 1, 0, 2, 0, 0, true, 'rifle', false, false, false);

    expect(entities.spectatorLabelStats()).toEqual({ enabled: false, total: 1, visible: 0 });
    entities.setSpectatorLabels(true);
    expect(entities.spectatorLabelStats()).toEqual({ enabled: true, total: 1, visible: 1 });

    entities.updatePlayer('rival', 1, 0, 2, 0, 0, false, 'rifle', false, false, false);
    expect(entities.spectatorLabelStats()).toEqual({ enabled: true, total: 1, visible: 0 });
    entities.dispose();
  });

  it('poses a scoped sniper flat on the stomach with centered rifle and supported arms', () => {
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera();
    const entities = new Entities(scene, camera, 3);
    entities.ensurePlayer('sniper', 0);
    const rig = scene.children.find((child) => child.type === 'Group')!;
    const weapon = rig.getObjectByName('player_weapon_socket')!;
    const armLeft = rig.getObjectByName('player_arm_l_pivot')!;
    const armRight = rig.getObjectByName('player_arm_r_pivot')!;

    entities.updatePlayer(
      'sniper', 0, 0, 0, 0, 0, true, 'sniper', false, true, true, false,
    );
    entities.update(1, 1);

    // The body lies flat: head and boots at almost the same height, head forward.
    rig.updateMatrixWorld(true);
    const at = (name: string) => rig.getObjectByName(name)!.getWorldPosition(new THREE.Vector3());
    const head = at('player_head');
    const boot = at('player_foot_l');
    expect(Math.abs(head.y - boot.y)).toBeLessThan(0.35);
    expect(head.y).toBeLessThan(0.6);
    expect(head.z).toBeLessThan(boot.z - 1.2);
    // The rifle rests ahead of the face, near the centre line, both hands on it.
    const gun = weapon.getWorldPosition(new THREE.Vector3());
    expect(gun.z).toBeLessThan(head.z);
    expect(Math.abs(gun.x)).toBeLessThan(0.2);
    const support = weapon.getObjectByName('weapon-support-grip');
    const primary = weapon.getObjectByName('weapon-primary-grip');
    if (support) expect(at('player_grip_l').distanceTo(support.getWorldPosition(new THREE.Vector3()))).toBeLessThan(0.25);
    if (primary) expect(at('player_grip_r').distanceTo(primary.getWorldPosition(new THREE.Vector3()))).toBeLessThan(0.05);
    expect(armLeft.parent).toBeTruthy();
    expect(armRight.parent).toBeTruthy();
    entities.dispose();
  });

  it('aligns a prone sniper body with its actual yaw instead of leaving it diagonally skewed', () => {
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera();
    const entities = new Entities(scene, camera, 4);
    entities.ensurePlayer('yaw-sniper', 0);
    const rig = scene.children.find((child) => child.type === 'Group')!;
    const head = rig.getObjectByName('player_head')!;
    const yaw = Math.PI / 3;

    entities.updatePlayer(
      'yaw-sniper', 0, 0, 0, yaw, 0, true, 'sniper', false, true, true, false,
    );
    entities.update(1, 1);
    rig.updateMatrixWorld(true);
    const headWorld = head.getWorldPosition(new THREE.Vector3());
    const proneAxis = new THREE.Vector2(headWorld.x - rig.position.x, headWorld.z - rig.position.z).normalize();
    const expectedForward = new THREE.Vector2(-Math.sin(yaw), -Math.cos(yaw));

    expect(proneAxis.dot(expectedForward)).toBeGreaterThan(0.98);
    expect(rig.rotation.z).toBeCloseTo(0, 4);
    entities.dispose();
  });

  it('shows the helmet only while the remote player has one equipped', () => {
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera();
    const entities = new Entities(scene, camera, 5);
    entities.ensurePlayer('armored', 0);
    const rig = scene.children.find((child) => child.type === 'Group')!;
    const helmet = rig.getObjectByName('player_helmet')!;

    entities.updatePlayer(
      'armored', 0, 0, 0, 0, 0, true, 'rifle', false, false, false, false,
    );
    expect(helmet.visible).toBe(false);

    entities.updatePlayer(
      'armored', 0, 0, 0, 0, 0, true, 'rifle', false, false, false, true,
    );
    expect(helmet.visible).toBe(true);

    entities.breakHelmet('armored');
    expect(helmet.visible).toBe(false);
    entities.dispose();
  });

  it('makes a flash-affected opponent face visibly self-lit for remote players', () => {
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera();
    const entities = new Entities(scene, camera, 6);
    entities.ensurePlayer('flashed-opponent', 0);
    const rig = scene.children.find((child) => child.type === 'Group')!;
    const head = rig.getObjectByName('player_head') as THREE.Mesh;
    const material = head.material as THREE.MeshLambertMaterial | THREE.MeshStandardMaterial;
    const baseIntensity = material.emissiveIntensity;

    entities.updatePlayer(
      'flashed-opponent', 0, 0, 0, 0, 0, true, 'rifle', false, false, false, false,
      { flashIntensity: 1 },
    );
    entities.update(0.25, 0.25);

    expect(material.emissiveIntensity).toBeGreaterThan(baseIntensity + 2);
    expect(material.emissive.r).toBeGreaterThan(0.8);
    expect(material.emissive.g).toBeGreaterThan(0.8);
    entities.dispose();
  });

  it('keeps the victim visible while it falls and hides it after the animation', () => {
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera();
    const entities = new Entities(scene, camera, 7);
    entities.ensurePlayer('victim', 0);
    entities.updatePlayer('victim', 2, 3, 4, 0, 0, true, 'rifle', false, false, false);
    const rig = scene.children.find((child) => child.type === 'Group')!;

    entities.playElimination('victim', true);
    entities.update(0.6, 0.6);
    expect(rig.visible).toBe(true);
    expect(Math.abs(rig.rotation.z)).toBeGreaterThan(0.2);

    entities.update(0.9, 1.5);
    expect(rig.visible).toBe(false);
    entities.dispose();
  });

  it('creates a local third-person winner, plays the celebration, and removes the proxy', () => {
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera();
    const entities = new Entities(scene, camera, 11);

    const proxyId = entities.startVictoryCelebration(
      'local-player', true, 4, 2, -3, Math.PI / 3, 1, 'rifle', false,
    );
    expect(proxyId).toBe('__victory_local-player');
    const winner = scene.children.find((child) => child.type === 'Group')!;
    expect(winner.visible).toBe(true);

    entities.setVictoryDanceWeight(1);
    entities.update(0.22, 0.22);
    expect(winner.position.y).toBeCloseTo(2);
    const rightArm = winner.getObjectByName('player_arm_r_pivot')!;
    const armBeforeGesture = rightArm.rotation.z;
    entities.update(1.5, 1.72);
    expect(rightArm.rotation.z).toBeGreaterThan(armBeforeGesture + 0.5);
    expect(winner.position.y).toBeCloseTo(2);

    entities.endVictoryCelebration();
    expect(scene.children).not.toContain(winner);
    entities.dispose();
  });
});
