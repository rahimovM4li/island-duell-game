import * as THREE from 'three';
import { sampleHeight } from '@shared/terrain';
import type { WorldGen } from '@shared/worldgen';
import { KIT } from './environment-kit';
import {
  KitBatch, KitPiece, crateStack, hashName, masonryWall, mossPad, orient, timberBarricade, type CoverBox,
} from './central-island-model';

/**
 * Combat cover and the bunker shell, built from the shared block kit.
 *
 * Every visible solid uses exactly the position, orientation and outer box of
 * its Rapier collider (detail stays within ~3 cm; rubble and grass sit on the
 * ground around it). Each cover group keeps an invisible, exact 'solid-cover'
 * proxy for code and tests; all visible geometry is merged per site, so the
 * whole file costs three draw calls.
 */
export function buildCombatScenery(gen: WorldGen): THREE.Group {
  const root = new THREE.Group();
  root.name = 'combat-scenery';
  const proxyMaterial = new THREE.MeshBasicMaterial({ visible: false });
  const proxy = (parent: THREE.Object3D, name: string, w: number, h: number, d: number) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), proxyMaterial);
    mesh.name = name;
    mesh.visible = false;
    mesh.userData.authoritativeSolid = true;
    parent.add(mesh);
    return mesh;
  };
  const coverGroup = (name: string, x: number, y: number, z: number, w: number, h: number, d: number, yaw: number) => {
    const group = new THREE.Group();
    group.name = name;
    group.position.set(x, y, z); group.rotation.y = yaw;
    proxy(group, 'solid-cover', w, h, d);
    root.add(group);
  };

  for (const poi of gen.pois) {
    const base = sampleHeight(gen.params, poi.x, poi.z);
    const batch = new KitBatch();
    for (const p of poi.structures) {
      if (!p.name.startsWith('combat-cover')) continue;
      const y = base + (p.yOffset ?? 0) + p.h / 2;
      const name = `${poi.id}-${p.name}`;
      coverGroup(name, p.x, y, p.z, p.w, p.h, p.d, p.rotY);
      const box: CoverBox = { name, x: p.x, y, z: p.z, w: p.w, h: p.h, d: p.d, yaw: p.rotY };
      const o = orient(box, poi.x, poi.z);
      const ground = sampleHeight(gen.params, p.x, p.z) - y;
      const seed = hashName(name);
      const wooden = p.material === 'wood';
      const geometry = wooden
        ? (p.w < p.d ? crateStack(seed, o.L, o.H, o.T, ground) : timberBarricade(seed, o.L, o.H, o.T, { sandbags: true, ground, face: o.face }))
        : masonryWall(seed, o.L, o.H, o.T, { style: 'concrete', ground, face: o.face, rubble: true });
      batch.add(geometry, [p.x, y, p.z], o.yaw, 0, o.preYaw);
    }
    if (poi.id === 'bunker') {
      const bunker = new THREE.Group(); bunker.name = 'poi-bunker';
      // Authoritative shell solids: invisible exact proxies keep the part names;
      // the visible concrete shell is merged below.
      for (const p of poi.structures.filter(p => !p.name.startsWith('combat-cover') && !p.name.startsWith('poi-upgrade-'))) {
        const y = base + (p.yOffset ?? 0) + p.h / 2;
        const mesh = proxy(bunker, p.name, p.w, p.h, p.d);
        mesh.position.set(p.x, y, p.z);
        mesh.rotation.set(p.rotX ?? 0, p.rotY, 0, 'YXZ');
        batch.add(bunkerPart(hashName(p.name), p.name, p.w, p.h, p.d, sampleHeight(gen.params, p.x, p.z) - y), [p.x, y, p.z], p.rotY, p.rotX ?? 0);
      }
      const shell = batch.mesh('poi-bunker-shell', true, true);
      if (shell) bunker.add(shell);
      root.add(bunker);
    } else {
      const mesh = batch.mesh(`combat-cover-${poi.id}`, true, true);
      if (mesh) root.add(mesh);
    }
  }

  // Staggered stone cover along the four plaza approach lanes.
  const ruins = new KitBatch();
  for (const p of gen.centralStructures) {
    if (p.shape !== 'box' || !p.name.startsWith('Combat_')) continue;
    coverGroup(p.name, p.x, p.y, p.z, p.w, p.h, p.d, p.rotY);
    const box: CoverBox = { name: p.name, x: p.x, y: p.y, z: p.z, w: p.w, h: p.h, d: p.d, yaw: p.rotY };
    const o = orient(box, 0, 0);
    const ground = sampleHeight(gen.params, p.x, p.z) - p.y;
    ruins.add(masonryWall(hashName(p.name), o.L, o.H, o.T, { style: p.h - (ground + p.h / 2) > 1.5 ? 'sandstone' : 'ruin', ground, face: o.face,
      moss: 0.55, banner: false }), [p.x, p.y, p.z], o.yaw, 0, o.preYaw);
  }
  const lanes = ruins.mesh('combat-cover-ruins', true, true);
  if (lanes) root.add(lanes);
  return root;
}

