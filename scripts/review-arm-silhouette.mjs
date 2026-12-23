import { chromium } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
const label = process.argv[2] ?? 'current';
const folder = 'art/reviews/arm-silhouette';
await mkdir(folder, { recursive: true });
const browser = await chromium.launch({ channel: 'msedge', headless: true });
try {
  const page = await browser.newPage();
  await page.goto('http://localhost:5173/animation-review.html');
  await page.waitForFunction(() => window.__animationReview);
  const result = await page.evaluate(async () => {
    const T = await import('/node_modules/.vite/deps/three.js');
    const r = window.__animationReview; r.stop(); r.renderer.setSize(500, 500);
    const camera = new T.PerspectiveCamera(35, 1, .05, 100);
    const sheet = document.createElement('canvas'); sheet.width = 2000; sheet.height = 1000;
    const ctx = sheet.getContext('2d'); const metrics = [];
    for (let row = 0; row < 2; row++) {
      Object.assign(r.options, { weapon: 'rifle', aim: !!row, speed: 0, pitch: 0, yaw: 0 }); r.reset();
      for (let i = 0; i < 90; i++) r.step(1 / 60);
      metrics.push(r.measure());
      const rig = r.entities.players.get('review');
      metrics[row].wristBend = ['L', 'R'].map(s => {
        const arm = rig.group.getObjectByName(`DEF-lowerarm${s}`), hand = rig.group.getObjectByName(`DEF-hand${s}`);
        const fore = hand.getWorldPosition(new T.Vector3()).sub(arm.getWorldPosition(new T.Vector3())).normalize();
        const fingers = new T.Vector3(0,1,0).applyQuaternion(hand.getWorldQuaternion(new T.Quaternion()));
        return fore.angleTo(fingers) * 180 / Math.PI;
      });
      for (let column = 0; column < 4; column++) {
        const angle = [0, -.8, -Math.PI / 2, Math.PI][column];
        camera.position.set(Math.sin(angle) * 1.8, 1.5, -Math.cos(angle) * 1.8); camera.lookAt(0, 1.4, 0);
        r.renderer.render(r.scene, camera); ctx.drawImage(r.renderer.domElement, column * 500, row * 500);
      }
    }
    return { png: sheet.toDataURL().split(',')[1], metrics };
  });
  await writeFile(`${folder}/${label}.png`, Buffer.from(result.png, 'base64'));
  await writeFile(`${folder}/${label}.json`, JSON.stringify(result.metrics, null, 2));
  console.log(JSON.stringify(result.metrics));
} finally { await browser.close(); }
