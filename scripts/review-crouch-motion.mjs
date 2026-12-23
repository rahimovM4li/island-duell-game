import { chromium } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
const folder = 'art/reviews/character-states';
await mkdir(folder, { recursive: true });
const browser = await chromium.launch({ channel: 'msedge', headless: true });
try {
  const page = await browser.newPage();
  await page.goto('http://localhost:5173/animation-review.html');
  await page.waitForFunction(() => window.__animationReview);
  const result = await page.evaluate(async () => {
    const T = await import('/node_modules/.vite/deps/three.js');
    const r = window.__animationReview; r.stop(); r.renderer.setSize(400, 400);
    const camera = new T.PerspectiveCamera(35, 1, .05, 100);
    const sheet = document.createElement('canvas'); sheet.width = 2400; sheet.height = 800;
    const ctx = sheet.getContext('2d'); const metrics = [];
    for (const fps of [30, 60, 120]) for (const yaw of [0, 1.2]) for (const direction of [0, 45, 90, 135, 180, 225, 270, 315]) {
      r.reset(); let x = 0, z = 0, previous = null, maxStep = 0, maxContactDrift = 0, minAnkle = Infinity, minWidth = Infinity, minSole = Infinity;
      const velocity = new T.Vector3(Math.sin(direction * Math.PI / 180), 0, -Math.cos(direction * Math.PI / 180)).multiplyScalar(3.2).applyAxisAngle(new T.Vector3(0, 1, 0), yaw);
      for (let i = 0; i < fps * 3; i++) {
        x += velocity.x / fps; z += velocity.z / fps;
        r.entities.updatePlayer('review', x, .1, z, yaw, 0, true, 'rifle', true, false, false, false,
          { speed: 3.2, vx: velocity.x, vy: 0, vz: velocity.z, grounded: true });
        r.entities.update(1 / fps, i / fps);
        const rig = r.entities.players.get('review'); rig.group.updateMatrixWorld(true);
        const feet = ['L', 'R'].map(side => rig.group.getObjectByName(`DEF-foot${side}`).getWorldPosition(new T.Vector3()));
        if(i>fps/2) minWidth=Math.min(minWidth, feet[1].clone().sub(feet[0]).applyAxisAngle(new T.Vector3(0,1,0),-yaw).x);
        if (i > fps / 2) for (let foot = 0; foot < 2; foot++) {
          minAnkle = Math.min(minAnkle, feet[foot].y);
          const step = feet[foot].distanceTo(previous[foot]); maxStep = Math.max(maxStep, step * fps / 60);
          if (Math.abs(feet[foot].y - .127) < .0001 && Math.abs(previous[foot].y - .127) < .0001) maxContactDrift = Math.max(maxContactDrift, step);
        }
        if (i > fps / 2 && i % 4 === 0) {
          const boots = rig.group.getObjectByName('player_boots');
          boots.skeleton.update(); const vertex = new T.Vector3();
          for (let v = 0; v < boots.geometry.attributes.position.count; v++) {
            boots.getVertexPosition(v, vertex).applyMatrix4(boots.matrixWorld);
            minSole = Math.min(minSole, vertex.y);
          }
        }
        if (fps === 60 && yaw === 0 && [0,90].includes(direction) && i >= 65 && i <= 90 && (i - 65) % 5 === 0) {
          const column = (i - 65) / 5, row = direction === 0 ? 0 : 1;
          camera.position.set(x - (direction===0?4.1:0), 1.4, z - (direction===0?.6:4.1)); camera.lookAt(x, .85, z);
          r.renderer.render(r.scene, camera); ctx.drawImage(r.renderer.domElement, column * 400, row * 400);
          ctx.fillStyle='white';ctx.font='17px sans-serif';ctx.fillText(`${direction}° · frame ${i}`, column*400+12,row*400+24);
        }
        previous = feet;
      }
      metrics.push({fps,yaw,direction,maxStep,maxContactDrift,minAnkle,minWidth,minSole});
    }
    return { png: sheet.toDataURL().split(',')[1], metrics };
  });
  await writeFile(`${folder}/crouch-motion.png`, Buffer.from(result.png,'base64'));
  await writeFile(`${folder}/crouch-motion.json`, JSON.stringify(result.metrics,null,2));
  console.log(JSON.stringify({cases:result.metrics.length,maxContactDrift:Math.max(...result.metrics.map(m=>m.maxContactDrift)),
    maxStep:Math.max(...result.metrics.map(m=>m.maxStep)),minWidth:Math.min(...result.metrics.map(m=>m.minWidth)),minSole:Math.min(...result.metrics.map(m=>m.minSole))}));
  if (result.metrics.some(m => m.maxContactDrift > .003 || m.maxStep > .30 || m.minAnkle < .08 || m.minWidth < .08 || m.minSole < -.015)) process.exitCode = 1;
} finally { await browser.close(); }
