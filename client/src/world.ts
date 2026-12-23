// Procedural low-poly island rendering (documented deviation from the PRD's
// suggested Kenney asset pack: all art is generated — zero downloads).
// Terrain is meshed in 8×8 chunks of 32 m (§5); vegetation is instanced.
import * as THREE from 'three';
import { buildWreck } from './wreck-model';
import { buildWatchtower } from './landmark-models';
import { buildCombatScenery } from './combat-scenery';
import { buildCentralIsland } from './central-island-model';
import { buildPoiScenery } from './poi-scenery';
import { routeDistance } from '@shared/combat-layout';
import { PlacementMap } from '@shared/placement';
import { ISLAND_STYLE } from './art-direction';
import {
  CHUNK_SIZE, CHUNKS_PER_SIDE, ISLAND_LAND_RADIUS, TERRAIN_CELL, WORLD_HALF,
} from '@shared/constants';
import { sampleHeight, RUINS_FLOOR_HEIGHT } from '@shared/terrain';
import { fogAt, timeOfDayAt, type LightingPreset } from '@shared/timeline';
import { bushAt, type WorldGen } from '@shared/worldgen';
import { auditWorld, type WorldAuditReport } from '@shared/world-audit';
import { deriveSeed, mulberry32 } from '@shared/rng';
import { gameAssets, isSharedAssetResource } from './game-assets';
import {
  createEnvironmentInstances, createEnvironmentModel, environmentTint, ENVIRONMENT_VARIANTS, LOD_KINDS,
  type EnvironmentModelKind,
} from './environment-models';
import { kitMaterial, kitTileIndex, setKitGlow } from './environment-kit';

/** Terrain surface classes → kit pixel patterns (turf, sand, rock, dirt). */
const GROUND_TILES = [kitTileIndex('grass'), kitTileIndex('sand'), kitTileIndex('stone'), kitTileIndex('speckle')];

/** Trees closer than this use the detailed model, the rest the coarse LOD. */
const TREE_LOD_NEAR = 42;
/** Re-sort trees after the camera moved this far. */
const LOD_REFRESH_STEP = 4;

interface TreeLodBatch {
  near: THREE.InstancedMesh;
  far: THREE.InstancedMesh;
  ids: number[];
  matrices: THREE.Matrix4[];
  colors: THREE.Color[];
  x: number[];
  z: number[];
}

const DAY_SKY = new THREE.Color(0x6fb3e0);
const NIGHT_SKY = new THREE.Color(0x0a1020);
const DAY_FOGC = new THREE.Color(0xc4dde6);
const NIGHT_FOGC = new THREE.Color(0x0c1424);
const TERRAIN = {
  seabed: new THREE.Color(0x3f9c98),
  wetSand: new THREE.Color(0xcdb07a),
  foam: new THREE.Color(0xf1ead2),
  sand: new THREE.Color(ISLAND_STYLE.sand),
  sandLight: new THREE.Color(0xf0dfae),
  grassDeep: new THREE.Color(0x628b42),
  grass: new THREE.Color(ISLAND_STYLE.grass),
  grassSun: new THREE.Color(0x9cb85a),
  meadow: new THREE.Color(0xb4b75a),
  highland: new THREE.Color(0x87a052),
  cliff: new THREE.Color(0x9a8670),
  cliffDark: new THREE.Color(0x7a6a58),
  trail: new THREE.Color(ISLAND_STYLE.trail),
  trailEdge: new THREE.Color(0xa99a5e),
};

type LightingStyle = {
  sky: number; skyTop: number; fog: number; sun: number; water: number; hemiSky: number; hemiGround: number;
  sunIntensity: number; hemiIntensity: number; elevation: number; azimuth: number;
};
const LIGHTING_STYLE: Record<LightingPreset, LightingStyle> = {
  day: { sky: 0xc4dde6, skyTop: 0x3f8fd6, fog: 0xc4dde6, sun: 0xfff0d4, water: 0x2f97ad, hemiSky: 0xd4ecff, hemiGround: 0x8c7d58, sunIntensity: 1.6, hemiIntensity: 1.3, elevation: 0.92, azimuth: 0.55 },
  dawn: { sky: 0xe6b496, skyTop: 0x7e95c4, fog: 0xe0b59c, sun: 0xffbd72, water: 0x4a7fa0, hemiSky: 0xf2d1bc, hemiGround: 0x6b5340, sunIntensity: 1.3, hemiIntensity: 0.8, elevation: 0.32, azimuth: -0.75 },
  sunset: { sky: 0xd98a6c, skyTop: 0x5d5a92, fog: 0xc98576, sun: 0xff8a4c, water: 0x3f5f84, hemiSky: 0xf0b49a, hemiGround: 0x5a4034, sunIntensity: 1.05, hemiIntensity: 0.62, elevation: 0.2, azimuth: 0.95 },
  // Moonlit, not black: silhouettes and painted signs stay readable while the
  // torches, lanterns and the central brazier still carry the scene.
  night: { sky: 0x111d33, skyTop: 0x060c1c, fog: 0x111d33, sun: 0xa8c4f0, water: 0x18365a, hemiSky: 0xa8c0f0, hemiGround: 0x3a463e, sunIntensity: 0.3, hemiIntensity: 0.4, elevation: 0.22, azimuth: 2.1 },
};

