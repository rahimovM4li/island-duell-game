// Dev-only review page (not part of the production bundle): renders the real
// World for a seed from fixed cameras so environment art can be compared.
import * as THREE from 'three';
import { generateWorld } from '@shared/worldgen';
import { sampleHeight } from '@shared/terrain';
import type { LightingPreset } from '@shared/timeline';
import { World } from './world';
import { gameAssets } from './game-assets';

const params = new URLSearchParams(location.search);
const seed = Number(params.get('seed') ?? 424242);
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(1);
renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.08;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
document.body.append(renderer.domElement);
const camera = new THREE.PerspectiveCamera(75, innerWidth / innerHeight, 0.08, 400);
await gameAssets.preload(renderer);
const gen = generateWorld(seed, 3);
const world = new World(gen);
world.setGraphicsQuality('high');
world.setLightingPreset((params.get('preset') ?? 'day') as LightingPreset);
const ground = (x: number, z: number) => sampleHeight(gen.params, x, z);

type View = { eye: [number, number, number]; target: [number, number, number]; fov?: number };
function views(): Record<string, View> {
  const sp = gen.spawns[0];
  const toCentre = Math.atan2(-sp.z, -sp.x);
  const trees = gen.vegetation.filter(v => v.kind === 'tree');
  // densest tree spot
  let best = trees[0], bestN = 0;
  for (const t of trees) {
    const n = trees.filter(o => Math.hypot(o.x - t.x, o.z - t.z) < 14).length;
    if (n > bestN) { bestN = n; best = t; }
  }
  const palms = trees.filter(t => t.variant === 'palm');
  const palm = palms[0];
  const rock = gen.vegetation.find(v => v.kind === 'rock' && v.variant === 'slab')!;
  const tower = gen.pois.find(p => p.id === 'watchtower')!;
  const wreck = gen.pois.find(p => p.id === 'wreck')!;
  const off = (x: number, z: number, a: number, d: number, h: number): [number, number, number] =>
    [x + Math.cos(a) * d, ground(x + Math.cos(a) * d, z + Math.sin(a) * d) + h, z + Math.sin(a) * d];
  return {
    overview: { eye: [0, 95, 150], target: [0, 0, 10], fov: 55 },
    spawn: { eye: [sp.x, ground(sp.x, sp.z) + 1.65, sp.z], target: [sp.x + Math.cos(toCentre) * 20, ground(sp.x, sp.z) + 0.5, sp.z + Math.sin(toCentre) * 20] },
    shoulder: { eye: off(sp.x, sp.z, toCentre + Math.PI, 3, 2.6), target: [sp.x + Math.cos(toCentre) * 12, ground(sp.x, sp.z) + 1.2, sp.z + Math.sin(toCentre) * 12] },
    forest: { eye: off(best.x, best.z, 0.6, 16, 2.2), target: [best.x, best.y + 2.5, best.z] },
    palm: { eye: off(palm.x, palm.z, Math.atan2(palm.z, palm.x), 13, 3), target: [palm.x, palm.y + 3, palm.z] },
    rock: { eye: off(rock.x, rock.z, 1.2, 6, 2.2), target: [rock.x, rock.y + 0.6, rock.z] },
    tower: { eye: off(tower.x, tower.z, tower.rootYaw + Math.PI / 2, 16, 4), target: [tower.x, ground(tower.x, tower.z) + 3.5, tower.z] },
    wreck: { eye: off(wreck.x, wreck.z, -0.6, 20, 5), target: [wreck.x, ground(wreck.x, wreck.z) + 2, wreck.z] },
    centre: { eye: [6, 24, 30], target: [0, 3, 0] },
    beach: { eye: off(palm.x, palm.z, Math.atan2(palm.z, palm.x), 14, 1.8), target: [palm.x * 0.7, 2, palm.z * 0.7] },
  };
}
const all = views();
function show(name: string): void {
  const v = all[name] ?? all.overview;
  camera.fov = v.fov ?? 75; camera.updateProjectionMatrix();
  camera.position.set(...v.eye); camera.lookAt(...v.target);
  world.update(30, 400, 400, undefined, 1);
  if (name === 'overview') { const fog = world.scene.fog as THREE.Fog; fog.near = 160; fog.far = 420; }
  renderer.render(world.scene, camera);
  const info = renderer.info.render;
  document.getElementById('info')!.textContent = `${name}  calls=${info.calls} tris=${info.triangles}`;
  (window as any).__reviewStats = { calls: info.calls, triangles: info.triangles };
}
(window as any).showView = show;
(window as any).__world = world;
(window as any).viewNames = Object.keys(all);
show(params.get('view') ?? 'overview');
(window as any).__reviewReady = true;
