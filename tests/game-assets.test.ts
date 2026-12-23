import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { findSemanticChild } from '../client/src/game-assets';

describe('reference butterfly asset', () => {
  it('ships only the rigid knife, preserving the real hinge hierarchy and author credit', () => {
    const buffer = readFileSync(path.resolve('client/public/assets/butterfly.glb'));
    const gltf = JSON.parse(buffer.toString('utf8', 20, 20 + buffer.readUInt32LE(12)));
    const node = (name: string) => gltf.nodes.find((n: any) => n.name === name);
    expect(node('butterfly-knife').extras.author).toContain('BURNER');
    expect(node('butterfly-knife').extras.license).toBe('CC BY 4.0');
    for (const [parent, child] of [['knife-safe-handle', 'knife-safe-grip'],
      ['knife-blade-pivot', 'knife-bite-pivot'], ['knife-bite-pivot', 'knife-latch-pivot']]) {
      expect(node(parent).children).toContain(gltf.nodes.indexOf(node(child)));
    }
    expect(node('knife-safe-handle').translation).toEqual(node('knife-blade-pivot').translation);
    expect(gltf.skins ?? []).toHaveLength(0);
    expect(gltf.animations ?? []).toHaveLength(0);
    expect(gltf.nodes.some((n: any) => /mixamorig|Armature|Hand/i.test(n.name) && n.name !== 'knife-safe-handle')).toBe(false);
    const primitives = gltf.meshes.flatMap((m: any) => m.primitives);
    const triangles = primitives.reduce((n: number, p: any) => n + gltf.accessors[p.indices].count / 3, 0);
    expect(triangles).toBeLessThanOrEqual(13000);
    expect(primitives.length).toBeLessThanOrEqual(6);
    expect(buffer.length).toBeLessThan(200000);
    expect(gltf.extensionsRequired).toContain('EXT_meshopt_compression');
  });
});

describe('authored hand pose export', () => {
  it('preserves grip sockets and the finger-release morph through compression', () => {
    const buffer = readFileSync(path.resolve('client/public/assets/view-hands.glb'));
    const gltf = JSON.parse(buffer.toString('utf8', 20, 20 + buffer.readUInt32LE(12)));
    for (const name of ['hand_knife', 'hand_trigger', 'hand_support']) {
      const node = gltf.nodes.find((entry: any) => entry.name === name);
      const socket = node?.extras?.grip_center;
      expect(socket).toHaveLength(3);
      expect(socket.every(Number.isFinite)).toBe(true);
      // The socket must lie between the palm and curled fingers, not in front
      // of the fingertips (the previous 0.162 depth made the weapon float).
      expect(socket[1]).toBeGreaterThan(0.25);
      expect(socket[1]).toBeLessThan(0.35);
      expect(socket[2]).toBeGreaterThan(0.02);
      expect(socket[2]).toBeLessThan(0.1);
    }
    const knife = gltf.nodes.find((entry: any) => entry.name === 'hand_knife');
    const mesh = gltf.meshes[knife.mesh];
    expect(mesh.extras.targetNames).toEqual(expect.arrayContaining([
      'release', 'release_middle', 'release_ring', 'release_pinky',
    ]));
    expect(mesh.primitives.every((primitive: any) =>
      primitive.targets?.length === mesh.extras.targetNames.length)).toBe(true);
    const trigger = gltf.nodes.find((entry: any) => entry.name === 'hand_trigger');
    expect(gltf.meshes[trigger.mesh].extras.targetNames).toContain('pull');
    const support = gltf.nodes.find((entry: any) => entry.name === 'hand_support');
    expect(gltf.meshes[support.mesh].extras.targetNames).toContain('close');
    expect(gltf.meshes[support.mesh].extras.targetNames).toContain('bolt');
    expect(gltf.extensionsRequired).toContain('EXT_meshopt_compression');
  });
});

describe('Blender semantic child lookup', () => {
  it('resolves scene-global Blender suffixes inside the owning asset root', () => {
    const watchtower = new THREE.Group();
    const lod0 = new THREE.Mesh();
    lod0.name = 'visual_lod0.013';
    watchtower.add(lod0);

    expect(findSemanticChild(watchtower, 'visual_lod0')).toBe(lod0);
  });

  it('prefers a direct exact child and does not cross into another asset root', () => {
    const root = new THREE.Group();
    const exact = new THREE.Mesh();
    exact.name = 'visual_lod0';
    const nestedRoot = new THREE.Group();
    const nested = new THREE.Mesh();
    nested.name = 'visual_lod1.004';
    nestedRoot.add(nested);
    root.add(exact, nestedRoot);

    expect(findSemanticChild(root, 'visual_lod0')).toBe(exact);
    expect(findSemanticChild(root, 'visual_lod1')).toBeUndefined();
  });
});

