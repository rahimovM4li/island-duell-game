import { execFileSync } from 'node:child_process';
import { readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const assetDir = join(root, 'client', 'public', 'assets');
const files = [
  'weapons.glb', 'props.glb', 'environment.glb', 'landmarks.glb', 'character.glb',
  'middle-island.glb', 'view-hands.glb', 'butterfly.glb',
];
const requiredRoots = {
  'butterfly.glb': ['butterfly-knife', 'knife-safe-handle', 'knife-safe-grip', 'knife-blade-pivot', 'knife-bite-pivot', 'knife-latch-pivot'],
  'weapons.glb': ['weapon_pistol', 'weapon_rifle', 'weapon_shotgun', 'weapon_sniper', 'weapon_grenade', 'weapon_smoke', 'weapon_flash'],
  'props.glb': ['prop_crate_common', 'prop_crate_good', 'prop_crate_top', 'prop_care', 'prop_bandage', 'prop_plate', 'prop_helmet', 'prop_pistol_ammo', 'prop_rifle_ammo', 'prop_shell_ammo', 'prop_sniper_ammo'],
  'environment.glb': ['env_tree_pine', 'env_tree_broadleaf', 'env_tree_palm', 'env_rock_boulder', 'env_rock_slab', 'env_rock_cluster', 'env_bush', 'env_grass', 'env_stump', 'env_rock_chips', 'env_rubble', 'env_barrel', 'env_brazier', 'env_torch', 'env_spawn_marker', 'env_ruin_wall', 'env_ruin_cap'],
  'landmarks.glb': ['poi_wreck', 'poi_watchtower', 'poi_bunker'],
  'character.glb': [
    'player_survivor', 'player_rig', 'player_body', 'player_head', 'player_hair',
    'player_helmet', 'player_hands', 'DEF-head', 'DEF-arm.L', 'DEF-arm.R',
    'DEF-lowerarm.L', 'DEF-lowerarm.R', 'DEF-leg.L', 'DEF-leg.R',
  ],
  'middle-island.glb': ['middle_island'],
  'view-hands.glb': ['hand_knife', 'hand_trigger', 'hand_support'],
};
const triangleBudgets = {
  'butterfly.glb': 13_000,
  'weapons.glb': 20_000,
  'props.glb': 20_000,
  'environment.glb': 20_000,
  'landmarks.glb': 25_000,
  'character.glb': 13_000,
  'middle-island.glb': 15_000,
  'view-hands.glb': 15_000,
};

function glbJson(buffer) {
  if (buffer.toString('utf8', 0, 4) !== 'glTF') throw new Error('Not a GLB file');
  const jsonLength = buffer.readUInt32LE(12);
  const jsonType = buffer.toString('utf8', 16, 20);
  if (jsonType !== 'JSON') throw new Error('GLB has no JSON chunk');
  return JSON.parse(buffer.toString('utf8', 20, 20 + jsonLength));
}

// Blender exports an unused white COLOR_0 and the authored scalp tint as
// COLOR_1. Three.js renders only the first set, so make the tint the primary
// vertex colour before Meshopt packs the character asset.
async function selectCharacterScalpTint(path) {
  const buffer = await readFile(path);
  const json = glbJson(buffer);
  const head = json.nodes.find((node) => node.name === 'player_head');
  const primitive = json.meshes[head?.mesh]?.primitives?.[0];
  const attributes = primitive?.attributes;
  if (attributes?.COLOR_1 === undefined) throw new Error('character.glb: scalp tint missing');
  attributes.COLOR_0 = attributes.COLOR_1;
  delete attributes.COLOR_1;

  const oldJsonLength = buffer.readUInt32LE(12);
  const tail = buffer.subarray(20 + oldJsonLength);
  const encoded = Buffer.from(JSON.stringify(json));
  const paddedLength = (encoded.length + 3) & ~3;
  const output = Buffer.alloc(20 + paddedLength + tail.length, 0x20);
  buffer.copy(output, 0, 0, 12);
  output.writeUInt32LE(output.length, 8);
  output.writeUInt32LE(paddedLength, 12);
  output.write('JSON', 16, 'ascii');
  encoded.copy(output, 20);
  tail.copy(output, 20 + paddedLength);
  await writeFile(path, output);
}

async function validate() {
  const atlas = await readFile(join(assetDir, 'island-atlas.png'));
  if (atlas.readUInt32BE(16) !== 512 || atlas.readUInt32BE(20) !== 256) {
    throw new Error('island-atlas.png must be 512×256');
  }
  let bytes = (await stat(join(assetDir, 'island-atlas.png'))).size;
  const report = [];
  for (const file of files) {
    const path = join(assetDir, file);
    const buffer = await readFile(path);
    const json = glbJson(buffer);
    if (file === 'butterfly.glb' && (buffer.byteLength > 200_000 || json.skins?.length || json.animations?.length)) {
      throw new Error('butterfly.glb: expected rigid knife only, below 200 KB');
    }
    if (file === 'view-hands.glb' && buffer.byteLength > 250_000) {
      throw new Error('view-hands.glb exceeds its 250 KB budget');
    }
    const names = new Set((json.nodes ?? []).map((node) => node.name));
    const missing = requiredRoots[file].filter((name) => !names.has(name));
    if (missing.length) throw new Error(`${file}: missing nodes ${missing.join(', ')}`);
    const meshes = json.meshes ?? [];
    if (file === 'view-hands.glb') {
      const trigger = json.nodes.find(node => node.name === 'hand_trigger');
      if (!meshes[trigger?.mesh]?.extras?.targetNames?.includes('pull')) {
        throw new Error('view-hands.glb: missing trigger pull pose');
      }
      const hand = json.nodes.find(node => node.name === 'hand_knife');
      const targets = meshes[hand?.mesh]?.extras?.targetNames ?? [];
      for (const finger of ['middle', 'ring', 'pinky']) {
        if (!targets.includes(`release_${finger}`)) throw new Error(`view-hands.glb: missing independent ${finger} pose`);
      }
    }
    if (file === 'character.glb') {
      if (json.skins?.length !== 8 || json.skins.some((skin) => skin.joints.length > 55)) {
        throw new Error('character.glb: expected eight parts on a compact soldier rig');
      }
      const parts = ['player_body', 'player_head', 'player_hair', 'player_helmet', 'player_hands',
        'player_legs', 'player_boots'];
      for (const part of parts) {
        const node = (json.nodes ?? []).find((entry) => entry.name === part);
        const primitives = meshes[node?.mesh]?.primitives;
        if (!primitives?.length || primitives.some((p) => p.attributes?.JOINTS_0 === undefined || p.attributes?.WEIGHTS_0 === undefined)) {
          throw new Error(`character.glb: ${part} must retain skinning`);
        }
      }
    }
    const triangles = meshes.reduce((sum, mesh) => sum + (mesh.primitives ?? []).reduce((meshSum, primitive) => {
      const accessorIndex = primitive.indices ?? primitive.attributes?.POSITION;
      return meshSum + Math.floor((json.accessors?.[accessorIndex]?.count ?? 0) / 3);
    }, 0), 0);
    if (triangles > triangleBudgets[file]) {
      throw new Error(`${file}: ${triangles} triangles exceed budget ${triangleBudgets[file]}`);
    }
    if (!json.extensionsRequired?.includes('EXT_meshopt_compression')) {
      throw new Error(`${file}: Meshopt compression is required`);
    }
    // The middle island uses plain PBR colors and deliberately has no texture
    // dependency; its few custom meshes therefore do not need synthetic UVs.
    if (file !== 'middle-island.glb' && file !== 'character.glb') {
      const missingUvs = meshes.filter((mesh) => mesh.primitives?.some((p) => p.attributes?.TEXCOORD_0 === undefined));
      if (missingUvs.length) throw new Error(`${file}: ${missingUvs.length} meshes lack TEXCOORD_0`);
    }
    bytes += buffer.byteLength;
    report.push({ file, bytes: buffer.byteLength, nodes: names.size, meshes: meshes.length, triangles });
  }
  if (bytes > 1_300_000) throw new Error(`Asset payload ${bytes} exceeds the 1.3 MB browser budget (including 200 KB knife allowance)`);
  console.table(report);
  console.log(`Validated complete asset payload: ${(bytes / 1024).toFixed(1)} KiB`);
}

if (!process.argv.includes('--validate-only')) {
  const cli = join(root, 'node_modules', '@gltf-transform', 'cli', 'bin', 'cli.js');
  for (const file of files) {
    const output = join(assetDir, file);
    const source = await readFile(output);
    if (glbJson(source).extensionsRequired?.includes('EXT_meshopt_compression')) {
      console.log(`info: ${file} already uses Meshopt; skipping recompression`);
      continue;
    }
    const raw = join(assetDir, file.replace('.glb', '.blender.glb'));
    const welded = join(assetDir, file.replace('.glb', '.weld.glb'));
    await rm(raw, { force: true });
    await rm(welded, { force: true });
    await rename(output, raw);
    if (file === 'view-hands.glb' || file === 'character.glb' || file === 'butterfly.glb') {
      if (file === 'character.glb') await selectCharacterScalpTint(raw);
      // Retain authored pose roots and UVs; compress the skin texture as WebP.
      execFileSync(process.execPath, [cli, 'optimize', raw, output,
        '--compress', 'meshopt', '--flatten', 'false', '--join', 'false',
        '--simplify', 'false', '--palette', 'false', '--prune-attributes', 'false',
        ...(file === 'butterfly.glb' ? ['--prune', 'false'] : []),
        '--texture-compress', 'webp', '--texture-size', file === 'character.glb' ? '256' : '512'], { cwd: root, stdio: 'inherit' });
      await rm(raw, { force: true });
      continue;
    }
    execFileSync(process.execPath, [cli, 'weld', raw, welded], { cwd: root, stdio: 'inherit' });
    execFileSync(process.execPath, [cli, 'meshopt', welded, output, '--level', 'high'], { cwd: root, stdio: 'inherit' });
    await rm(raw, { force: true });
    await rm(welded, { force: true });
  }
}

await validate();
