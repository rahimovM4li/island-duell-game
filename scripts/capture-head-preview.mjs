import { chromium } from '@playwright/test';
import { mkdir } from 'node:fs/promises';

const output = 'art/reviews/player-soldier-sketchfab';
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const page = await browser.newPage({ viewport: { width: 900, height: 900 } });
page.on('pageerror', error => process.stderr.write(`${error.message}\n`));
page.on('console', message => { if (['error', 'warning'].includes(message.type())) process.stderr.write(`${message.type()}: ${message.text()}\n`); });
page.on('response', response => { if (response.status() >= 400) process.stderr.write(`${response.status()} ${response.url()}\n`); });
try {
  await page.goto('http://localhost:5173/', { waitUntil: 'domcontentloaded' });
  await page.evaluate(async () => {
    const THREE = await import('/node_modules/.vite/deps/three.js');
    const { Entities } = await import('/src/entities.ts');
    const { gameAssets } = await import('/src/game-assets.ts');
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x9fbfc4);
    scene.add(new THREE.HemisphereLight(0xffffff, 0x435c47, 2.2));
    const key = new THREE.DirectionalLight(0xffdfb1, 2.4);
    key.position.set(-3, 6, 5);
    scene.add(key);
    const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 20);
    const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    renderer.setSize(900, 900);
    if (!await gameAssets.preload(renderer)) throw new Error('Character asset failed to load');
    renderer.domElement.style.cssText = 'position:fixed;inset:0;z-index:10000;width:900px;height:900px';
    document.body.append(renderer.domElement);
    const entities = new Entities(scene, camera, 1);
    entities.ensurePlayer('preview', 0);
    window.__captureHead = (view, helmet) => {
      entities.updatePlayer('preview', 0, 0.1, 0, Math.PI, 0, true, 'knife', false, false, false, helmet);
      for (let frame = 0; frame < 60; frame++) entities.update(1 / 60, frame / 60);
      camera.position.set(view === 'side' ? 1.45 : 0, 1.85, view.startsWith('back') ? -1.45 : 1.45);
      camera.lookAt(0, 1.73, 0);
      renderer.render(scene, camera);
      const rig = entities.players.get('preview');
      const hair = new THREE.Box3().setFromObject(rig.hair, true);
      const boots = new THREE.Box3().setFromObject(rig.group.getObjectByName('player_boots'), true);
      return { crown: hair.max.y - rig.group.position.y, sole: boots.min.y - rig.group.position.y };
    };
  });
  for (const [view, helmet] of [['front', false], ['side', false], ['back', false], ['back-helmet', true]]) {
    const bounds = await page.evaluate(({ view, helmet }) => window.__captureHead(view, helmet), { view, helmet });
    if (!helmet && (Math.abs(bounds.crown - 1.9623) > 0.02 || Math.abs(bounds.sole + 0.005) > 0.02)) {
      throw new Error(`Character proportions changed: ${JSON.stringify(bounds)}`);
    }
    await page.screenshot({ path: `${output}/head-${view}.png` });
  }
} finally {
  await browser.close();
}
