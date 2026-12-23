import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { generateWorld } from '@shared/worldgen';
import { buildCentralIsland } from '../client/src/central-island-model';
import { buildCombatScenery } from '../client/src/combat-scenery';
import { kitMaterial } from '../client/src/environment-kit';

describe('kit-built central island', () => {
  it('stays within its triangle and draw-call budget, sharing the kit material', () => {
    const plaza = buildCentralIsland(generateWorld(42, 3));
    const meshes: THREE.Mesh[] = [];
    plaza.traverse((object) => { if (object instanceof THREE.Mesh) meshes.push(object); });
    expect(plaza.name).toBe('middle-island');
    expect(meshes.length).toBeLessThanOrEqual(3);
    expect(meshes.every((mesh) => mesh.material === kitMaterial())).toBe(true);
    const triangles = meshes.reduce((sum, mesh) => sum + mesh.geometry.getAttribute('position').count / 3, 0);
    expect(triangles).toBeLessThanOrEqual(25_000);
  });

  it('covers every plaza collider with visible geometry', () => {
    const gen = generateWorld(7, 3);
    const plaza = buildCentralIsland(gen);
    const structures = plaza.getObjectByName('middle-island-structures') as THREE.Mesh;
    const position = structures.geometry.getAttribute('position');
    const points = Array.from({ length: position.count }, (_, i) => new THREE.Vector3().fromBufferAttribute(position, i));
    for (const s of gen.centralStructures) {
      if (/^(Combat_|Poi_)/.test(s.name)) continue;
      // Some vertex of the merged mesh must sit near the top of every proxy.
      const top = s.y + s.h / 2;
      const near = points.some((p) => Math.hypot(p.x - s.x, p.z - s.z) < 1.2 * Math.max(s.shape === 'box' ? Math.max(s.w, s.d) : s.radius * 2, 1)
        && Math.abs(p.y - top) < 0.08);
      expect(near, s.name).toBe(true);
    }
  });

  it('batches combat cover into a few kit meshes with exact invisible proxies', () => {
    const scenery = buildCombatScenery(generateWorld(42, 3));
    let visible = 0;
    scenery.traverse((object) => { if (object instanceof THREE.Mesh && object.visible) visible++; });
    expect(visible).toBeLessThanOrEqual(4);
    expect(scenery.getObjectByName('poi-bunker')?.getObjectByName('bunker_roof')).toBeDefined();
  });
});