describe('recognisable weapon GLB silhouettes', () => {
  it('keeps enough authored geometry for the four firearm families to read differently', () => {
    const buffer = readFileSync(path.resolve('client/public/assets/weapons.glb'));
    const jsonLength = buffer.readUInt32LE(12);
    const gltf = JSON.parse(buffer.toString('utf8', 20, 20 + jsonLength)) as {
      meshes?: Array<{ name?: string; primitives?: Array<{ indices?: number; attributes?: { POSITION?: number } }> }>;
      accessors?: Array<{ count?: number }>;
    };
    const triangles = new Map<string, number>();
    for (const mesh of gltf.meshes ?? []) {
      const count = (mesh.primitives ?? []).reduce((sum, primitive) => {
        const accessor = primitive.indices ?? primitive.attributes?.POSITION;
        return sum + Math.floor((accessor === undefined ? 0 : gltf.accessors?.[accessor]?.count ?? 0) / 3);
      }, 0);
      triangles.set(mesh.name ?? '', count);
    }
    expect(triangles.get('weapon_pistol_visual_mesh')).toBeGreaterThanOrEqual(560);
    expect(triangles.get('weapon_rifle_visual_mesh')).toBeGreaterThanOrEqual(760);
    expect(triangles.get('weapon_shotgun_visual_mesh')).toBeGreaterThanOrEqual(820);
    expect(triangles.get('weapon_sniper_visual_mesh')).toBeGreaterThanOrEqual(980);
  });

  it('excludes retired melee weapons from the shipped asset bundle', () => {
    const buffer = readFileSync(path.resolve('client/public/assets/weapons.glb'));
    const jsonLength = buffer.readUInt32LE(12);
    const gltf = JSON.parse(buffer.toString('utf8', 20, 20 + jsonLength)) as {
      meshes?: Array<{ name?: string; primitives?: Array<{ indices?: number; attributes?: { POSITION?: number } }> }>;
      accessors?: Array<{ count?: number }>;
    };
    const triangleCount = (name: string) => {
      const mesh = gltf.meshes?.find((entry) => entry.name === name);
      return (mesh?.primitives ?? []).reduce((sum, primitive) => {
        const accessor = primitive.indices ?? primitive.attributes?.POSITION;
        return sum + Math.floor((accessor === undefined ? 0 : gltf.accessors?.[accessor]?.count ?? 0) / 3);
      }, 0);
    };
    expect(triangleCount('weapon_machete_visual_mesh')).toBe(0);
    expect(triangleCount('weapon_spear_visual_mesh')).toBe(0);
    expect(triangleCount('weapon_fists_visual_mesh')).toBe(0);
    expect(triangleCount('weapon_bow_visual_mesh')).toBe(0);
  });
});

describe('middle-island GLB budget', () => {
  it('keeps the authored arena compact, compressed and draw-call bounded', () => {
    const buffer = readFileSync(path.resolve('client/public/assets/middle-island.glb'));
    const jsonLength = buffer.readUInt32LE(12);
    const gltf = JSON.parse(buffer.toString('utf8', 20, 20 + jsonLength)) as {
      nodes?: Array<{ name?: string }>;
      meshes?: Array<{ primitives?: Array<{ indices?: number; attributes?: { POSITION?: number } }> }>;
      accessors?: Array<{ count?: number }>;
      materials?: unknown[];
      extensionsRequired?: string[];
    };
    const triangles = (gltf.meshes ?? []).reduce((sum, mesh) =>
      sum + (mesh.primitives ?? []).reduce((meshSum, primitive) => {
        const accessor = primitive.indices ?? primitive.attributes?.POSITION;
        return meshSum + Math.floor(
          (accessor === undefined ? 0 : gltf.accessors?.[accessor]?.count ?? 0) / 3,
        );
      }, 0), 0);

    expect(gltf.nodes?.some((node) => node.name === 'middle_island')).toBe(true);
    expect(gltf.meshes?.length).toBeLessThanOrEqual(17);
    expect(gltf.materials?.length).toBeLessThanOrEqual(17);
    expect(triangles).toBeLessThanOrEqual(15_000);
    expect(buffer.byteLength).toBeLessThan(350_000);
    expect(gltf.extensionsRequired).toContain('EXT_meshopt_compression');
  });
});

describe('watchtower GLB silhouette', () => {
  it('preserves the split stair opening in the distance LOD', () => {
    const buffer = readFileSync(path.resolve('client/public/assets/landmarks.glb'));
    const jsonLength = buffer.readUInt32LE(12);
    const gltf = JSON.parse(buffer.toString('utf8', 20, 20 + jsonLength)) as {
      meshes?: Array<{
        name?: string;
        primitives?: Array<{ indices?: number; attributes?: { POSITION?: number } }>;
      }>;
      accessors?: Array<{ count?: number }>;
    };
    const mesh = gltf.meshes?.find((entry) => entry.name === 'poi_watchtower_visual_lod1_mesh');
    const triangles = (mesh?.primitives ?? []).reduce((sum, primitive) => {
      const accessor = primitive.indices ?? primitive.attributes?.POSITION;
      return sum + Math.floor(
        (accessor === undefined ? 0 : gltf.accessors?.[accessor]?.count ?? 0) / 3,
      );
    }, 0);

    // A single solid deck is only one box (the broken asset has 136 total
    // triangles). Three deck sections retain the authored hatch silhouette.
    expect(triangles).toBeGreaterThanOrEqual(150);
  });

  it('has a solid top landing between the last stair tread and the deck', () => {
    const manifest = JSON.parse(readFileSync(
      path.resolve('shared/src/landmark-colliders.json'),
      'utf8',
    )) as {
      landmarks?: { watchtower?: { colliders?: Array<{ name?: string; size?: number[] }> } };
    };
    const landing = manifest.landmarks?.watchtower?.colliders?.find((entry) =>
      entry.name === 'tower_stair_landing');
    expect(landing?.size?.[0]).toBeGreaterThanOrEqual(1.8);
    expect(landing?.size?.[2]).toBeGreaterThanOrEqual(0.75);
  });
});

