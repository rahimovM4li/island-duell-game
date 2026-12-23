import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { WeaponType } from '@shared/constants';
import type { PoiKind } from '@shared/worldgen';

const WEAPON_NAMES = [
  'pistol', 'rifle', 'shotgun', 'sniper',
  'grenade', 'smoke', 'flash',
] as const satisfies readonly WeaponType[];
const LANDMARK_NAMES = ['wreck', 'watchtower', 'bunker'] as const satisfies readonly PoiKind[];
const PROP_NAMES = [
  'crate_common', 'crate_good', 'crate_top', 'care', 'bandage', 'plate', 'helmet',
  'pistol_ammo', 'rifle_ammo', 'shell_ammo', 'sniper_ammo',
] as const;
const ENVIRONMENT_NAMES = [
  'tree_pine', 'tree_broadleaf', 'tree_palm',
  'rock_boulder', 'rock_slab', 'rock_cluster',
  'bush', 'grass', 'stump', 'rock_chips', 'rubble', 'barrel',
  'brazier', 'torch', 'spawn_marker', 'ruin_wall', 'ruin_cap',
] as const;
const ASSET_REVISION = '2026-10-01-articulated-fingers';

type AssetWeapon = (typeof WEAPON_NAMES)[number];
type AssetLandmark = (typeof LANDMARK_NAMES)[number];
export type AssetProp = (typeof PROP_NAMES)[number];
export type AssetEnvironment = (typeof ENVIRONMENT_NAMES)[number];

export interface CharacterAsset {
  group: THREE.Group;
  body: THREE.Mesh;
  head: THREE.Mesh;
  hair: THREE.Mesh;
  headPivot: THREE.Object3D;
  helmet: THREE.Mesh;
  weaponSocket: THREE.Group;
  armLeft: THREE.Object3D;
  armRight: THREE.Object3D;
  forearmLeft: THREE.Object3D;
  forearmRight: THREE.Object3D;
  handLeft: THREE.Object3D;
  handRight: THREE.Object3D;
  legLeft: THREE.Object3D;
  legRight: THREE.Object3D;
  shinLeft: THREE.Object3D;
  shinRight: THREE.Object3D;
  footLeft: THREE.Object3D;
  footRight: THREE.Object3D;
  toeLeft: THREE.Object3D;
  toeRight: THREE.Object3D;
}

export interface ViewHandAsset {
  group: THREE.Group;
}
export type ViewHandPose = 'knife' | 'trigger' | 'support';

function publicAsset(path: string): string {
  const url = new URL(`assets/${path}`, document.baseURI);
  url.searchParams.set('v', ASSET_REVISION);
  return url.toString();
}

function collectTemplates<T extends string>(
  root: THREE.Object3D,
  names: readonly T[],
  prefix: string,
): Map<T, THREE.Object3D> {
  const templates = new Map<T, THREE.Object3D>();
  for (const name of names) {
    const object = root.getObjectByName(`${prefix}_${name}`);
    if (!object) throw new Error(`Asset template missing: ${prefix}_${name}`);
    templates.set(name, object);
  }
  return templates;
}

/**
 * Blender object names are scene-global, so repeated child names such as
 * `visual_lod0` are exported as `visual_lod0.001`, `.002`, … even though they
 * live under different asset roots. Resolve the semantic name inside the root
 * instead of accidentally falling back or rendering both LODs at once.
 */
export function findSemanticChild(root: THREE.Object3D, name: string): THREE.Object3D | undefined {
  return root.children.find((child) => child.name === name || child.name.startsWith(`${name}.`));
}

/**
 * Match-scoped instances share geometry and one atlas texture, while each
 * instance gets its own tiny material so pickup fades never affect other items.
 */
class GameAssetLibrary {
  private loadPromise: Promise<boolean> | null = null;
  private weapons = new Map<AssetWeapon, THREE.Object3D>();
  private landmarks = new Map<AssetLandmark, THREE.Object3D>();
  private props = new Map<AssetProp, THREE.Object3D>();
  private environment = new Map<AssetEnvironment, THREE.Object3D>();
  private character: THREE.Object3D | null = null;
  private viewHand: THREE.Object3D | null = null;
  private viewHands = new Map<ViewHandPose, THREE.Object3D>();
  private middleIsland: THREE.Object3D | null = null;
  private butterfly: THREE.Object3D | null = null;
  private atlasMaterial: THREE.MeshStandardMaterial | null = null;

  preload(renderer: THREE.WebGLRenderer): Promise<boolean> {
    if (this.atlasMaterial) return Promise.resolve(true);
    if (!this.loadPromise) this.loadPromise = this.load(renderer);
    return this.loadPromise;
  }

