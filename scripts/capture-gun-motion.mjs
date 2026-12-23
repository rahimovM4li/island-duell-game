import { chromium } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
const phase = process.argv[2] ?? 'after';
const output = 'art/reviews/player-soldier-sketchfab';
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ channel: 'msedge', headless: true,
  args: ['--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'] });
try {
  const page = await browser.newPage({ viewport: { width: 900, height: 900 } });
  page.on('pageerror', error => console.error(error.message));
  page.on('console', message => { if (message.text().startsWith('Gun review:')) console.log(message.text()); });
  await page.goto('http://localhost:5173/');
  const result = await page.evaluate(async (stillsOnly) => {
    const THREE = await import('/node_modules/.vite/deps/three.js');
    const { Entities } = await import('/src/entities.ts');
    const { gameAssets } = await import('/src/game-assets.ts');
    const scene = new THREE.Scene(); scene.background = new THREE.Color(0xa6bbc0);
    scene.add(new THREE.HemisphereLight(0xffffff, 0x586345, 2.3));
    const key = new THREE.DirectionalLight(0xffe1bd, 2.3); key.position.set(-3, 6, 4); scene.add(key);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), new THREE.MeshStandardMaterial({ color: 0x7d956e }));
    floor.rotation.x = -Math.PI / 2; scene.add(floor);
    const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100);
    const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }); renderer.setSize(600, 600);
    await gameAssets.preload(renderer);
    const entities = new Entities(scene, camera, 1);
    const canvas = document.createElement('canvas'); canvas.width = canvas.height = 900;
    const ctx = canvas.getContext('2d');
    document.body.append(canvas); canvas.style.cssText = 'position:fixed;inset:0;z-index:99999';
    let z = 0, time = 0;
    const frame = (weapon, speed, aim, sprint, dt, side = false, reload = false, draw = true) => {
      time += dt; z += speed * dt;
      entities.ensurePlayer('preview', 0);
      entities.updatePlayer('preview', 0, 0.1, z, Math.PI, 0, true, weapon, false, false, aim, reload,
        { speed, vx: 0, vz: speed, grounded: true, sprinting: sprint });
      entities.update(dt, time);
      camera.position.set(side ? 3.3 : 1.6, 1.55, z + (side ? 2 : 3.7)); camera.lookAt(0, 1.05, z);
      if (draw) { renderer.render(scene, camera); ctx.drawImage(renderer.domElement, 0, 0, 900, 900); }
      return entities.players.get('preview');
    };
    const sheets = {}, measures = {};
    for (const weapon of ['pistol', 'rifle', 'shotgun', 'sniper']) {
      const sheet = document.createElement('canvas'); sheet.width = 1600; sheet.height = 800;
      const sheetCtx = sheet.getContext('2d'); let maxRight = 0, maxLeft = 0;
      const poses = [[2, false, false, 'Gehen'], [6.3, false, false, 'Laufen'], [9, false, true, 'Sprint'], [3, true, false, 'Zielen']];
      for (let i = 0; i < poses.length; i++) {
        const [speed, aim, sprint, label] = poses[i];
        for (let n = 0; n < 40; n++) {
          const rig = frame(weapon, speed, aim, sprint, 1 / 30, false, false, false);
          if (n > 30) {
            rig.group.updateMatrixWorld(true);
            const grip = name => rig.weapon.getObjectByName(name).getWorldPosition(new THREE.Vector3());
            const palm = hand => hand.localToWorld(new THREE.Vector3(0, 0.085, -0.018));
            maxRight = Math.max(maxRight, palm(rig.handRight).distanceTo(grip('weapon-primary-grip')));
            maxLeft = Math.max(maxLeft, palm(rig.handLeft).distanceTo(grip('weapon-support-grip')));
          }
        }
        for (let side = 0; side < 2; side++) {
          frame(weapon, speed, aim, sprint, 0, Boolean(side));
          sheetCtx.drawImage(canvas, i * 400, side * 400, 400, 400);
          sheetCtx.fillStyle = '#15271e'; sheetCtx.font = '18px sans-serif'; sheetCtx.fillText(`${weapon} · ${label}`, i * 400 + 12, side * 400 + 25);
        }
      }
      sheets[weapon] = sheet.toDataURL().split(',')[1]; measures[weapon] = { maxRightGripError: maxRight, maxLeftGripError: maxLeft };
    }
    if (stillsOnly) return { sheets, measures, video: null };
    console.log('Gun review: recording');
    const stream = canvas.captureStream(60), recorder = new MediaRecorder(stream, { mimeType: 'video/webm;codecs=vp9', videoBitsPerSecond: 3500000 });
    const chunks = []; recorder.ondataavailable = e => chunks.push(e.data);
    const complete = new Promise(resolve => recorder.onstop = async () => {
      const bytes = new Uint8Array(await new Blob(chunks).arrayBuffer()); let str = '';
      for (let i = 0; i < bytes.length; i += 16384) str += String.fromCharCode(...bytes.subarray(i, i + 16384)); resolve(btoa(str));
    });
    recorder.start(); let elapsed = 0, last = performance.now();
    const sections = [['rifle', 6.3, false, false, 'Gewehr · Laufen'], ['rifle', 9, false, true, 'Gewehr · Sprint'],
      ['rifle', 3, true, false, 'Gewehr · Zielen'], ['pistol', 6.3, false, false, 'Pistole · Laufen'],
      ['shotgun', 6.3, false, false, 'Schrotflinte · Laufen'], ['sniper', 6.3, false, false, 'Scharfschützengewehr · Laufen']];
    await new Promise((resolve, reject) => { const tick = now => { try {
      const passed = (now - last) / 1000;
      const dt = Math.min(0.10, passed); last = now; elapsed += passed;
      const index = Math.min(sections.length - 1, Math.floor(elapsed / 3));
      const [weapon, speed, aim, sprint, label] = sections[index];
      frame(weapon, speed, aim, sprint, dt, elapsed % 3 > 1.5);
      ctx.fillStyle = '#14241ddd'; ctx.fillRect(20, 20, 620, 54); ctx.fillStyle = 'white'; ctx.font = '22px sans-serif'; ctx.fillText(label, 36, 55);
      if (elapsed < sections.length * 3) setTimeout(() => tick(performance.now()), 16); else resolve();
      } catch (error) { reject(error); }
    }; tick(performance.now()); });
    console.log('Gun review: encoding');
    recorder.stop(); const video = await complete; stream.getTracks().forEach(t => t.stop());
    return { sheets, measures, video };
  }, process.argv.includes('--stills'));
  for (const [weapon, png] of Object.entries(result.sheets)) await writeFile(`${output}/gun-${phase}-${weapon}.png`, Buffer.from(png, 'base64'));
  if (result.video) await writeFile(`${output}/gun-${phase}.webm`, Buffer.from(result.video, 'base64'));
  await writeFile(`${output}/gun-${phase}.json`, JSON.stringify(result.measures, null, 2));
  console.log(result.measures);
} finally { await browser.close(); }