/** Smooth 2D value noise in [0, 1] (deterministic, terrain tinting only). */
function hash2(x: number, z: number): number {
  let h = Math.imul(x | 0, 374761393) + Math.imul(z | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function valueNoise(x: number, z: number): number {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = x - ix, fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx), uz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz), b = hash2(ix + 1, iz), c = hash2(ix, iz + 1), d = hash2(ix + 1, iz + 1);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

function disposeObject(root: THREE.Object3D): void {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();
  root.traverse((obj) => {
    const renderable = obj as THREE.Mesh & THREE.Sprite;
    if (!renderable.isSprite && renderable.geometry && !isSharedAssetResource(renderable.geometry)) {
      geometries.add(renderable.geometry);
    }
    const mats = Array.isArray(renderable.material)
      ? renderable.material : renderable.material ? [renderable.material] : [];
    for (const mat of mats) {
      if (!isSharedAssetResource(mat)) materials.add(mat);
      const withMap = mat as THREE.Material & { map?: THREE.Texture };
      if (withMap.map && !isSharedAssetResource(withMap.map)) textures.add(withMap.map);
    }
  });
  textures.forEach((texture) => texture.dispose());
  materials.forEach((mat) => mat.dispose());
  geometries.forEach((geometry) => geometry.dispose());
}

function terrainColor(x: number, z: number, h: number, steep: number, result: THREE.Color): void {
  const broad = valueNoise(x * 0.035 + 17, z * 0.035 - 5);
  const fine = valueNoise(x * 0.21, z * 0.21);
  if (h < -0.05) {
    // Seabed reads through the translucent water as a turquoise shelf.
    result.lerpColors(TERRAIN.wetSand, TERRAIN.seabed, Math.min(1, -h / 2.2));
  } else if (h < 0.35) {
    result.lerpColors(TERRAIN.foam, TERRAIN.wetSand, THREE.MathUtils.smoothstep(h, 0.02, 0.3));
  } else if (h < 1.25) {
    result.lerpColors(TERRAIN.wetSand, TERRAIN.sand, THREE.MathUtils.smoothstep(h, 0.35, 0.8));
    result.lerp(TERRAIN.sandLight, fine * 0.45);
  } else {
    result.lerpColors(TERRAIN.grassDeep, TERRAIN.grass, THREE.MathUtils.smoothstep(broad, 0.2, 0.65));
    result.lerp(TERRAIN.grassSun, THREE.MathUtils.smoothstep(fine, 0.55, 0.95) * 0.45);
    // Sun-bleached meadow patches and drier uplands break up the green.
    result.lerp(TERRAIN.meadow, THREE.MathUtils.smoothstep(broad, 0.7, 0.92) * 0.45);
    result.lerp(TERRAIN.highland, THREE.MathUtils.smoothstep(h, 9, 15) * 0.4);
    // Grass fringe fades into the dune.
    const dune = 1 - THREE.MathUtils.smoothstep(h, 1.25, 2.1);
    result.lerp(TERRAIN.sand, dune * (0.75 - fine * 0.3));
  }
  if (steep > 0.45) {
    const rock = THREE.MathUtils.smoothstep(steep, 0.45, 0.8);
    TMP_CLIFF.lerpColors(TERRAIN.cliff, TERRAIN.cliffDark, fine);
    result.lerp(TMP_CLIFF, rock * 0.9);
  }
}
const TMP_CLIFF = new THREE.Color();


export class World {
  readonly scene = new THREE.Scene();
  readonly sun: THREE.DirectionalLight;
  readonly hemi: THREE.HemisphereLight;
  private water: THREE.Mesh;
  private sky: THREE.Mesh;
  private zoneMesh: THREE.Mesh;
  private zoneTargetMesh: THREE.Mesh;
  private fog: THREE.Fog;
  private resourceInstances = new Map<number, { meshes: THREE.InstancedMesh[]; matrices: THREE.Matrix4[]; index: number }>();
  private treeLods: TreeLodBatch[] = [];
  private lodCenter = new THREE.Vector2(Infinity, Infinity);
  private lodDirty = true;
  private depletedNodes = new Set<number>();
  private resourceRemnants = new Map<number, THREE.Object3D>();
  private grassMesh: THREE.InstancedMesh | null = null;
  private flowerMesh: THREE.InstancedMesh | null = null;
  private localFadedBush: number | null = null;
  private lightingPreset: LightingPreset | null = null;
  private nightTorches = new THREE.Group();
  private torchLights: THREE.PointLight[] = [];
  private colliderDebug: THREE.Group | null = null;
  private readonly auditReport: WorldAuditReport;
  private wreckSail: THREE.Mesh | null = null;
  private grassRest: Float32Array | null = null;
  private lastDeformationAt = -Infinity;

  constructor(readonly gen: WorldGen, private reducedMotion = false) {
    this.auditReport = auditWorld(gen);
    this.fog = new THREE.Fog(DAY_FOGC.clone(), 10, 120);
    this.scene.fog = this.fog;
    this.scene.background = DAY_SKY.clone();

    this.hemi = new THREE.HemisphereLight(0xd4ecff, 0x7a6a45, 1.0);
    this.scene.add(this.hemi);
    this.sky = this.buildSky();
    this.sun = new THREE.DirectionalLight(0xfff2d8, 1.4);
    this.sun.position.set(60, 90, 40);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.camera.left = -115;
    this.sun.shadow.camera.right = 115;
    this.sun.shadow.camera.top = 115;
    this.sun.shadow.camera.bottom = -115;
    this.sun.shadow.camera.near = 8;
    this.sun.shadow.camera.far = 220;
    this.sun.shadow.bias = -0.00045;
    // Large flat arena floors showed shadow acne stripes without a normal offset.
    this.sun.shadow.normalBias = 0.035;
    this.scene.add(this.sun);

    this.buildTerrain();
    this.water = this.buildWater();
    this.buildVegetation();
    if (this.grassMesh) {
      // Clone before deformation: loader geometry is shared with future matches.
      this.grassMesh.geometry = this.grassMesh.geometry.clone();
      this.grassMesh.geometry.userData.assetShared = false;
      this.grassRest = Float32Array.from(this.grassMesh.geometry.attributes.position.array);
    }
    this.buildRuins();
    this.buildLandmarks();
    this.scene.add(buildCombatScenery(gen));
    this.scene.add(buildPoiScenery(gen));
    this.buildNightTorches();
    this.buildSpawnMarkers();
    this.zoneMesh = this.buildZoneCylinder(0x63d0ff, 0.16);
    this.zoneTargetMesh = this.buildZoneCylinder(0xffffff, 0.05);
    this.scene.add(this.zoneMesh, this.zoneTargetMesh);
  }

  // ---------- terrain: 8×8 chunks of 32 m, vertex-colored ----------
  // Flat-shaded facets that share the environment kit's material, so the
  // ground carries the same pixel patterns (turf, sand, rock, dirt) as the
  // models standing on it. The pattern fades out with distance.
  private buildTerrain(): void {
    const p = this.gen.params;
    const mat = kitMaterial();
    const color = new THREE.Color();
    const cellsPerChunk = CHUNK_SIZE / TERRAIN_CELL; // 16
    for (let cz = 0; cz < CHUNKS_PER_SIDE; cz++) {
      for (let cx = 0; cx < CHUNKS_PER_SIDE; cx++) {
        const ox = -WORLD_HALF + cx * CHUNK_SIZE;
        const oz = -WORLD_HALF + cz * CHUNK_SIZE;
        const verts = cellsPerChunk + 1;
        const pos = new Float32Array(verts * verts * 3);
        const col = new Float32Array(verts * verts * 3);
        const surface = new Uint8Array(verts * verts);
        const idx: number[] = [];
        for (let iz = 0; iz < verts; iz++) {
          for (let ix = 0; ix < verts; ix++) {
            const x = ox + ix * TERRAIN_CELL;
            const z = oz + iz * TERRAIN_CELL;
            const h = sampleHeight(p, x, z);
            const i3 = (iz * verts + ix) * 3;
            pos[i3] = x; pos[i3 + 1] = h; pos[i3 + 2] = z;
            const hx = sampleHeight(p, x + 1, z) - sampleHeight(p, x - 1, z);
            const hz = sampleHeight(p, x, z + 1) - sampleHeight(p, x, z - 1);
            const steep = Math.min(1, Math.hypot(hx, hz) / 2);
            terrainColor(x, z, h, steep, color);
            let pathDistance = Infinity;
            for (const route of this.gen.combatRoutes) {
              pathDistance = Math.min(pathDistance, routeDistance(route, x, z));
            }
            // Worn dirt trail with a softer, grassy shoulder.
            const pathBlend = 1 - THREE.MathUtils.smoothstep(pathDistance, 0.4, 1.9);
            const shoulder = 1 - THREE.MathUtils.smoothstep(pathDistance, 1.6, 3.2);
            if (h > 1.25) color.lerp(TERRAIN.trailEdge, shoulder * 0.3);
            color.lerp(TERRAIN.trail, pathBlend * 0.82);
            col[i3] = color.r; col[i3 + 1] = color.g; col[i3 + 2] = color.b;
            surface[iz * verts + ix] = steep > 0.6 ? 2 : pathBlend > 0.5 ? 3 : h < 1.7 ? 1 : 0;
          }
        }
        for (let iz = 0; iz < verts - 1; iz++) {
          for (let ix = 0; ix < verts - 1; ix++) {
            const a = iz * verts + ix, b = a + 1, c = a + verts, d = c + 1;
            idx.push(a, c, b, b, c, d);
          }
        }
        // Un-index so every facet is flat and gets one surface pattern (the
        // class most of its corners share).
        const triangles = idx.length / 3;
        const fPos = new Float32Array(idx.length * 3);
        const fCol = new Float32Array(idx.length * 3);
        const fUv = new Float32Array(idx.length * 2);
        const fTile = new Float32Array(idx.length);
        for (let t = 0; t < triangles; t++) {
          const [i0, i1, i2] = [idx[t * 3], idx[t * 3 + 1], idx[t * 3 + 2]];
          const s0 = surface[i0], s1 = surface[i1], s2 = surface[i2];
          const tile = GROUND_TILES[s1 === s2 ? s1 : s0];
          for (let k = 0; k < 3; k++) {
            const v = idx[t * 3 + k], o = t * 3 + k;
            fPos[o * 3] = pos[v * 3]; fPos[o * 3 + 1] = pos[v * 3 + 1]; fPos[o * 3 + 2] = pos[v * 3 + 2];
            fCol[o * 3] = col[v * 3]; fCol[o * 3 + 1] = col[v * 3 + 1]; fCol[o * 3 + 2] = col[v * 3 + 2];
            fUv[o * 2] = pos[v * 3]; fUv[o * 2 + 1] = pos[v * 3 + 2];
            fTile[o] = tile;
          }
        }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(fPos, 3));
        geo.setAttribute('color', new THREE.BufferAttribute(fCol, 3));
        geo.setAttribute('kitUv', new THREE.BufferAttribute(fUv, 2));
        geo.setAttribute('kitTile', new THREE.BufferAttribute(fTile, 1));
        geo.computeVertexNormals();
        geo.computeBoundingSphere();
        const terrain = new THREE.Mesh(geo, mat);
        terrain.name = 'terrain-chunk';
        terrain.receiveShadow = true;
        this.scene.add(terrain);
      }
    }
  }

  /**
   * Gradient sky dome: drawn first at infinite depth with the camera's
   * rotation only, so it needs no per-frame transform. Its horizon colour is
   * the fog colour, which makes distant islands melt into the sky.
   */
  private buildSky(): THREE.Mesh {
    const material = new THREE.ShaderMaterial({
      name: 'island-sky',
      uniforms: {
        topColor: { value: new THREE.Color(LIGHTING_STYLE.day.skyTop) },
        horizonColor: { value: DAY_FOGC.clone() },
      },
      vertexShader: `
        varying vec3 vDir;
        void main() {
          vDir = position;
          vec4 clip = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
          gl_Position = clip.xyww;
        }`,
      fragmentShader: `
        uniform vec3 topColor;
        uniform vec3 horizonColor;
        varying vec3 vDir;
        void main() {
          float h = normalize(vDir).y;
          float t = pow(clamp(h, 0.0, 1.0), 0.55);
          vec3 col = mix(horizonColor, topColor, t);
          gl_FragColor = vec4(col, 1.0);
          #include <colorspace_fragment>
        }`,
      depthWrite: false,
      side: THREE.BackSide,
      fog: false,
      // Like scene.fog/background colours: untone-mapped, so the horizon
      // matches fully fogged geometry exactly.
      toneMapped: false,
    });
    const sky = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 12), material);
    sky.name = 'sky-dome';
    sky.frustumCulled = false;
    sky.renderOrder = -1000;
    this.scene.add(sky);
    return sky;
  }

  private buildWater(): THREE.Mesh {
    const geo = new THREE.PlaneGeometry(900, 900, 80, 80);
    // Faceted, glinting stylised sea; flat shading derives normals on the GPU.
    const mat = new THREE.MeshPhongMaterial({
      color: LIGHTING_STYLE.day.water, transparent: true, opacity: 0.8,
      flatShading: true, shininess: 70, specular: 0x6f8f99,
    });
    const m = new THREE.Mesh(geo, mat);
    m.rotation.x = -Math.PI / 2;
    m.position.y = 0.02;
    this.scene.add(m);
    return m;
  }

  /**
   * Night-only navigation lights: spawn points, the central ruins and every
   * authored POI. Stands/flames are instanced; only six non-shadow lights are
   * used so the feature stays inexpensive on integrated laptop GPUs.
   */
  private buildNightTorches(): void {
    const positions = this.gen.navigationLights.map(({ x, z }) => ({
      x,
      y: sampleHeight(this.gen.params, x, z),
      z,
    }));

    const root = this.nightTorches;
    root.name = 'night-torches';
    root.visible = false;
    root.userData.torchCount = positions.length;
    const tmp = new THREE.Object3D();
    const stands = createEnvironmentInstances('torch', positions.length);
    positions.forEach((position, index) => {
      tmp.position.set(position.x, position.y, position.z);
      tmp.rotation.set(0, (index * 2.399) % (Math.PI * 2), 0);
      tmp.scale.setScalar(1);
      tmp.updateMatrix();
      stands.setMatrixAt(index, tmp.matrix);
    });
    stands.instanceMatrix.needsUpdate = true;
    stands.castShadow = false;
    root.add(stands);

    const outerFlame = new THREE.InstancedMesh(
      new THREE.ConeGeometry(0.15, 0.58, 7),
      new THREE.MeshBasicMaterial({ color: 0xff7b32, transparent: true, opacity: 0.9 }),
      positions.length,
    );
    const innerFlame = new THREE.InstancedMesh(
      new THREE.ConeGeometry(0.075, 0.38, 6),
      new THREE.MeshBasicMaterial({ color: 0xffdd72, transparent: true, opacity: 0.96 }),
      positions.length,
    );
    positions.forEach((position, index) => {
      tmp.position.set(position.x, position.y + 2.6, position.z);
      tmp.rotation.set(0, index * 1.7, 0);
      tmp.scale.set(1, 1 + (index % 3) * 0.08, 1);
      tmp.updateMatrix();
      outerFlame.setMatrixAt(index, tmp.matrix);
      tmp.position.y = position.y + 2.55;
      tmp.scale.setScalar(1);
      tmp.updateMatrix();
      innerFlame.setMatrixAt(index, tmp.matrix);
    });
    outerFlame.instanceMatrix.needsUpdate = true;
    innerFlame.instanceMatrix.needsUpdate = true;
    root.add(outerFlame, innerFlame);

    for (const index of [0, 2, 4, 7, 10, 13]) {
      const position = positions[index];
      if (!position) continue;
      const light = new THREE.PointLight(0xff8b46, 5.5, 17, 2);
      light.position.set(position.x, position.y + 2.55, position.z);
      light.castShadow = false;
      root.add(light);
      this.torchLights.push(light);
    }
    this.scene.add(root);
  }

  // ---------- vegetation: one instanced batch per silhouette ----------
  private buildVegetation(): void {
    // Keep grass and flowers out of floors, cover and loot crates.
    const grassClearance = new PlacementMap();
    for (const part of this.gen.centralStructures) {
      if (part.shape === 'cylinder') grassClearance.reserveCircle(part.x, part.z, part.radius);
      else grassClearance.reserveBox(part.x, part.z, part.w,
        part.d * Math.abs(Math.cos(part.rotX)) + part.h * Math.abs(Math.sin(part.rotX)), part.rotY);
    }
    for (const poi of this.gen.pois) for (const part of poi.structures) if (part.collider) {
      const pitch = part.rotX ?? 0;
      grassClearance.reserveBox(part.x, part.z, part.w,
        part.d * Math.abs(Math.cos(pitch)) + part.h * Math.abs(Math.sin(pitch)), part.rotY);
    }
    for (const crate of this.gen.crates) grassClearance.reserveCircle(crate.x, crate.z, 0.8);

    const tmp = new THREE.Object3D();
    const tint = new THREE.Color();
    const groups = new Map<string, { kind: EnvironmentModelKind; variant: number; entries: WorldGen['vegetation'] }>();
    for (const veg of this.gen.vegetation) {
      const kind: EnvironmentModelKind = veg.kind === 'tree' ? `tree_${veg.variant as 'pine' | 'broadleaf' | 'palm'}`
        : veg.kind === 'rock' ? `rock_${veg.variant as 'boulder' | 'slab' | 'cluster'}` : 'bush';
      const variant = veg.id % (ENVIRONMENT_VARIANTS[kind] ?? 1);
      const key = `${kind}:${variant}`;
      const group = groups.get(key) ?? { kind, variant, entries: [] };
      group.entries.push(veg);
      groups.set(key, group);
    }
    const meshes: THREE.InstancedMesh[] = [];
    for (const { kind, variant, entries } of groups.values()) {
      if (LOD_KINDS.has(kind)) {
        // Trees: a detailed near batch and a coarse far batch, refilled by distance.
        const near = createEnvironmentInstances(kind, entries.length, variant, 0);
        const far = createEnvironmentInstances(kind, entries.length, variant, 1);
        const batch: TreeLodBatch = { near, far, ids: [], matrices: [], colors: [], x: [], z: [] };
        for (const mesh of [near, far]) {
          mesh.userData.treeVariant = kind.slice('tree_'.length);
          mesh.frustumCulled = false;
        }
        entries.forEach((v) => {
          const h1 = ((v.id * 2654435761) >>> 0) / 4294967296;
          const h2 = ((v.id * 2246822519 + 3266489917) >>> 0) / 4294967296;
          const tall = 0.9 + h1 * 0.22, wide = 0.94 + h2 * 0.12;
          tmp.position.set(v.x, v.y - 0.1 * v.scale, v.z);
          tmp.rotation.set(0, v.rot, 0);
          tmp.scale.set(v.scale * wide, v.scale * tall, v.scale * (2 - wide));
          tmp.updateMatrix();
          batch.ids.push(v.id);
          batch.matrices.push(tmp.matrix.clone());
          batch.colors.push(environmentTint(kind, v.id, new THREE.Color()));
          batch.x.push(v.x);
          batch.z.push(v.z);
          this.resourceInstances.set(v.id, { meshes: [], matrices: [], index: -1 });
        });
        this.treeLods.push(batch);
        meshes.push(near, far);
        continue;
      }
      const mesh = createEnvironmentInstances(kind, entries.length, variant);
      entries.forEach((v, i) => {
        // Height/width variance is visual only; trunks stay inside the collider radius.
        const h1 = ((v.id * 2654435761) >>> 0) / 4294967296;
        const h2 = ((v.id * 2246822519 + 3266489917) >>> 0) / 4294967296;
        const tall = kind.startsWith('tree_') ? 0.9 + h1 * 0.22 : kind === 'bush' ? 0.88 + h1 * 0.2 : 0.85 + h1 * 0.3;
        const wide = 0.94 + h2 * 0.12;
        const sink = kind === 'bush' ? 0.06 : kind.startsWith('rock') ? 0.12 : 0.1;
        tmp.position.set(v.x, v.y - sink * v.scale, v.z);
        tmp.rotation.set(0, v.rot, 0);
        tmp.scale.set(v.scale * wide, v.scale * tall, v.scale * (2 - wide));
        tmp.updateMatrix();
        mesh.setMatrixAt(i, tmp.matrix);
        mesh.setColorAt(i, environmentTint(kind, v.id, tint));
        this.resourceInstances.set(v.id, { meshes: [mesh], matrices: [tmp.matrix.clone()], index: i });
      });
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      meshes.push(mesh);
    }

    // Dense, deterministic grass clumps provide readable concealment without collision.
    const scatter = (label: string, target: number, minScale: number, maxScale: number) => {
      const rng = mulberry32(deriveSeed(this.gen.seed, label));
      const spots: { x: number; y: number; z: number; scale: number; rot: number }[] = [];
      for (let tries = 0; tries < target * 9 && spots.length < target; tries++) {
        const angle = rng() * Math.PI * 2;
        const radius = Math.sqrt(rng()) * (ISLAND_LAND_RADIUS - 4);
        if (radius < 20) continue;
        const x = Math.cos(angle) * radius;
        const z = Math.sin(angle) * radius;
        if (this.gen.spawns.some((sp) => Math.hypot(x - sp.x, z - sp.z) < 3.5)) continue;
        if (this.gen.combatRoutes.some(route => routeDistance(route, x, z) < route.width / 2 + 0.5)) continue;
        if (!grassClearance.canPlaceCircle(x, z, 0.5)) continue;
        const y = sampleHeight(this.gen.params, x, z);
        if (y < 1.1) continue; // keep beaches clean sand
        spots.push({ x, y, z, scale: minScale + rng() * (maxScale - minScale), rot: rng() * Math.PI * 2 });
      }
      return spots;
    };
    const instancesAt = (kind: EnvironmentModelKind, spots: ReturnType<typeof scatter>) => {
      const mesh = createEnvironmentInstances(kind, spots.length);
      spots.forEach((patch, i) => {
        tmp.position.set(patch.x, patch.y - 0.02, patch.z);
        tmp.scale.setScalar(patch.scale);
        tmp.rotation.set(0, patch.rot, 0);
        tmp.updateMatrix();
        mesh.setMatrixAt(i, tmp.matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
      return mesh;
    };
    const grass = instancesAt('grass', scatter('cover-grass', 950, 0.8, 1.35));
    const meadow = instancesAt('flowers', scatter('meadow-flowers', 240, 0.8, 1.2));
    this.grassMesh = grass;
    this.flowerMesh = meadow;
    this.scene.add(...meshes, grass, meadow);
    // Until a camera reports in (review pages, tests), every tree is detailed.
    this.fillTreeLods(0, 0, Infinity);
  }

  /** Distribute trees between the detailed and coarse batches around (x, z). */
  private fillTreeLods(x: number, z: number, nearRadius: number): void {
    const near2 = nearRadius * nearRadius;
    for (const batch of this.treeLods) {
      let n = 0, f = 0;
      for (let i = 0; i < batch.ids.length; i++) {
        if (this.depletedNodes.has(batch.ids[i])) continue;
        const dx = batch.x[i] - x, dz = batch.z[i] - z;
        const target = dx * dx + dz * dz < near2 ? batch.near : batch.far;
        const slot = target === batch.near ? n++ : f++;
        target.setMatrixAt(slot, batch.matrices[i]);
        target.setColorAt(slot, batch.colors[i]);
      }
      batch.near.count = n;
      batch.far.count = f;
      for (const mesh of [batch.near, batch.far]) {
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      }
    }
    this.lodCenter.set(x, z);
    this.lodDirty = false;
  }

  /** Re-run the distribution around the last centre (after harvest or reset). */
  private refreshTreeLods(): void {
    const known = Number.isFinite(this.lodCenter.x);
    this.fillTreeLods(known ? this.lodCenter.x : 0, known ? this.lodCenter.y : 0, known ? TREE_LOD_NEAR : Infinity);
  }

  /** Swap trees between detail levels as the camera moves (cheap: a few hundred matrices). */
  updateLod(camera: THREE.Vector3): void {
    if (!this.lodDirty && Math.hypot(camera.x - this.lodCenter.x, camera.z - this.lodCenter.y) < LOD_REFRESH_STEP) return;
    this.fillTreeLods(camera.x, camera.z, TREE_LOD_NEAR);
  }

  private buildRuins(): void {
    // Kit-built plaza: every visible solid is generated from its collider
    // proxy in gen.centralStructures, so no authored-asset fallback is needed.
    this.scene.add(buildCentralIsland(this.gen));

    const fireLight = new THREE.PointLight(0xff9a63, 4.2, 13, 2);
    fireLight.name = 'middle-island-fire-light';
    fireLight.position.set(0, RUINS_FLOOR_HEIGHT + 2.35, 0);
    fireLight.castShadow = false;
    this.scene.add(fireLight);
  }

  private buildLandmarks(): void {
    const compactModels = new Map(this.gen.pois.map((poi) => (
      [poi.id, poi.id === 'wreck' ? buildWreck()
        : poi.id === 'watchtower' ? buildWatchtower(poi) : gameAssets.cloneLandmark(poi.id)] as const
    )));
    const needsFallback = [...compactModels.values()].some((model) => !model);
    const materials: Record<'wood' | 'metal' | 'stone', THREE.MeshLambertMaterial> | null = needsFallback ? {
      wood: new THREE.MeshLambertMaterial({ color: 0x7d5738, flatShading: true }),
      metal: new THREE.MeshLambertMaterial({ color: 0x5a6a71, flatShading: true }),
      stone: new THREE.MeshLambertMaterial({ color: 0x71776f, flatShading: true }),
    } : null;
    const rustMat = needsFallback
      ? new THREE.MeshLambertMaterial({ color: 0x8a5a3a, flatShading: true })
      : null;
    for (const poi of this.gen.pois) {
      if (poi.id === 'bunker') continue; // Rendered from the shared two-entry layout.
      const barrels = this.gen.decorations.filter((entry) =>
        entry.kind === 'barrel' && entry.owner === poi.id);
      const compactModel = compactModels.get(poi.id);
      if (compactModel) {
        compactModel.name = `poi-${poi.id}`;
        compactModel.position.set(
          poi.x,
          sampleHeight(this.gen.params, poi.x, poi.z),
          poi.z,
        );
        compactModel.rotation.y = poi.structures[0]?.rotY ?? 0;
        if (poi.id === 'wreck') this.wreckSail = compactModel.getObjectByName('wreck-torn-sail') as THREE.Mesh;
        else if (compactModel.userData.compactAsset) {
          // The atlas timber read almost black next to the brighter island
          // palette: lift it on this landmark's private material copy.
          compactModel.traverse((object) => {
            const mesh = object as THREE.Mesh;
            if (!mesh.isMesh || isSharedAssetResource(mesh.material as THREE.Material)) return;
            (mesh.material as THREE.MeshStandardMaterial).color.setRGB(1.45, 1.32, 1.18);
          });
        }
        for (const detail of barrels) {
          const barrel = createEnvironmentModel('barrel', Number(detail.id.slice(-1)) % 2);
          barrel.name = detail.id;
          barrel.position.set(
            detail.x,
            sampleHeight(this.gen.params, detail.x, detail.z),
            detail.z,
          );
          barrel.rotation.y = detail.rot;
          barrel.scale.setScalar(detail.scale);
          this.scene.add(barrel);
        }
        this.scene.add(compactModel);
        continue;
      }
      if (!materials || !rustMat) continue;
      const group = new THREE.Group();
      group.name = `poi-${poi.id}`;
      for (const s of poi.structures) {
        if (/^(combat-cover|poi-upgrade-)/.test(s.name)) continue;
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(s.w, s.h, s.d), materials[s.material]);
        const baseY = sampleHeight(this.gen.params, poi.x, poi.z);
        mesh.position.set(s.x, baseY + (s.yOffset ?? 0) + s.h / 2, s.z);
        mesh.rotation.x = s.rotX ?? 0;
        mesh.rotation.y = s.rotY;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        group.add(mesh);
      }
      // a couple of weathered barrels beside each landmark
      for (const detail of barrels) {
        const barrel = new THREE.Mesh(
          new THREE.CylinderGeometry(0.36, 0.36, 0.95, 10),
          Number(detail.id.slice(-1)) % 2 === 0 ? rustMat : materials.metal,
        );
        barrel.name = detail.id;
        barrel.position.set(
          detail.x,
          sampleHeight(this.gen.params, detail.x, detail.z) + 0.48 * detail.scale,
          detail.z,
        );
        barrel.rotation.y = detail.rot;
        barrel.scale.setScalar(detail.scale);
        barrel.castShadow = true;
        barrel.receiveShadow = true;
        group.add(barrel);
        const rim = new THREE.Mesh(new THREE.TorusGeometry(0.37, 0.03, 6, 12), materials.metal);
        rim.rotation.x = Math.PI / 2;
        rim.position.set(detail.x, barrel.position.y + 0.28 * detail.scale, detail.z);
        rim.scale.setScalar(detail.scale);
        group.add(rim);
      }
      if (poi.id === 'wreck') {
        const sail = new THREE.Mesh(
          new THREE.PlaneGeometry(5.2, 4.4),
          new THREE.MeshLambertMaterial({ color: 0xd5c8a7, side: THREE.DoubleSide }),
        );
        sail.position.set(poi.x, sampleHeight(this.gen.params, poi.x, poi.z) + 5.8, poi.z);
        sail.rotation.y = poi.structures[0].rotY;
        group.add(sail);
      } else if (poi.id === 'watchtower') {
        const signal = new THREE.Mesh(
          new THREE.ConeGeometry(0.65, 1.8, 6),
          new THREE.MeshBasicMaterial({ color: 0xffa24d }),
        );
        signal.position.set(poi.x, sampleHeight(this.gen.params, poi.x, poi.z) + 8.25, poi.z);
        group.add(signal);
      }
      this.scene.add(group);
    }
  }

  private buildSpawnMarkers(): void {
    for (const sp of this.gen.spawns) {
      const y = sampleHeight(this.gen.params, sp.x, sp.z);
      const marker = new THREE.Group();
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(1.7, 2.05, 28),
        new THREE.MeshBasicMaterial({ color: 0xf1bd58, side: THREE.DoubleSide, transparent: true, opacity: 0.78 }),
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.04;
      marker.rotation.y = -sp.angle;
      marker.position.set(sp.x, y, sp.z);
      marker.add(ring);
      marker.add(createEnvironmentModel('spawn_marker'));
      this.scene.add(marker);
    }
  }

  /** Hide an exhausted resource and leave a small, readable remnant. */
  depleteResourceNode(nodeId: number): void {
    if (this.depletedNodes.has(nodeId)) return;
    const entry = this.resourceInstances.get(nodeId);
    const veg = this.gen.vegetation.find((v) => v.id === nodeId);
    if (!entry || !veg) return;
    const hidden = new THREE.Matrix4().makeScale(0, 0, 0);
    for (const mesh of entry.meshes) {
      mesh.setMatrixAt(entry.index, hidden);
      mesh.instanceMatrix.needsUpdate = true;
    }
    if (veg.kind === 'tree') {
      const stump = createEnvironmentModel('stump');
      stump.scale.setScalar(veg.scale);
      stump.position.set(veg.x, veg.y - 0.05, veg.z);
      stump.rotation.y = veg.rot;
      this.scene.add(stump);
      this.resourceRemnants.set(nodeId, stump);
    } else if (veg.kind === 'rock') {
      const chips = createEnvironmentModel('rock_chips');
      chips.scale.setScalar(veg.scale);
      chips.position.set(veg.x, veg.y - 0.03, veg.z);
      chips.rotation.y = veg.rot;
      this.scene.add(chips);
      this.resourceRemnants.set(nodeId, chips);
    }
    this.depletedNodes.add(nodeId);
    if (veg.kind === 'tree') this.refreshTreeLods();
  }

  resetResourceNodes(): void {
    for (const entry of this.resourceInstances.values()) {
      entry.meshes.forEach((mesh, index) => {
        mesh.setMatrixAt(entry.index, entry.matrices[index]);
        mesh.instanceMatrix.needsUpdate = true;
      });
    }
    for (const remnant of this.resourceRemnants.values()) {
      this.scene.remove(remnant);
      disposeObject(remnant);
    }
    this.resourceRemnants.clear();
    this.depletedNodes.clear();
    this.refreshTreeLods();
    this.localFadedBush = null;
  }

  /** Reduce only the local player's enclosing bush so first-person cover stays readable. */
  updateLocalCover(x: number, z: number): boolean {
    const next = bushAt(this.gen, x, z)?.id ?? null;
    if (next === this.localFadedBush) return next !== null;
    if (this.localFadedBush !== null && !this.depletedNodes.has(this.localFadedBush)) {
      this.setBushScale(this.localFadedBush, 1);
    }
    this.localFadedBush = next;
    if (next !== null && !this.depletedNodes.has(next)) this.setBushScale(next, 0.34);
    return next !== null;
  }

  private setBushScale(nodeId: number, factor: number): void {
    const entry = this.resourceInstances.get(nodeId);
    const veg = this.gen.vegetation.find((v) => v.id === nodeId);
    if (!entry || veg?.kind !== 'bush') return;
    entry.meshes.forEach((mesh, index) => {
      const position = new THREE.Vector3();
      const rotation = new THREE.Quaternion();
      const scale = new THREE.Vector3();
      entry.matrices[index].decompose(position, rotation, scale);
      scale.multiplyScalar(factor);
      mesh.setMatrixAt(entry.index, new THREE.Matrix4().compose(position, rotation, scale));
      mesh.instanceMatrix.needsUpdate = true;
    });
  }

  setGraphicsQuality(quality: 'low' | 'medium' | 'high'): void {
    this.grassMesh && (this.grassMesh.visible = quality !== 'low');
    this.flowerMesh && (this.flowerMesh.visible = quality !== 'low');
    this.sun.castShadow = quality !== 'low';
    const size = quality === 'high' ? 2048 : 1024;
    if (this.sun.shadow.mapSize.x !== size) {
      this.sun.shadow.mapSize.set(size, size);
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null;
    }
    this.scene.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;
      // remember the authored intent — forcing castShadow on for everything
      // turned transparent zone walls, water and grass into shadow casters
      if (mesh.userData.baseCastShadow === undefined) mesh.userData.baseCastShadow = mesh.castShadow;
      mesh.castShadow = quality === 'high' && mesh.userData.baseCastShadow === true;
    });
    this.torchLights.forEach((light, index) => {
      light.visible = quality !== 'low' || index % 2 === 0;
    });
  }

  /** three.js keeps compiled materials on the old shadow state when
   *  renderer.shadowMap.enabled is toggled at runtime — force a recompile. */
  refreshShadowMaterials(): void {
    this.scene.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const material of materials) if (material) material.needsUpdate = true;
    });
  }

  setLightingPreset(preset: LightingPreset): void {
    this.lightingPreset = preset;
    this.nightTorches.visible = preset === 'night';
    // Embers, lanterns and lit windows of kit models glow brighter after dark.
    setKitGlow(preset === 'night' ? 1.5 : preset === 'day' ? 0.55 : 0.9);
  }

  private buildZoneCylinder(color: number, opacity: number): THREE.Mesh {
    const geo = new THREE.CylinderGeometry(1, 1, 70, 96, 1, true);
    const mat = new THREE.MeshBasicMaterial({
      color, transparent: true, opacity, side: THREE.DoubleSide, depthWrite: false,
    });
    const m = new THREE.Mesh(geo, mat);
    m.position.y = 25;
    return m;
  }

  /** Per-frame environment update from round time (fog §6.2, day/night, zone). */
  update(t: number, zoneRadius: number, zoneTarget: number, authoritativeTimeOfDay?: number, visualTime = t): void {
    // Water normals touch thousands of vertices. Thirty updates per second
    // keep the small waves smooth while avoiding duplicate GPU uploads on
    // 60/120/144-Hz displays; gameplay/camera still render every frame.
    if (!this.reducedMotion && visualTime - this.lastDeformationAt >= 1 / 30) {
      this.lastDeformationAt = visualTime;
      const waterPositions = this.water.geometry.attributes.position;
      for (let i = 0; i < waterPositions.count; i++) {
        const x = waterPositions.getX(i), z = waterPositions.getY(i);
        waterPositions.setZ(i, Math.sin(x * 0.12 + visualTime * 0.7) * 0.055 + Math.cos(z * 0.16 - visualTime * 0.55) * 0.035);
      }
      waterPositions.needsUpdate = true;
      if (this.wreckSail) {
        const positions = this.wreckSail.geometry.attributes.position;
        const rest = this.wreckSail.userData.restPositions as Float32Array;
        for (let i = 0; i < positions.count; i++) {
          const x = rest[i * 3], y = rest[i * 3 + 1];
          positions.setZ(i, Math.sin(x * 2.1 + visualTime * 1.8) * 0.1 * (1.55 - y));
        }
        positions.needsUpdate = true;
        this.wreckSail.geometry.computeVertexNormals();
      }
      if (this.grassMesh?.visible && this.grassRest) {
        const positions = this.grassMesh.geometry.attributes.position;
        for (let i = 0; i < positions.count; i++) {
          const x = this.grassRest[i * 3], y = this.grassRest[i * 3 + 1];
          positions.setX(i, x + Math.sin(visualTime * 1.45 + x * 2.8) * Math.max(0, y) ** 2 * 0.06);
        }
        positions.needsUpdate = true;
      }
    }
    const night = authoritativeTimeOfDay ?? timeOfDayAt(t, 1, this.lightingPreset ?? undefined);
    const fogDist = fogAt(t, 1, this.lightingPreset ?? undefined);
    this.fog.near = fogDist * 0.25;
    this.fog.far = fogDist;
    if (this.lightingPreset) {
      const style = LIGHTING_STYLE[this.lightingPreset];
      this.fog.color.setHex(style.fog);
      (this.scene.background as THREE.Color).setHex(style.sky);
      this.setSkyColors(style.skyTop, this.fog.color);
      this.sun.intensity = style.sunIntensity;
      this.sun.color.setHex(style.sun);
      this.hemi.intensity = style.hemiIntensity;
      this.hemi.color.setHex(style.hemiSky);
      this.hemi.groundColor.setHex(style.hemiGround);
      const horizontal = Math.cos(style.elevation) * 90;
      this.sun.position.set(
        Math.cos(style.azimuth) * horizontal,
        Math.sin(style.elevation) * 90 + 8,
        Math.sin(style.azimuth) * horizontal,
      );
      (this.water.material as THREE.MeshPhongMaterial).color.setHex(style.water);
      if (this.lightingPreset === 'night') {
        this.torchLights.forEach((light, index) => {
          light.intensity = 5.5 + Math.sin(t * 8.5 + index * 2.17) * 0.75;
        });
      }
    } else {
      // Legacy timeline fallback for old replay/test data without a preset.
      this.fog.color.lerpColors(DAY_FOGC, NIGHT_FOGC, night);
      (this.scene.background as THREE.Color).lerpColors(DAY_SKY, NIGHT_SKY, night);
      this.setSkyColors(this.scene.background as THREE.Color, this.fog.color);
      this.sun.intensity = 1.4 * (1 - night) + 0.12;
      this.sun.color.setHex(night > 0.5 ? 0x9db8e8 : 0xfff2d8);
      this.hemi.intensity = 0.9 * (1 - night) + 0.18;
      const el = Math.PI * 0.4 * (1 - night) + 0.12;
      this.sun.position.set(Math.cos(el) * 80, Math.sin(el) * 90 + 8, 40);
    }

    this.zoneMesh.scale.set(zoneRadius, 1, zoneRadius);
    this.zoneTargetMesh.scale.set(zoneTarget, 1, zoneTarget);
    this.zoneTargetMesh.visible = zoneTarget < zoneRadius - 0.5;
  }

  private setSkyColors(top: number | THREE.Color, horizon: THREE.Color): void {
    const uniforms = (this.sky.material as THREE.ShaderMaterial).uniforms;
    (uniforms.topColor.value as THREE.Color).set(top);
    (uniforms.horizonColor.value as THREE.Color).copy(horizon);
  }

  private buildColliderDebug(): THREE.Group {
    const root = new THREE.Group();
    root.name = 'collision-debug';
    root.renderOrder = 999;
    root.userData.audit = this.auditReport;
    const obstacleBoxes: Array<{
      x: number; y: number; z: number; w: number; h: number; d: number; yaw: number; pitch: number;
    }> = [];
    const walkBoxes: typeof obstacleBoxes = [];
    const cylinders: Array<{ x: number; y: number; z: number; radius: number; h: number }> = [];

    for (const part of this.gen.centralStructures) {
      if (part.shape === 'cylinder') {
        cylinders.push({ x: part.x, y: part.y, z: part.z, radius: part.radius, h: part.h });
      } else {
        (part.walkSurface ? walkBoxes : obstacleBoxes).push({
          x: part.x, y: part.y, z: part.z,
          w: part.w, h: part.h, d: part.d, yaw: part.rotY, pitch: part.rotX,
        });
      }
    }
    for (const poi of this.gen.pois) {
      const baseY = sampleHeight(this.gen.params, poi.x, poi.z);
      for (const part of poi.structures) {
        if (!part.collider) continue;
        (part.walkSurface ? walkBoxes : obstacleBoxes).push({
          x: part.x,
          y: baseY + (part.yOffset ?? 0) + part.h / 2,
          z: part.z,
          w: part.w,
          h: part.h,
          d: part.d,
          yaw: part.rotY,
          pitch: part.rotX ?? 0,
        });
      }
    }
    for (const plant of this.gen.vegetation) {
      if (plant.colliderRadius <= 0) continue;
      const h = plant.kind === 'tree' ? 5 * plant.scale : 1.6 * plant.scale;
      cylinders.push({
        x: plant.x, y: plant.y + h / 2, z: plant.z,
        radius: plant.colliderRadius, h,
      });
    }

    const makeMaterial = (color: number): THREE.MeshBasicMaterial =>
      new THREE.MeshBasicMaterial({
        color, wireframe: true, transparent: true, opacity: 0.58,
        depthTest: false, depthWrite: false, toneMapped: false,
      });
    const boxGeometry = new THREE.BoxGeometry(1, 1, 1);
    const cylinderGeometry = new THREE.CylinderGeometry(1, 1, 1, 10, 1);
    const dummy = new THREE.Object3D();
    const addBoxes = (entries: typeof obstacleBoxes, color: number, name: string) => {
      if (entries.length === 0) return;
      const mesh = new THREE.InstancedMesh(boxGeometry, makeMaterial(color), entries.length);
      mesh.name = name;
      mesh.frustumCulled = false;
      mesh.renderOrder = 999;
      entries.forEach((entry, index) => {
        dummy.position.set(entry.x, entry.y, entry.z);
        dummy.rotation.set(entry.pitch, entry.yaw, 0, 'YXZ');
        dummy.scale.set(entry.w, entry.h, entry.d);
        dummy.updateMatrix();
        mesh.setMatrixAt(index, dummy.matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
      root.add(mesh);
    };
    addBoxes(obstacleBoxes, 0xffa34f, 'debug-solid-boxes');
    addBoxes(walkBoxes, 0x52e7ff, 'debug-walk-surfaces');
    if (cylinders.length > 0) {
      const mesh = new THREE.InstancedMesh(cylinderGeometry, makeMaterial(0x71ef83), cylinders.length);
      mesh.name = 'debug-solid-cylinders';
      mesh.frustumCulled = false;
      mesh.renderOrder = 999;
      cylinders.forEach((entry, index) => {
        dummy.position.set(entry.x, entry.y, entry.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(entry.radius, entry.h, entry.radius);
        dummy.updateMatrix();
        mesh.setMatrixAt(index, dummy.matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
      root.add(mesh);
    }
    root.visible = false;
    this.scene.add(root);
    return root;
  }

  setColliderDebugVisible(visible: boolean): void {
    if (!visible && !this.colliderDebug) return;
    this.colliderDebug ??= this.buildColliderDebug();
    this.colliderDebug.visible = visible;
  }

  worldAudit(): WorldAuditReport {
    return this.auditReport;
  }

  stats(): {
    nightTorches: { count: number; lights: number; visible: boolean };
    middleIsland: { authored: boolean; fallback: boolean };
    colliderDebug: { visible: boolean; meshes: number };
    audit: { errors: number; warnings: number; walkSurfaces: number };
  } {
    return {
      nightTorches: {
        count: this.nightTorches.userData.torchCount as number,
        lights: this.torchLights.length,
        visible: this.nightTorches.visible,
      },
      middleIsland: {
        authored: this.scene.getObjectByName('middle-island') !== undefined,
        fallback: this.scene.getObjectByName('middle-island-fallback') !== undefined,
      },
      colliderDebug: {
        visible: this.colliderDebug?.visible ?? false,
        meshes: this.colliderDebug?.children.length ?? 0,
      },
      audit: {
        errors: this.auditReport.errors,
        warnings: this.auditReport.warnings,
        walkSurfaces: this.auditReport.walkSurfaces,
      },
    };
  }

  dispose(): void {
    disposeObject(this.scene);
    this.sun.shadow.map?.dispose();
    this.scene.clear();
    this.resourceInstances.clear();
    this.treeLods = [];
    this.resourceRemnants.clear();
    this.depletedNodes.clear();
    this.grassMesh = null;
    this.flowerMesh = null;
    this.localFadedBush = null;
    this.torchLights.length = 0;
  }
}
