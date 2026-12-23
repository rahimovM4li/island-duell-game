// Dev-only line-up of every environment model (not part of the production build).
// ?row=trees|rocks|small|props  &angle=<deg>  &dist=<m>
import * as THREE from 'three';
import { createEnvironmentModel, ENVIRONMENT_VARIANTS, type EnvironmentModelKind } from './environment-models';
import { createBlockyCharacter } from './blocky-character';

const params = new URLSearchParams(location.search);
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(1);
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xc4dde6);
scene.fog = new THREE.Fog(0xc4dde6, 40, 120);
scene.add(new THREE.HemisphereLight(0xd4ecff, 0x8c7d58, 1.3));
const sun = new THREE.DirectionalLight(0xfff0d4, 1.6 * Math.PI / 2);
sun.position.set(14, 22, 10);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -22, right: 22, top: 22, bottom: -22, near: 1, far: 80 });
sun.shadow.normalBias = 0.04;
scene.add(sun);
const ground = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), new THREE.MeshLambertMaterial({ color: 0x6f9a3e }));
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);

const rows: Record<string, EnvironmentModelKind[]> = {
  trees: ['tree_pine', 'tree_broadleaf', 'tree_palm'],
  rocks: ['rock_boulder', 'rock_slab', 'rock_cluster', 'rock_chips', 'stump'],
  small: ['bush', 'grass', 'flowers'],
  props: ['barrel', 'torch', 'spawn_marker'],
};
const row = params.get('row') ?? 'trees';
const kinds = rows[row] ?? rows.trees;
const spacing = row === 'trees' ? 6 : row === 'small' ? 2.6 : 3.2;
const items: Array<[EnvironmentModelKind, number]> = [];
for (const kind of kinds) for (let v = 0; v < (ENVIRONMENT_VARIANTS[kind] ?? 1); v++) items.push([kind, v]);
items.forEach(([kind, variant], i) => {
  const mesh = createEnvironmentModel(kind, variant);
  mesh.position.x = (i - (items.length - 1) / 2) * spacing;
  scene.add(mesh);
});
// A character for scale.
const actor = createBlockyCharacter(0xd94c3d);
actor.group.position.set(-((items.length - 1) / 2) * spacing - spacing * 0.7, 0.1, 1.5);
actor.group.traverse(o => { if ((o as THREE.Mesh).isMesh) o.castShadow = true; });
scene.add(actor.group);

const angle = THREE.MathUtils.degToRad(Number(params.get('angle') ?? 20));
const dist = Number(params.get('dist') ?? (items.length * spacing * 0.75 + 4));
const lookY = row === 'trees' ? 3 : 0.8;
const camera = new THREE.PerspectiveCamera(40, innerWidth / innerHeight, 0.1, 300);
const focus = params.get('focus');
const fx = focus === null ? 0 : (Number(focus) - (items.length - 1) / 2) * spacing;
camera.position.set(fx + Math.sin(angle) * dist, lookY + dist * Number(params.get('pitch') ?? 0.22), Math.cos(angle) * dist);
camera.lookAt(fx, lookY, 0);
renderer.render(scene, camera);
const info = renderer.info.render;
(window as any).__kit = { triangles: info.triangles, calls: info.calls,
  items: items.map(([k, v]) => `${k}:${v}=${createEnvironmentModel(k, v).geometry.attributes.position.count / 3}`) };
(window as any).__kitReady = true;