  private async load(renderer: THREE.WebGLRenderer): Promise<boolean> {
    let texture: THREE.Texture | null = null;
    try {
      texture = await new THREE.TextureLoader().loadAsync(publicAsset('island-atlas.png'));
      texture.name = 'island-atlas';
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.flipY = false;
      texture.wrapS = THREE.ClampToEdgeWrapping;
      texture.wrapT = THREE.ClampToEdgeWrapping;
      texture.magFilter = THREE.NearestFilter;
      texture.minFilter = THREE.LinearMipmapLinearFilter;
      texture.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
      texture.userData.assetShared = true;

      const loader = new GLTFLoader();
      loader.setMeshoptDecoder(MeshoptDecoder);
      const [
        weaponGltf, propGltf, environmentGltf, landmarkGltf, characterGltf, middleIslandGltf, handsGltf, knifeGltf,
      ] = await Promise.all([
        loader.loadAsync(publicAsset('weapons.glb')),
        loader.loadAsync(publicAsset('props.glb')),
        loader.loadAsync(publicAsset('environment.glb')),
        loader.loadAsync(publicAsset('landmarks.glb')),
        loader.loadAsync(publicAsset('character.glb')),
        loader.loadAsync(publicAsset('middle-island.glb')),
        loader.loadAsync(publicAsset('view-hands.glb')),
        loader.loadAsync(publicAsset('butterfly.glb')),
      ]);

      const baseMaterial = new THREE.MeshStandardMaterial({
        name: 'island-atlas-material',
        map: texture,
        color: 0xffffff,
        roughness: 0.92,
        metalness: 0,
        flatShading: true,
      });
      this.prepareTemplates(weaponGltf.scene, baseMaterial);
      this.prepareTemplates(propGltf.scene, baseMaterial);
      this.prepareTemplates(environmentGltf.scene, baseMaterial);
      this.prepareTemplates(landmarkGltf.scene, baseMaterial);
      this.prepareStandaloneTemplate(characterGltf.scene);
      this.prepareStandaloneTemplate(middleIslandGltf.scene);
      this.prepareStandaloneTemplate(handsGltf.scene);
      this.prepareStandaloneTemplate(knifeGltf.scene);
      this.butterfly = knifeGltf.scene.getObjectByName('butterfly-knife') ?? null;
      if (!this.butterfly) throw new Error('Asset template missing: butterfly-knife');
      // Broad studio reflections make the bevel readable in both sun and shade.
      // Generated once, shared by all knives; no texture request or per-frame pass.
      const environment = new RoomEnvironment();
      const pmrem = new THREE.PMREMGenerator(renderer);
      const reflection = pmrem.fromScene(environment, 0.04).texture;
      reflection.userData.assetShared = true;
      this.butterfly.traverse(object => {
        const mesh = object as THREE.Mesh;
        if (!mesh.isMesh) return;
        for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
          const metal = material as THREE.MeshStandardMaterial;
          metal.envMap = reflection;
          metal.envMapIntensity = 0.8;
        }
      });
      environment.dispose();
      pmrem.dispose();
      this.viewHands = collectTemplates(handsGltf.scene, ['knife', 'trigger', 'support'] as const, 'hand');
      this.weapons = collectTemplates(weaponGltf.scene, WEAPON_NAMES, 'weapon');
      this.props = collectTemplates(propGltf.scene, PROP_NAMES, 'prop');
      this.environment = collectTemplates(environmentGltf.scene, ENVIRONMENT_NAMES, 'env');
      this.landmarks = collectTemplates(landmarkGltf.scene, LANDMARK_NAMES, 'poi');
      this.character = characterGltf.scene.getObjectByName('player_survivor') ?? null;
      if (!this.character) throw new Error('Asset template missing: player_survivor');
      this.viewHand = characterGltf.scene.getObjectByName('view_hand_root') ?? null;
      this.middleIsland = middleIslandGltf.scene.getObjectByName('middle_island') ?? null;
      if (!this.middleIsland) throw new Error('Asset template missing: middle_island');
      baseMaterial.userData.assetShared = true;
      this.atlasMaterial = baseMaterial;
      return true;
    } catch (error) {
      texture?.dispose();
      this.weapons.clear();
      this.props.clear();
      this.environment.clear();
      this.landmarks.clear();
      this.character = null;
      this.viewHand = null;
      this.viewHands.clear();
      this.middleIsland = null;
      this.butterfly = null;
      console.warn('Compact game assets unavailable; using procedural fallback.', error);
      return false;
    }
  }

  private prepareTemplates(root: THREE.Object3D, material: THREE.Material): void {
    const oldMaterials = new Set<THREE.Material>();
    const oldTextures = new Set<THREE.Texture>();
    root.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh) return;
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      materials.forEach((old) => {
        oldMaterials.add(old);
        const withMap = old as THREE.Material & { map?: THREE.Texture };
        if (withMap.map) oldTextures.add(withMap.map);
      });
      mesh.material = material;
      mesh.geometry.userData.assetShared = true;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
    });
    oldMaterials.forEach((old) => old.dispose());
    oldTextures.forEach((old) => old.dispose());
  }

  /** Keep authored vertex colors and materials for standalone GLBs. */
  private prepareStandaloneTemplate(root: THREE.Object3D): void {
    root.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.geometry.userData.assetShared = true;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const material of materials) {
        material.userData.assetShared = true;
        const withMap = material as THREE.Material & { map?: THREE.Texture };
        if (withMap.map) withMap.map.userData.assetShared = true;
      }
    });
  }

  private clone(template: THREE.Object3D | undefined): THREE.Group | null {
    if (!template || !this.atlasMaterial) return null;
    const model = template.clone(true) as THREE.Group;
    const material = this.instanceMaterial();
    model.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (mesh.isMesh) mesh.material = material;
    });
    model.userData.compactAsset = true;
    return model;
  }

  private instanceMaterial(): THREE.MeshStandardMaterial {
    const material = this.atlasMaterial!.clone();
    material.userData.assetShared = false;
    return material;
  }

  cloneWeapon(weapon: WeaponType | 'none'): THREE.Group | null {
    if (weapon === 'none') return null;
    return this.clone(this.weapons.get(weapon as AssetWeapon));
  }

  cloneButterfly(): THREE.Group | null {
    if (!this.butterfly) return null;
    const model = this.butterfly.clone(true) as THREE.Group;
    model.userData.referenceKnife = true;
    return model;
  }

  cloneLandmark(poi: PoiKind): THREE.Object3D | null {
    if (poi === 'ruins') return null;
    const template = this.landmarks.get(poi as AssetLandmark);
    if (!template || !this.atlasMaterial) return null;
    const lod0 = findSemanticChild(template, 'visual_lod0');
    const lod1 = findSemanticChild(template, 'visual_lod1');
    if (!lod0 || !lod1) return this.clone(template);
    const material = this.instanceMaterial();
    const prepare = (source: THREE.Object3D): THREE.Object3D => {
      const object = source.clone(true);
      object.traverse((child) => {
        const mesh = child as THREE.Mesh;
        if (mesh.isMesh) mesh.material = material;
      });
      return object;
    };
    const model = new THREE.LOD();
    model.addLevel(prepare(lod0), 0);
    model.addLevel(prepare(lod1), 55);
    model.userData.compactAsset = true;
    return model;
  }

  cloneMiddleIsland(): THREE.Object3D | null {
    if (!this.middleIsland) return null;
    const model = this.middleIsland.clone(true);
    model.userData.compactAsset = true;
    model.userData.middleIsland = true;
    return model;
  }

  cloneProp(prop: AssetProp): THREE.Group | null {
    return this.clone(this.props.get(prop));
  }

  cloneEnvironment(asset: AssetEnvironment, lod = 0): THREE.Group | null {
    const template = this.environment.get(asset);
    const visual = template ? (findSemanticChild(template, `visual_lod${lod}`)
      ?? findSemanticChild(template, 'visual_lod0')) : undefined;
    return this.clone(visual);
  }

  createEnvironmentInstances(
    asset: AssetEnvironment, count: number, lod = 0, doubleSided = false,
  ): THREE.InstancedMesh | null {
    const template = this.environment.get(asset);
    const visual = template ? (findSemanticChild(template, `visual_lod${lod}`)
      ?? findSemanticChild(template, 'visual_lod0')) : undefined;
    const mesh = visual as THREE.Mesh | undefined;
    if (!mesh?.isMesh || !this.atlasMaterial) return null;
    const material = this.instanceMaterial();
    if (doubleSided) material.side = THREE.DoubleSide;
    const instances = new THREE.InstancedMesh(mesh.geometry, material, count);
    instances.userData.compactAsset = true;
    instances.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    return instances;
  }

  cloneCharacter(color: number): CharacterAsset | null {
    if (!this.character) return null;
    // The authored Soldier has its own 180° import correction. Keep that
    // transform beneath a neutral actor root: gameplay writes yaw every
    // snapshot and must not overwrite the model's local facing direction.
    const model = cloneSkinned(this.character) as THREE.Group;
    const group = new THREE.Group();
    group.name = 'player_actor';
    group.add(model);
    group.userData.soldierVisualScale = Number(model.userData.legacy_visual_scale ?? 1);
    group.userData.soldierGroundOffset = Number(model.userData.legacy_ground_offset ?? 0);
    const body = group.getObjectByName('player_body') as THREE.Mesh | undefined;
    const head = group.getObjectByName('player_head') as THREE.Mesh | undefined;
    const hair = group.getObjectByName('player_hair') as THREE.Mesh | undefined;
    const legs = group.getObjectByName('player_legs') as THREE.Mesh | undefined;
    const helmet = group.getObjectByName('player_helmet') as THREE.Mesh | undefined;
    const weaponSocket = new THREE.Group();
    weaponSocket.name = 'player_weapon_socket';
    weaponSocket.position.set(0, 0.06, 0);
    weaponSocket.scale.setScalar(0.48);
    group.getObjectByName('DEF-handR')?.add(weaponSocket);
    const headPivot = group.getObjectByName('DEF-head');
    // GLTFLoader removes dots from Blender bone names for animation paths.
    const armLeft = group.getObjectByName('DEF-armL');
    const armRight = group.getObjectByName('DEF-armR');
    const forearmLeft = group.getObjectByName('DEF-lowerarmL');
    const forearmRight = group.getObjectByName('DEF-lowerarmR');
    const handLeft = group.getObjectByName('DEF-handL');
    const handRight = group.getObjectByName('DEF-handR');
    const legLeft = group.getObjectByName('DEF-legL');
    const legRight = group.getObjectByName('DEF-legR');
    const shinLeft = group.getObjectByName('DEF-shin-L');
    const shinRight = group.getObjectByName('DEF-shin-R');
    const footLeft = group.getObjectByName('DEF-footL');
    const footRight = group.getObjectByName('DEF-footR');
    const toeLeft = group.getObjectByName('DEF-toesL');
    const toeRight = group.getObjectByName('DEF-toesR');
    if (!body?.isMesh || !head?.isMesh || !hair?.isMesh || !legs?.isMesh || !helmet?.isMesh || !weaponSocket.parent
      || !headPivot || !armLeft || !armRight || !forearmLeft || !forearmRight
      || !handLeft || !handRight || !legLeft || !legRight
      || !shinLeft || !shinRight || !footLeft || !footRight || !toeLeft || !toeRight) {
      return null;
    }
    armLeft.rotation.x -= 0.9;
    armRight.rotation.x -= 0.9;
    group.userData.soldierArmRest = -0.9;
    const lod1 = findSemanticChild(group, 'visual_lod1');
    if (lod1) lod1.visible = false;
    group.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh) return;
      const needsPrivateMaterial = mesh === body || mesh === head || mesh === legs;
      if (!needsPrivateMaterial) return;
      const originals = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      const materials = originals.map((original) => {
        const material = original.clone() as THREE.MeshStandardMaterial;
        material.userData.assetShared = false;
        if (mesh === body || mesh === legs) {
          material.color.lerp(new THREE.Color(color), 0.32);
        }
        return material;
      });
      mesh.material = Array.isArray(mesh.material) ? materials : materials[0];
    });
    helmet.visible = false;
    group.userData.compactAsset = true;
    return {
      group, body, head, hair, headPivot, helmet, weaponSocket,
      armLeft, armRight, forearmLeft, forearmRight, handLeft, handRight,
      legLeft, legRight, shinLeft, shinRight, footLeft, footRight, toeLeft, toeRight,
    };
  }

  cloneViewHand(color: number, pose?: ViewHandPose): ViewHandAsset | null {
    const posed = pose ? this.viewHands.get(pose) : undefined;
    if (posed) {
      const group = new THREE.Group();
      group.add(posed.clone(true));
      group.userData.compactAsset = true;
      group.userData.anatomicalHand = true;
      group.userData.gripCenter = new THREE.Vector3().fromArray(posed.userData.grip_center);
      group.traverse((object) => {
        const mesh = object as THREE.Mesh;
        if (!mesh.isMesh) return;
        const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        const copies = materials.map((material) => {
          const copy = material.clone();
          copy.userData.assetShared = false;
          return copy;
        });
        mesh.material = Array.isArray(mesh.material) ? copies : copies[0];
        mesh.castShadow = false;
        mesh.receiveShadow = false;
      });
      return { group };
    }
    if (pose) return null;
    if (!this.viewHand || !this.atlasMaterial) return null;
    const group = this.viewHand.clone(true) as THREE.Group;
    group.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh) return;
      const material = this.instanceMaterial();
      if (mesh.name.startsWith('view_hand_accent')) material.color.setHex(color);
      mesh.material = material;
    });
    group.userData.compactAsset = true;
    return { group };
  }
}

export const gameAssets = new GameAssetLibrary();

export function isSharedAssetResource(resource: { userData?: Record<string, unknown> } | null | undefined): boolean {
  return resource?.userData?.assetShared === true;
}