describe('helmet GLB assets', () => {
  it('exports a separate pickup and toggleable character helmet', () => {
    const readNodes = (filename: string): Set<string> => {
      const buffer = readFileSync(path.resolve(`client/public/assets/${filename}`));
      const jsonLength = buffer.readUInt32LE(12);
      const gltf = JSON.parse(buffer.toString('utf8', 20, 20 + jsonLength)) as {
        nodes?: Array<{ name?: string }>;
      };
      return new Set((gltf.nodes ?? []).flatMap((node) => node.name ? [node.name] : []));
    };

    expect(readNodes('props.glb')).toContain('prop_helmet');
    expect(readNodes('character.glb')).toContain('player_helmet');
    expect(readNodes('character.glb')).toContain('DEF-lowerarm.L');
    expect(readNodes('character.glb')).toContain('DEF-lowerarm.R');
  });
});

describe('adapted Sketchfab soldier GLB', () => {
  it('keeps the selected soldier skinned and removes its source firearm', () => {
    const buffer = readFileSync(path.resolve('client/public/assets/character.glb'));
    const jsonLength = buffer.readUInt32LE(12);
    const gltf = JSON.parse(buffer.toString('utf8', 20, 20 + jsonLength)) as {
      nodes?: Array<{ name?: string }>;
      meshes?: Array<{
        name?: string;
        primitives?: Array<{ indices?: number; material?: number; attributes?: { POSITION?: number; JOINTS_0?: number; WEIGHTS_0?: number; COLOR_0?: number; COLOR_1?: number } }>;
      }>;
      accessors?: Array<{ count?: number }>;
      materials?: Array<{ pbrMetallicRoughness?: { roughnessFactor?: number } }>;
      skins?: Array<{ joints: number[] }>;
    };
    const nodes = new Set((gltf.nodes ?? []).flatMap((node) => node.name ? [node.name] : []));
    for (const name of [
      'player_rig', 'player_body', 'player_head', 'player_hair', 'player_hands',
      'DEF-head', 'DEF-arm.L', 'DEF-arm.R',
      'DEF-lowerarm.L', 'DEF-lowerarm.R',
    ]) {
      expect(nodes).toContain(name);
    }

    expect(nodes).not.toContain('fn Scar.001');
    expect(gltf.skins?.length).toBe(8);
    for (const name of ['player_body', 'player_head', 'player_hair', 'player_helmet', 'player_hands',
      'player_legs', 'player_boots']) {
      const node = gltf.nodes?.find((entry) => entry.name === name) as { mesh?: number } | undefined;
      const primitives = node?.mesh === undefined ? undefined : gltf.meshes?.[node.mesh]?.primitives;
      expect(primitives).toHaveLength(1);
      expect(primitives?.[0].attributes?.JOINTS_0).toBeTypeOf('number');
      expect(primitives?.[0].attributes?.WEIGHTS_0).toBeTypeOf('number');
    }
    const headNode = gltf.nodes?.find((entry) => entry.name === 'player_head') as { mesh?: number } | undefined;
    const headPrimitive = headNode?.mesh === undefined ? undefined : gltf.meshes?.[headNode.mesh]?.primitives?.[0];
    expect(headPrimitive?.attributes?.COLOR_0).toBeTypeOf('number');
    expect(headPrimitive?.attributes?.COLOR_1).toBeUndefined();
    const hairNode = gltf.nodes?.find((entry) => entry.name === 'player_hair') as { mesh?: number } | undefined;
    const hairPrimitive = hairNode?.mesh === undefined ? undefined : gltf.meshes?.[hairNode.mesh]?.primitives?.[0];
    expect(hairPrimitive?.material).toBeTypeOf('number');
    // glTF omits roughnessFactor when it uses its matte default of 1.
    expect(gltf.materials?.[hairPrimitive?.material ?? -1]?.pbrMetallicRoughness?.roughnessFactor ?? 1).toBeGreaterThan(0.95);

    const triangles = (gltf.meshes ?? []).reduce((sum, mesh) =>
      sum + (mesh.primitives ?? []).reduce((meshSum, primitive) => {
        const accessor = primitive.indices ?? primitive.attributes?.POSITION;
        return meshSum + Math.floor(
          (accessor === undefined ? 0 : gltf.accessors?.[accessor]?.count ?? 0) / 3,
        );
      }, 0), 0);
    expect(triangles).toBeGreaterThanOrEqual(11_000);
    expect(triangles).toBeLessThanOrEqual(13_000);
  });
});
