import { chromium } from '@playwright/test';
import { mkdir } from 'node:fs/promises';

const output = 'art/reviews/player-soldier-sketchfab';
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const page = await browser.newPage({ viewport: { width: 900, height: 900 } });
try {
  await page.goto('http://localhost:5173/', { waitUntil: 'domcontentloaded' });
  await page.evaluate(async () => {
    const THREE = await import('/node_modules/.vite/deps/three.js');
    const { Entities } = await import('/src/entities.ts');
    const { gameAssets } = await import('/src/game-assets.ts');
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x9fbfc4);
    const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 50);
    camera.position.set(0, 1.75, 4.4);
    camera.lookAt(0, 1.05, 0);
    scene.add(new THREE.HemisphereLight(0xffffff, 0x435c47, 2.2));
    const key = new THREE.DirectionalLight(0xffdfb1, 2.4);
    key.position.set(-3, 6, 5);
    scene.add(key);
    const floor = new THREE.Mesh(new THREE.CylinderGeometry(1.25, 1.35, 0.15, 16),
      new THREE.MeshStandardMaterial({ color: 0x799773, roughness: 1 }));
    floor.position.y = -0.08;
    scene.add(floor);
    const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    renderer.setSize(900, 900);
    renderer.setPixelRatio(1);
    if (!await gameAssets.preload(renderer)) throw new Error('Character asset failed to load');
    renderer.domElement.style.cssText = 'position:fixed;inset:0;z-index:10000;width:900px;height:900px';
    document.body.append(renderer.domElement);
    const entities = new Entities(scene, camera, 1);
    entities.startVictoryCelebration('preview', true, 0, 0, 0, Math.PI, 0, 'rifle', false);
    window.__captureVictory = (seconds, reduced = false) => {
      entities.endVictoryCelebration();
      entities.startVictoryCelebration('preview', true, 0, 0, 0, Math.PI, 0, 'rifle', reduced);
      for (let frame = 0; frame < Math.round(seconds * 60); frame++) {
        const time = (frame + 1) / 60;
        const t = Math.max(0, Math.min(1, (time - 1.05) / 0.38));
        entities.setVictoryDanceWeight(t * t * (3 - 2 * t));
        entities.update(1 / 60, time);
      }
      renderer.render(scene, camera);
    };
  });
  for (const [label, seconds, reduced] of [
    ['settle', 0.45, false],
    ['raise', 1.45, false],
    ['hold', 2.4, false],
    ['reduced', 1.4, true],
  ]) {
    await page.evaluate(({ seconds, reduced }) => window.__captureVictory(seconds, reduced), { seconds, reduced });
    await page.screenshot({ path: `${output}/victory-${label}.png` });
  }
} finally {
  await browser.close();
}
