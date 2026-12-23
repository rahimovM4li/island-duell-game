import { chromium } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
const label = process.argv[2] ?? 'current';
const folder = 'art/reviews/character-states';
await mkdir(folder, { recursive: true });
const browser = await chromium.launch({ channel: 'msedge', headless: true });
try {
  const page = await browser.newPage();
  await page.goto('http://localhost:5173/animation-review.html');
  await page.waitForFunction(() => window.__animationReview);
  const result = await page.evaluate(async () => {
    const T = await import('/node_modules/.vite/deps/three.js');
    const r = window.__animationReview; r.stop(); r.renderer.setSize(480, 480);
    const camera = new T.PerspectiveCamera(35, 1, .05, 100);
    const sheet = document.createElement('canvas'); sheet.width = 2400; sheet.height = 960;
    const ctx = sheet.getContext('2d'); const metrics = [];
    const states = [{ name: 'stand' }, { name: 'crouch', sneak: true }, { name: 'prone', prone: true },
      { name: 'jump-rise', air: true, vy: 4 }, { name: 'jump-fall', air: true, vy: -5 }];
    for (let column = 0; column < states.length; column++) {
      const state = states[column];
      r.reset();
      for (let i = 0; i < 90; i++) {
        r.entities.updatePlayer('review', 0, .1, 0, 0, 0, true, 'rifle', !!state.sneak, !!state.prone, false, false,
          { speed: 0, vx: 0, vy: state.vy ?? 0, vz: 0, grounded: !state.air });
        r.entities.update(1 / 60, i / 60);
      }
      const rig = r.entities.players.get('review'); rig.group.updateMatrixWorld(true);
      metrics.push({ name: state.name, root: rig.group.position.toArray(),
        joints: ['DEF-legL', 'DEF-shin-L', 'DEF-footL', 'DEF-toesL', 'DEF-Chest', 'DEF-head'].map(name => ({
          name, p: rig.group.getObjectByName(name).getWorldPosition(new T.Vector3()).toArray(),
          q: rig.group.getObjectByName(name).quaternion.toArray(),
        })) });
      for (let row = 0; row < 2; row++) {
        const angle = row ? -Math.PI / 2 : 0;
        const centerZ = state.prone ? -.85 : 0, centerY = state.prone ? .25 : .95;
        camera.position.set(Math.sin(angle) * 4.3, state.prone ? 1.2 : 1.4, centerZ - Math.cos(angle) * 4.3);
        camera.lookAt(0, centerY, centerZ);
        r.renderer.render(r.scene, camera); ctx.drawImage(r.renderer.domElement, column * 480, row * 480);
        ctx.fillStyle = 'white'; ctx.font = '18px sans-serif'; ctx.fillText(state.name, column * 480 + 12, row * 480 + 26);
      }
    }
    return { png: sheet.toDataURL().split(',')[1], metrics };
  });
  await writeFile(`${folder}/${label}.png`, Buffer.from(result.png, 'base64'));
  await writeFile(`${folder}/${label}.json`, JSON.stringify(result.metrics, null, 2));
  console.log(JSON.stringify(result.metrics));
} finally { await browser.close(); }
