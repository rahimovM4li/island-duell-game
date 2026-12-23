import { chromium } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
const label = process.argv[2] ?? 'current';
const out = 'art/reviews/upper-body-overhaul';
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ channel: 'msedge', headless: true });
try {
  const page = await browser.newPage();
  // Keep a single source snapshot during capture if another editor saves a
  // file. Re-running the script creates a fresh page with the latest source.
  await page.routeWebSocket(/.*/, socket => {
    const server = socket.connectToServer();
    server.onMessage(() => {});
  });
  await page.goto('http://localhost:5173/animation-review.html');
  await page.waitForFunction(() => window.__animationReview);
  const results = await page.evaluate(async () => {
    const T = await import('/node_modules/.vite/deps/three.js');
    const { reloadPose } = await import('/src/first-person-weapon.ts');
    const r = window.__animationReview; r.stop(); r.renderer.setSize(360, 400);
    const camera = new T.PerspectiveCamera(43, .9, .05, 100);
    const results = [];
    const cases = [
      { name: 'carry' }, { name: 'aim', aim: true },
      { name: 'aim up', aim: true, pitch: 1.1 }, { name: 'aim down', aim: true, pitch: -1.1 },
      { name: 'sprint', speed: 9 }, { name: 'magazine', reload: .4 }, { name: 'bolt', reload: .84 },
      { name: 'crouch', sneak: true, aim: true }, { name: 'prone', prone: true, aim: true },
    ];
    for (const weapon of ['pistol', 'rifle', 'shotgun', 'sniper']) {
      const canvas = document.createElement('canvas'); canvas.width = 360 * cases.length; canvas.height = 1200;
      const ctx = canvas.getContext('2d'); const metrics = [];
      for (let column = 0; column < cases.length; column++) {
        const c = cases[column]; r.reset();
        for (let i = 0; i < 90; i++) {
          r.entities.updatePlayer('review', 0, .1, 0, 0, c.pitch ?? 0, true, weapon, !!c.sneak, !!c.prone, !!c.aim, false,
            { speed: c.speed ?? 0, vx: 0, vz: -(c.speed ?? 0), grounded: true, sprinting: c.speed > 7 });
          r.entities.update(1 / 60, i / 60);
        }
        const rig = r.entities.players.get('review');
        if (c.reload) {
          const pose = reloadPose(c.reload);
          const magazine = rig.weapon.getObjectByName('moving-magazine');
          const bolt = rig.weapon.getObjectByName('moving-bolt');
          magazine.position.y = -pose.magazine * .52; magazine.rotation.z = pose.magazine * -.15;
          bolt.position.z = pose.bolt * .13;
          for (let i = 0; i < 60; i++) rig.gunHold.update(1 / 60, rig.weapon, {
            pistol: weapon === 'pistol', aiming: 0, sprinting: false, speed: 0, pitch: 0,
            reloadProgress: c.reload, recoil: 0, weight: 1,
          });
        }
        const measurement = r.measure();
        measurement.bodyMinY = new T.Box3().setFromObject(rig.group.getObjectByName('player_body'), true).min.y;
        const targetName = c.reload ? (c.reload < .7 ? 'weapon-magazine-grip' : 'weapon-bolt-grip') : 'weapon-support-grip';
        measurement.palms[0] = rig.handLeft.localToWorld(new T.Vector3(0, .085, -.018))
          .distanceTo(rig.weapon.getObjectByName(targetName).getWorldPosition(new T.Vector3()));
        metrics.push({ name: c.name, ...measurement });
        for (let row = 0; row < 3; row++) {
          const angle = [-.65, -Math.PI / 2, .65][row];
          const chest = rig.group.getObjectByName('DEF-Chest').getWorldPosition(new T.Vector3());
          camera.position.copy(chest).add(new T.Vector3(Math.sin(angle) * 2.0, .15, -Math.cos(angle) * 2.0));
          camera.lookAt(chest.x, chest.y - .12, chest.z - .16);
          r.renderer.render(r.scene, camera); ctx.drawImage(r.renderer.domElement, column * 360, row * 400);
          ctx.fillStyle = '#142521'; ctx.font = '20px sans-serif'; ctx.fillText(`${weapon} ${c.name}`, column * 360 + 12, row * 400 + 28);
        }
      }
      results.push({ weapon, png: canvas.toDataURL().split(',')[1], metrics });
    }
    return results;
  });
  for (const result of results) {
    await writeFile(`${out}/${label}-${result.weapon}.png`, Buffer.from(result.png, 'base64'));
    await writeFile(`${out}/${label}-${result.weapon}.json`, JSON.stringify(result.metrics, null, 2));
    console.log(result.weapon, result.metrics.map(m => ({ name: m.name, wrists: m.wrists.map(n => +n.toFixed(1)), palms: m.palms })));
  }
  const matrix = await page.evaluate(() => {
    const r = window.__animationReview; const rows = [];
    for (const weapon of ['pistol', 'rifle', 'shotgun', 'sniper'])
      for (const stance of ['standing', 'crouched', 'prone'])
        for (const pitch of [-1.1, -.6, 0, .6, 1.1]) {
          r.reset();
          for (let frame = 0; frame < 90; frame++) {
            r.entities.updatePlayer('review', 0, .1, 0, 1.2, pitch, true, weapon,
              stance === 'crouched', stance === 'prone', true, false,
              { speed: 0, vx: 0, vz: 0, grounded: true });
            r.entities.update(1 / 60, frame / 60);
          }
          const m = r.measure();
          const muzzle = r.entities.players.get('review').weapon.getObjectByName('muzzle');
          const muzzleY = muzzle.getWorldPosition(r.camera.position.clone()).y;
          rows.push({ weapon, stance, pitch, muzzleY, wrists: m.wrists, palms: m.palms });
        }
    return rows;
  });
  await writeFile(`${out}/${label}-matrix.json`, JSON.stringify(matrix, null, 2));
  // Exercise the actual update path, including reload clocks, stance blends,
  // moving magazine/bolt targets and changing headings. Settled screenshots
  // cannot reveal a one-frame hand separation during these transitions.
  const stress = await page.evaluate(async () => {
    const T = await import('/node_modules/.vite/deps/three.js');
    const { reloadPose } = await import('/src/first-person-weapon.ts');
    const { WEAPONS } = await import('/@id/@shared/constants');
    const r = window.__animationReview, rows = [];
    for (const weapon of ['pistol', 'rifle', 'shotgun', 'sniper']) for (const fps of [30, 60, 120]) {
      r.reset();
      const row = { weapon, fps, frames: 0, maxPalm: 0, maxWrist: 0, failures: [] };
      for (let frame = 0; frame < fps * 12; frame++) {
        const t = frame / fps, phase = Math.floor(t / 2) % 6;
        const stance = ['standing', 'crouched', 'prone', 'crouched', 'standing', 'standing'][phase];
        const pitch = Math.sin(t * 1.7) * 1.1;
        r.entities.updatePlayer('review', 0, .1, 0, Math.sin(t * .9) * 2, pitch, true, weapon,
          stance === 'crouched', stance === 'prone', t % 3 < 1.5, false,
          { speed: 0, vx: 0, vz: 0, grounded: true, reloading: t > .75 && t % 3 < 2.6 });
        if (frame % Math.round(fps * .7) === 0) r.entities.triggerPlayerFire('review');
        r.entities.update(1 / fps, t);
        const rig = r.entities.players.get('review');
        const progress = rig.reloading ? Math.min(.99, rig.reloadElapsed / (WEAPONS[weapon].reloadTime ?? 1)) : -1;
        const pose = reloadPose(progress);
        const support = rig.weapon.getObjectByName('weapon-support-grip').getWorldPosition(new T.Vector3())
          .lerp(rig.weapon.getObjectByName('weapon-magazine-grip').getWorldPosition(new T.Vector3()), pose.magazineHand)
          .lerp(rig.weapon.getObjectByName('weapon-bolt-grip').getWorldPosition(new T.Vector3()), pose.boltHand);
        const hands = [rig.handLeft, rig.handRight];
        const m = {
          palms: hands.map((hand, i) => hand.localToWorld(new T.Vector3(0, .085, -.018))
            .distanceTo(i ? rig.weapon.getObjectByName('weapon-primary-grip').getWorldPosition(new T.Vector3()) : support)),
          wrists: hands.map(hand => T.MathUtils.radToDeg(hand.getWorldPosition(new T.Vector3())
            .sub(hand.parent.getWorldPosition(new T.Vector3())).angleTo(new T.Vector3(0, 1, 0)
              .applyQuaternion(hand.getWorldQuaternion(new T.Quaternion()))))),
        };
        row.frames++;
        row.maxPalm = Math.max(row.maxPalm, ...m.palms);
        row.maxWrist = Math.max(row.maxWrist, ...m.wrists);
        if (m.palms.some(n => !Number.isFinite(n) || n > .004) || m.wrists.some(n => !Number.isFinite(n) || n > 45)) {
          if (row.failures.length < 5) row.failures.push({ t, stance, pitch, progress, palms: m.palms, wrists: m.wrists });
        }
      }
      rows.push(row);
    }
    return rows;
  });
  await writeFile(`${out}/${label}-stress.json`, JSON.stringify(stress, null, 2));
  if (process.argv.includes('--verify')) {
    const rows = [...matrix, ...results.flatMap(r => r.metrics.map(m => ({ weapon: r.weapon, ...m })))];
    const failed = rows.filter(r => r.palms.some(n => !Number.isFinite(n) || n > .004)
      || r.wrists.some(n => !Number.isFinite(n) || n > 45)
      || (r.name === 'prone' && r.bodyMinY < -.01)
      || (r.stance === 'prone' && !(r.muzzleY >= .025)));
    if (failed.length) throw new Error(`Upper-body constraints failed: ${JSON.stringify(failed)}`);
    console.log(`Verified ${rows.length} actual-rig poses: palm contact < 4 mm and wrist bend < 45 degrees.`);
    const failedStress = stress.filter(r => r.failures.length);
    if (failedStress.length) throw new Error(`Continuous upper-body constraints failed: ${JSON.stringify(failedStress)}`);
    console.log(`Verified ${stress.reduce((sum, r) => sum + r.frames, 0)} continuous frames at 30/60/120 fps.`);
  }
} finally { await browser.close(); }
