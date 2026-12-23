import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { WEAPONS } from '@shared/constants';
import { butterflyKnife, knifePose, KNIFE_DRAW_SECONDS } from '../client/src/butterfly-knife';
import { Entities } from '../client/src/entities';
import { viewWeaponForInventory } from '../client/src/weapon-switch';

describe('permanent butterfly loadout', () => {
  it('carries continuous acceleration through the authored inspect beats', () => {
    const h = 1e-5;
    for (const t of [0.10, 0.18, 0.30, 0.36, 0.43, 0.55, 0.63, 0.71, 0.82]) {
      for (const channel of ['blade', 'bite', 'wrist', 'roll', 'arm'] as const) {
        const sample = (u: number) => knifePose(u, true)[channel];
        const left = (sample(t) - 2 * sample(t - h) + sample(t - 2 * h)) / h ** 2;
        const right = (sample(t + 2 * h) - 2 * sample(t + h) + sample(t)) / h ** 2;
        expect(Math.abs(left - right)).toBeLessThan(2);
      }
    }
  });
  it('preserves the visible pose when the knife slot is pressed during inspection', () => {
    const entities = new Entities(new THREE.Scene(), new THREE.PerspectiveCamera(), 42);
    entities.setViewWeapon('knife');
    entities.update(1, 1);
    entities.inspectKnife();
    entities.update(0.7, 1.7);
    const before = entities.viewmodelStats().knifeBladeAngle;
    entities.setViewWeapon('knife', true);
    entities.update(0, 1.7);
    const difference = entities.viewmodelStats().knifeBladeAngle - before;
    expect(Math.atan2(Math.sin(difference), Math.cos(difference))).toBeCloseTo(0, 6);
    entities.dispose();
  });
  it('restarts inspection on every press, including during equip, without interrupting attacks', () => {
    const entities = new Entities(new THREE.Scene(), new THREE.PerspectiveCamera(), 42);
    entities.setViewWeapon('knife');
    entities.update(0.2, 0.2);
    const equippedAngle = entities.viewmodelStats().knifeBladeAngle;
    entities.inspectKnife();
    entities.update(0, 0.2);
    expect(entities.viewmodelStats()).toMatchObject({ knifeInspecting: true, knifeProgress: 0 });
    expect(entities.viewmodelStats().knifeBladeAngle).toBeCloseTo(equippedAngle);
    for (let i = 0; i < 4; i++) {
      entities.update(0.6, 1 + i);
      expect(Math.abs(entities.viewmodelStats().knifeBladeAngle)).toBeGreaterThan(0.1);
      const beforeRestart = entities.viewmodelStats().knifeBladeAngle;
      entities.inspectKnife();
      entities.update(0, 1 + i);
      expect(entities.viewmodelStats()).toMatchObject({ knifeInspecting: true, knifeProgress: 0 });
      expect(entities.viewmodelStats().knifeBladeAngle).toBeCloseTo(beforeRestart);
    }
    entities.meleeSwing();
    entities.inspectKnife();
    expect(entities.viewmodelStats()).toMatchObject({ knifeAnimating: false, stabbing: true });
    entities.setViewWeapon('rifle');
    entities.inspectKnife();
    expect(entities.viewmodelStats().knifeInspecting).toBe(false);
    entities.dispose();
  });
  it('has exactly one melee weapon and resolves all four slots', () => {
    expect(Object.values(WEAPONS).filter(w => w.kind === 'melee').map(w => w.type)).toEqual(['knife']);
    const inv = { primary: { type: 'rifle' as const, mag: 20 }, secondary: { type: 'pistol' as const, mag: 7 }, activeThrow: 'smoke' as const };
    expect([1, 2, 3, 4].map(active => viewWeaponForInventory({ ...inv, active: active as 1 | 2 | 3 | 4 })))
      .toEqual(['knife', 'rifle', 'pistol', 'smoke']);
  });

  it('builds separate handles and a finite beveled blade with a restrained geometry budget', () => {
    const model = butterflyKnife();
    expect(model.getObjectByName('knife-safe-handle')).toBeDefined();
    expect(model.getObjectByName('knife-safe-grip')?.parent?.name).toBe('knife-safe-handle');
    expect(model.getObjectByName('knife-bite-pivot')?.parent?.name).toBe('knife-blade-pivot');
    let triangles = 0;
    model.traverse(o => {
      if (!(o instanceof THREE.Mesh)) return;
      const p = o.geometry.getAttribute('position');
      expect(Array.from(p.array).every(Number.isFinite)).toBe(true);
      triangles += (o.geometry.index?.count ?? p.count) / 3;
    });
    expect(triangles).toBeLessThan(12000);
    expect(new THREE.Box3().setFromObject(model).getSize(new THREE.Vector3()).length()).toBeLessThan(1.5);
  });

  it('opens on equip, interrupts inspection for a stab, and resets on a rapid firearm switch', () => {
    const entities = new Entities(new THREE.Scene(), new THREE.PerspectiveCamera(), 42);
    entities.setViewWeapon('knife');
    entities.update(0.16, 0.16);
    expect(entities.viewmodelStats().knifeBladeAngle).toBeGreaterThan(Math.PI);
    entities.update(KNIFE_DRAW_SECONDS, 1.08);
    expect(entities.viewmodelStats().knifeAnimating).toBe(false);
    entities.inspectKnife();
    entities.update(0.4, 1.48);
    expect(entities.viewmodelStats().knifeInspecting).toBe(true);
    entities.meleeSwing();
    entities.update(0.02, 1.5);
    expect(entities.viewmodelStats()).toMatchObject({ knifeAnimating: false, stabbing: true });
    expect(Math.abs(entities.viewmodelStats().knifeBladeAngle)).toBeGreaterThan(0);
    entities.update(0.09, 1.59);
    expect(entities.viewmodelStats().knifeBladeAngle).toBe(0);
    entities.setViewWeapon('rifle', true);
    entities.update(0.02, 1.52);
    expect(entities.viewmodelStats()).toMatchObject({ knifeAnimating: false, stabbing: false });
    entities.setViewWeapon('knife', true);
    expect(entities.viewmodelStats().knifeAnimating).toBe(true);
    entities.dispose();
  });

  it('keeps reduced-motion hinges still and finishes at the same open combat pose', () => {
    expect(knifePose(0.4, true, true)).toEqual(knifePose(-1));
    expect(knifePose(1)).toEqual(knifePose(-1));
    const end = knifePose(0.99999);
    expect(Math.cos(end.blade)).toBeCloseTo(1);
    expect(end.bite).toBeCloseTo(0);
    expect(knifePose(0).grip).toBe(0);
    expect(knifePose(0.4, true).grip).toBeGreaterThan(0.9);
    expect(knifePose(0.97, true).grip).toBe(0);
  });

  it('releases fingers before closing, visibly holds closed, then catches open', () => {
    expect(knifePose(0, true).blade).toBe(0);
    expect(knifePose(0.4, true).grip).toBeGreaterThan(0.9);
    const hold = knifePose(0.78, true);
    expect(hold.blade).toBeCloseTo(0);
    expect(hold.bite).toBeCloseTo(0);
    expect(hold.grip).toBe(0);
    expect(hold.inspect).toBeGreaterThan(0.9);
    expect(knifePose(0.98, true).inspect).toBeLessThan(hold.inspect);
    const closed = knifePose(0.43, true);
    expect(closed.blade).toBeCloseTo(-Math.PI);
    expect(closed.bite).toBeCloseTo(-Math.PI);
    expect(closed.grip).toBe(1);
    expect(knifePose(0.13, true).grip).toBe(1);
    expect(knifePose(0.12).grip).toBe(1);
  });
});