/** Cast-concrete bunker part: form-tie seams, weathering streaks, moss on the roof. */
function bunkerPart(seed: number, name: string, w: number, h: number, d: number, ground: number): THREE.BufferGeometry {
  const k = new KitPiece(seed);
  const roof = name.includes('roof');
  const y0 = -h / 2;
  const groundY = Math.max(y0, ground);
  k.block({ size: [w, h, d], color: KIT.concrete, pattern: 'concrete', patternScale: 1.6, bevel: 0.05, vary: 0.03 });
  if (roof) {
    // Darker poured lip around the slab, moss and puddle stains on top.
    for (const s of [-1, 1]) {
      k.block({ size: [w + 0.006, 0.12, 0.3], at: [0, h / 2 - 0.1, s * (d / 2 - 0.15)], color: KIT.concreteDark, pattern: 'concrete', bevel: 0.03 });
      k.block({ size: [0.3, 0.12, d - 0.6], at: [s * (w / 2 - 0.15), h / 2 - 0.1, 0], color: KIT.concreteDark, pattern: 'concrete', bevel: 0.03 });
    }
    for (let i = 0; i < 4; i++) {
      mossPad(k, k.range(-w / 2 + 0.8, w / 2 - 0.8), h / 2, k.range(-d / 2 + 0.6, d / 2 - 0.6), k.range(0.6, 1.3), k.range(0.5, 1.0));
    }
    for (let i = 0; i < 3; i++) {
      k.block({ size: [k.range(0.5, 1.2), 0.008, k.range(0.4, 0.9)], at: [k.range(-w / 3, w / 3), h / 2 + 0.002, k.range(-d / 3, d / 3)], rot: [0, k.range(0, 3), 0],
        color: KIT.concreteDark, pattern: 'concrete', bevel: 0 });
    }
    // Hazard paint along the front edge.
    for (let i = 0; i < 6; i++) {
      k.block({ size: [0.36, 0.1, 0.012], at: [-w / 2 + 0.9 + i * ((w - 1.8) / 5), -h / 2 + 0.12, d / 2 + 0.004], rot: [0, 0, 0.5],
        color: i % 2 ? KIT.iron : KIT.flowerYellow, bevel: 0 });
    }
  } else {
    // Horizontal form-tie seams on both large faces and dark rain streaks below the roof.
    const long = w > d ? 'x' : 'z';
    const L = Math.max(w, d), T = Math.min(w, d);
    for (let y = groundY + 0.6; y < h / 2 - 0.25; y += 0.6) {
      k.block({ size: long === 'x' ? [L - 0.08, 0.03, T + 0.012] : [T + 0.012, 0.03, L - 0.08], at: [0, y, 0], color: KIT.concreteDark, bevel: 0 });
    }
    for (let i = 0; i < Math.max(2, Math.round(L / 1.4)); i++) {
      const along = k.range(-L / 2 + 0.3, L / 2 - 0.3), sh = k.range(0.5, 1.2);
      const size: [number, number, number] = long === 'x' ? [k.range(0.1, 0.25), sh, T + 0.008] : [T + 0.008, sh, k.range(0.1, 0.25)];
      k.block({ size, at: long === 'x' ? [along, h / 2 - sh / 2, 0] : [0, h / 2 - sh / 2, along], color: new THREE.Color(KIT.concreteDark).lerp(new THREE.Color(KIT.iron), 0.3), pattern: 'concrete', bevel: 0 });
    }
    // Damp, mossy foot where the wall meets the ground.
    k.block({ size: long === 'x' ? [L + 0.008, 0.22, T + 0.008] : [T + 0.008, 0.22, L + 0.008], at: [0, groundY + 0.11, 0],
      color: mix3(KIT.concreteDark, KIT.moss), pattern: 'concrete', bevel: 0.02 });
  }
  return k.build({ occlusion: roof ? 0 : 0.3, occlusionHeight: groundY - y0 + 0.5 });
}

const mix3 = (a: number, b: number) => new THREE.Color(a).lerp(new THREE.Color(b), 0.3);
