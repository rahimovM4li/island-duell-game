import * as THREE from 'three';
import { Entities } from './entities';
import { gameAssets } from './game-assets';
import type { WeaponType } from '../../shared/src/constants';
import { GRAVITY, JUMP_SPEED, PRONE_SPEED, SNEAK_SPEED, SPRINT_SPEED } from '../../shared/src/constants';

const scene = new THREE.Scene(); scene.background = new THREE.Color(0xa7bac2);
scene.add(new THREE.HemisphereLight(0xffffff, 0x637151, 2.2));
const light = new THREE.DirectionalLight(0xffe4c5, 2.5); light.position.set(-3, 6, -4); scene.add(light);
const floor = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.MeshStandardMaterial({ color: 0x819477 }));
floor.rotation.x = -Math.PI / 2; scene.add(floor);
const grid = new THREE.GridHelper(400, 400, 0x54654b, 0x76876c); grid.position.y = 0.001; scene.add(grid);
const camera = new THREE.PerspectiveCamera(38, innerWidth / innerHeight, 0.1, 500);
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setSize(innerWidth, innerHeight); renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5)); document.body.append(renderer.domElement);
await gameAssets.preload(renderer);
const entities = new Entities(scene, camera, 1);
const options = { direction: 90, speed: 4, weapon: 'rifle' as WeaponType, view: 'front', aim: false, reload: false,
  pitch: 0, yaw: 0, pause: false, stance: 'standing', timeScale: 1 };
let time = 0, x = 0, z = 0, height = 0, vy = 0, automatic = true;
function reset() { entities.removePlayer('review'); entities.ensurePlayer('review', 0); x = z = time = height = vy = 0; }
function jump() { if (height === 0) vy = JUMP_SPEED; }
reset();
function draw() {
  const angles: Record<string, number> = { front: 0, back: Math.PI, left: Math.PI / 2, right: -Math.PI / 2, three: -0.65 };
  // Keep the camera in world space so a turn can actually be seen.
  const angle = angles[options.view] ?? 0;
  const centre = options.stance === 'prone' ? .42 : options.stance === 'crouched' ? .8 : 1.05;
  const targetX = x - (options.stance === 'prone' ? Math.sin(options.yaw) * .85 : 0);
  const targetZ = z - (options.stance === 'prone' ? Math.cos(options.yaw) * .85 : 0);
  camera.position.set(targetX - Math.sin(angle) * 4.1, centre + .4 + height * .3, targetZ - Math.cos(angle) * 4.1);
  camera.lookAt(targetX, centre + height * .3, targetZ); renderer.render(scene, camera);
}
function step(dt: number) {
  const angle = options.direction * Math.PI / 180;
  const velocity = new THREE.Vector3(Math.sin(angle) * options.speed, 0, -Math.cos(angle) * options.speed).applyAxisAngle(new THREE.Vector3(0, 1, 0), options.yaw);
  x += velocity.x * dt; z += velocity.z * dt; time += dt;
  if (height > 0 || vy > 0) { height = Math.max(0, height + vy * dt - GRAVITY * dt * dt / 2); vy -= GRAVITY * dt; }
  const grounded = height === 0 && vy <= 0;
  entities.updatePlayer('review', x, .1 + height, z, options.yaw, options.pitch, true, options.weapon,
    options.stance === 'crouched', options.stance === 'prone', options.aim, false,
    { speed: options.speed, vx: velocity.x, vy, vz: velocity.z, grounded,
      sprinting: options.speed > 7 && options.stance === 'standing', reloading: options.reload });
  entities.update(dt, time);
  if (grounded) vy = 0;
}
function measure() {
  // This inspector intentionally measures the exact render rig, including skin.
  const rig = (entities as any).players.get('review');
  rig.group.updateMatrixWorld(true);
  const p = (b: THREE.Object3D) => b.getWorldPosition(new THREE.Vector3());
  const local = (b: THREE.Object3D) => rig.group.worldToLocal(p(b)).toArray();
  const gripError = (hand: THREE.Object3D, name: string) => {
    const grip = rig.weapon.getObjectByName(name);
    return grip ? hand.localToWorld(new THREE.Vector3(0, 0.085, -0.018)).distanceTo(p(grip)) : 0;
  };
  const wristBend = (forearm: THREE.Object3D, hand: THREE.Object3D) => {
    const forearmDirection = p(hand).sub(p(forearm)).normalize();
    const handDirection = new THREE.Vector3(0, 1, 0).applyQuaternion(hand.getWorldQuaternion(new THREE.Quaternion()));
    return THREE.MathUtils.radToDeg(forearmDirection.angleTo(handDirection));
  };
  return { motion: rig.gait.reviewState(), locomotion: rig.locomotion, action: rig.action, height, vy,
    feet: [p(rig.footLeft).toArray(), p(rig.footRight).toArray()],
    elbows: [local(rig.forearmLeft), local(rig.forearmRight)], shoulders: [local(rig.armLeft), local(rig.armRight)],
    wrists: [wristBend(rig.forearmLeft, rig.handLeft), wristBend(rig.forearmRight, rig.handRight)],
    palms: [gripError(rig.handLeft, 'weapon-support-grip'), gripError(rig.handRight, 'weapon-primary-grip')],
    sole: new THREE.Box3().setFromObject(rig.group.getObjectByName('player_boots'), true).min.y };
}
(window as any).__animationReview = { options, reset, step, draw, measure, jump, entities, renderer, scene, camera,
  stop: () => { automatic = false; }, capture: () => renderer.domElement.toDataURL().split(',')[1] };
for (const key of ['direction', 'speed', 'weapon', 'view', 'pitch', 'yaw', 'stance', 'timeScale', 'aim', 'reload', 'pause'] as const) {
  const element = document.getElementById(key) as HTMLInputElement;
  if (key === 'direction') element.value = String(options.direction);
  element.addEventListener('input', () => {
    (options as any)[key] = element.type === 'checkbox' ? element.checked : ['direction','speed','pitch','yaw','timeScale'].includes(key) ? Number(element.value) : element.value;
    if (key === 'stance') {
      const maximum = options.stance === 'prone' ? PRONE_SPEED : options.stance === 'crouched' ? SNEAK_SPEED : SPRINT_SPEED;
      const speed = document.getElementById('speed') as HTMLInputElement;
      options.speed = Math.min(options.speed, maximum); speed.max = String(maximum); speed.value = String(options.speed);
    }
    document.getElementById('speedValue')!.textContent = String(options.speed);
  });
}
document.getElementById('reset')!.onclick = reset;
document.getElementById('jump')!.onclick = jump;
document.getElementById('fire')!.onclick = () => options.weapon === 'knife'
  ? entities.triggerPlayerMelee('review') : entities.triggerPlayerFire('review');
document.getElementById('turn')!.onclick = () => {
  options.speed = 0; options.yaw += Math.PI / 2;
  options.yaw = Math.atan2(Math.sin(options.yaw), Math.cos(options.yaw));
  (document.getElementById('yaw') as HTMLInputElement).value = String(options.yaw);
  (document.getElementById('speed') as HTMLInputElement).value = '0';
  document.getElementById('speedValue')!.textContent = '0';
};
let previous = performance.now(), lastStats = 0;
function tick(now: number) {
  const dt = Math.min(0.05, (now - previous) / 1000); previous = now;
  if (automatic) {
    if (!options.pause) step(dt * options.timeScale);
    draw();
    if (now - lastStats > 500) { document.getElementById('stats')!.textContent = JSON.stringify(measure().motion, null, 1); lastStats = now; }
  }
  requestAnimationFrame(tick);
}
requestAnimationFrame(tick);
addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); });

