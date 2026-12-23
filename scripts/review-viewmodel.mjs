// Run with the Vite client on port 5173. Drive the real GLB hands and
// weapon controller deterministically, independently of display refresh.
import { chromium } from '@playwright/test';

const browser = await chromium.launch({ channel: 'msedge' });
try {
  const page = await browser.newPage();
  await page.goto('http://localhost:5173/animation-review.html');
  await page.waitForFunction(() => window.__animationReview);
  const rows = await page.evaluate(() => {
    const r = window.__animationReview;
    r.stop();
    const e = r.entities;
    e.clearPlayers();
    const results = [];
    for (const fps of [30, 60, 120]) for (const type of ['rifle', 'pistol', 'shotgun', 'sniper']) {
      e.resetPlayerAnimations();
      e.setViewWeapon(type);
      const hand = e.viewRoot.getObjectByName('support-hand');
      const trigger = e.viewRoot.getObjectByName('trigger-hand');
      const point = hand.position.clone();
      const row = { type, fps, frames: 0, maxGrip: 0, maxReturnSpeed: 0, maxPull: 0, blocked: {} };
      let previous;
      function step(phase, seconds) {
        for (let frame = 0; frame < Math.round(seconds * fps); frame++) {
          e.update(1 / fps, ++row.frames / fps);
          const stats = e.viewmodelStats();
          if (stats.primaryGripError === null || stats.supportGripError === null) throw Error('Missing GLB grips');
          row.maxGrip = Math.max(row.maxGrip, stats.primaryGripError, stats.supportGripError);
          if (stats.centerObstruction) {
            const key = phase + '/' + stats.centerObstruction;
            row.blocked[key] = (row.blocked[key] ?? 0) + 1;
          }
          hand.getWorldPosition(point);
          if (phase === 'cancel') row.maxReturnSpeed = Math.max(row.maxReturnSpeed, point.distanceTo(previous) * fps);
          previous ??= point.clone();
          previous.copy(point);
          if (phase === 'fire') trigger.traverse(mesh => {
            const index = mesh.morphTargetDictionary?.pull;
            if (index !== undefined) row.maxPull = Math.max(row.maxPull, mesh.morphTargetInfluences[index]);
          });
        }
      }
      step('hip', 0.5);
      e.setViewMotion(9, true, true);
      step('sprint', 0.5);
      e.setViewMotion(9, true, false, 5);
      step('rise', 0.25);
      e.setViewMotion(9, true, false, -5);
      step('fall', 0.25);
      e.setViewMotion(5, false, true);
      step('land', 0.35);
      e.setAiming(true);
      e.setViewVisible(type !== 'sniper');
      step('aim', 0.6);
      e.addMuzzleFlash(r.camera);
      step('fire', 0.25);
      e.setAiming(false);
      e.setViewVisible(true);
      step('unzoom', 0.5);
      e.setReloading(true, 2);
      step('reload', 2.1);
      e.setReloading(true, 2);
      step('reach', 0.8);
      e.setReloading(false);
      step('cancel', 0.4);
      results.push(row);
    }
    return results;
  });
  console.table(rows);
  const failures = rows.filter(row => !(row.maxGrip < 0.001 && row.maxReturnSpeed < 6 && row.maxPull > 0.8)
    || Object.keys(row.blocked).length);
  if (failures.length) throw Error(JSON.stringify(failures));
} finally {
  await browser.close();
}
