import { chromium } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';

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
    const { gaitTiming } = await import('/src/soldier-locomotion.ts');
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x9fbfc4);
    scene.add(new THREE.HemisphereLight(0xffffff, 0x435c47, 2.2));
    const key = new THREE.DirectionalLight(0xffdfb1, 2.4);
    key.position.set(-3, 6, 5);
    scene.add(key);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(200, 200),
      new THREE.MeshStandardMaterial({ color: 0x799773, roughness: 1 }));
    floor.rotation.x = -Math.PI / 2;
    scene.add(floor);
    const grid = new THREE.GridHelper(200, 200, 0x607358, 0x607358);
    grid.position.y = 0.001;
    scene.add(grid);
    const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 50);
    const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    renderer.setSize(900, 900);
    if (!await gameAssets.preload(renderer)) throw new Error('Character asset failed to load');
    renderer.domElement.style.cssText = 'position:fixed;inset:0;z-index:10000;width:900px;height:900px';
    document.body.append(renderer.domElement);
    const entities = new Entities(scene, camera, 1);
    window.__captureCycle = (speed, sprinting, lateral = false, slope = 0) => {
      entities.footGroundSampler = slope ? (x, z) => ({ height: -z * slope,
        normal: new THREE.Vector3(0, 1, slope).normalize() }) : undefined;
      entities.removePlayer('preview'); entities.ensurePlayer('preview', 0);
      floor.rotation.x = -Math.PI / 2 + Math.atan(slope); grid.rotation.x = Math.atan(slope);
      const sheet = document.createElement('canvas'); sheet.width = 1600; sheet.height = 800;
      const ctx = sheet.getContext('2d');
      const frequency = THREE.MathUtils.lerp(THREE.MathUtils.clamp(speed / 1.87, 0.55, 1.45),
        THREE.MathUtils.clamp(speed / 3.01, 1.1, sprinting ? 2.6 : 2.25), THREE.MathUtils.smoothstep(speed, 2.1, 4.5));
      let frame = 0;
      const advance = () => {
        const x = lateral ? speed * frame / 60 : 0, z = lateral ? 0 : speed * frame / 60;
        const height = -z * slope;
        entities.updatePlayer('preview', x, height + 0.1, z, Math.PI, 0, true, 'knife', false, false, false, false,
          { speed, vx: lateral ? speed : 0, vz: lateral ? 0 : speed, grounded: true, sprinting });
        entities.update(1 / 60, frame / 60);
        camera.position.set(x + 4.0, height + 1.5, z + 2.4); camera.lookAt(x, height + 0.95, z);
        floor.position.set(x, height, z);
        frame++;
      };
      for (let i = 0; i < 120; i++) advance();
      for (let i = 0; i < 8; i++) {
        const target = 120 + Math.round(i * 60 / frequency / 8);
        while (frame < target) advance();
        renderer.render(scene, camera);
        const x = (i % 4) * 400, y = Math.floor(i / 4) * 400;
        ctx.drawImage(renderer.domElement, x, y, 400, 400);
        ctx.fillStyle = '#14251c'; ctx.font = '18px sans-serif'; ctx.fillText(`Phase ${i + 1}/8`, x + 15, y + 28);
      }
      floor.rotation.x = -Math.PI / 2; grid.rotation.x = 0;
      entities.footGroundSampler = undefined;
      return sheet.toDataURL('image/png').split(',')[1];
    };
    window.__recordGait = async () => {
      entities.removePlayer('preview');
      entities.ensurePlayer('preview', 0);
      const composite = document.createElement('canvas');
      composite.width = composite.height = 900;
      const context = composite.getContext('2d');
      const stream = composite.captureStream(60);
      const recorder = new MediaRecorder(stream, { mimeType: 'video/webm;codecs=vp9', videoBitsPerSecond: 4500000 });
      const chunks = [];
      recorder.ondataavailable = event => chunks.push(event.data);
      const completed = new Promise(resolve => recorder.onstop = async () => {
        const bytes = new Uint8Array(await new Blob(chunks).arrayBuffer());
        let binary = '';
        for (let offset = 0; offset < bytes.length; offset += 16384) binary += String.fromCharCode(...bytes.subarray(offset, offset + 16384));
        resolve(btoa(binary));
      });
      recorder.start();
      let x = 0, z = 0, elapsed = 0, last = performance.now();
      const sections = [
        [3, 'Anlaufen / Gehen', 0, 2, false], [3, 'Laufen', 0, 6.3, false],
        [3, 'Sprint', 0, 9, true], [2, 'Abbremsen / Stand', 0, 0, false],
        [3, 'Rückwärts', 0, -3, false], [3, 'Seitwärts links', -4, 0, false],
        [3, 'Seitwärts rechts', 4, 0, false], [3, 'Diagonal', 3, 3, false],
        [3, 'Kurve / Richtungswechsel', 0, 4, false],
        [3, 'Schnelle Stopps / Neustart', 0, 4, false], [2, 'Abschluss', 0, 0, false],
      ];
      const total = sections.reduce((sum, section) => sum + section[0], 0);
      let currentVx = 0, currentVz = 0;
      await new Promise(resolve => {
        const frame = now => {
          const dt = Math.min(0.04, (now - last) / 1000); last = now; elapsed += dt;
          let start = 0, section = sections[sections.length - 1];
          for (const candidate of sections) { if (elapsed < start + candidate[0]) { section = candidate; break; } start += candidate[0]; }
          const turning = section[1].startsWith('Kurve');
          const yaw = Math.PI + (turning ? (elapsed - start) * 0.6 : 0);
          const wantedX = turning ? -Math.sin(yaw) * 4 : section[2];
          const wantedZ = turning ? -Math.cos(yaw) * 4 : section[3];
          currentVx = THREE.MathUtils.damp(currentVx, wantedX, 9, dt);
          currentVz = THREE.MathUtils.damp(currentVz, wantedZ, 9, dt);
          if (section[1].startsWith('Schnelle')) { currentVx = 0; currentVz = (elapsed - start) % 0.6 < 0.1 ? 0 : 4; }
          const vx = currentVx, vz = currentVz;
          x += vx * dt; z += vz * dt;
          entities.updatePlayer('preview', x, 0.1, z, yaw, 0, true, 'knife', false, false, false, false,
            { speed: Math.hypot(vx, vz), vx, vz, grounded: true, sprinting: section[4] });
          entities.update(dt, elapsed);
          const angle = 0.7 + elapsed * Math.PI / 16;
          camera.position.set(x + Math.sin(angle) * 4.2, 1.7, z + Math.cos(angle) * 4.2);
          camera.lookAt(x, 1, z);
          floor.position.x = x;
          floor.position.z = z;
          renderer.render(scene, camera);
          context.drawImage(renderer.domElement, 0, 0);
          context.fillStyle = '#152521dd'; context.fillRect(20, 20, 430, 62);
          context.fillStyle = '#ffffff'; context.font = '24px sans-serif';
          context.fillText(section[1], 36, 59);
          if (elapsed < total) requestAnimationFrame(frame); else resolve();
        };
        requestAnimationFrame(frame);
      });
      recorder.stop();
      const result = await completed;
      stream.getTracks().forEach(track => track.stop());
      return result;
    };
    window.__checkGait = (speed, vx, vz, sprinting) => {
      entities.removePlayer('preview');
      entities.ensurePlayer('preview', 0);
      let maxStep = 0, minSole = Infinity;
      let previous = [];
      for (let frame = 0; frame < 300; frame++) {
        entities.updatePlayer('preview', vx * frame / 60, 0.1, vz * frame / 60, Math.PI, 0, true, 'knife', false, false, false, false,
          { speed, vx, vz, grounded: true, sprinting });
        entities.update(1 / 60, frame / 60);
        const rig = entities.players.get('preview');
        rig.group.updateMatrixWorld(true);
        const current = [rig.footLeft, rig.footRight].map(foot => foot.getWorldPosition(new THREE.Vector3()));
        if (frame > 60) current.forEach((foot, i) => {
          maxStep = Math.max(maxStep, foot.distanceTo(previous[i]));
        });
        if (frame > 60 && frame % 3 === 0) {
          minSole = Math.min(minSole, new THREE.Box3().setFromObject(rig.group.getObjectByName('player_boots'), true).min.y);
        }
        previous = current;
      }
      return { source: 'retargeted-clips', maxStep, minSole };
    };
    window.__captureMotion = (pose, side = false) => {
      entities.removePlayer('preview');
      entities.ensurePlayer('preview', 0);
      const strafing = pose === 'strafe-left' || pose === 'strafe-right';
      const moving = strafing || pose === 'walk' || pose === 'sprint' || pose === 'sneak' || pose === 'retreat';
      const speed = strafing ? 4 : pose === 'sprint' ? 8 : pose === 'walk' ? 4 : pose === 'sneak' ? 2 : pose === 'retreat' ? 3 : 0;
      const prone = pose === 'prone';
      const sneak = pose === 'sneak';
      const aim = pose === 'aim';
      const gun = aim ? 'pistol' : 'knife';
      const yaw = Math.PI;
      let x = 0, z = 0;
      for (let frame = 0; frame < 85; frame++) {
        x += strafing ? (pose === 'strafe-left' ? -speed : speed) / 60 : 0;
        z += moving && !strafing ? (pose === 'retreat' ? -speed : speed) / 60 : 0;
        entities.updatePlayer('preview', x, 0.1, z, yaw, 0, true, gun, sneak, prone, aim, false,
          { speed, vx: strafing ? (pose === 'strafe-left' ? -speed : speed) : 0, vz: moving && !strafing ? (pose === 'retreat' ? -speed : speed) : 0, grounded: true,
            sprinting: pose === 'sprint' });
        entities.update(1 / 60, frame / 60);
      }
      camera.position.set(side ? (prone ? 4.2 : 3.5) : 0, prone ? 1.9 : 1.75,
        side ? (prone ? 0 : 3) : 4.4);
      camera.lookAt(0, prone ? 0.35 : 1.05, prone ? 0.75 : 0);
      camera.position.z += z;
      camera.position.x += x;
      floor.position.x = x;
      floor.position.z = z;
      const rig = entities.players.get('preview');
      rig.group.updateMatrixWorld(true);
      const boots = rig.group.getObjectByName('player_boots');
      const bounds = new THREE.Box3().setFromObject(boots, true);
      const body = new THREE.Box3().setFromObject(rig.body, true);
      const hands = new THREE.Box3().setFromObject(rig.group.getObjectByName('player_hands'), true);
      const toeL = rig.toeLeft.getWorldPosition(new THREE.Vector3());
      const toeR = rig.toeRight.getWorldPosition(new THREE.Vector3());
      const joint = (bone) => bone.getWorldPosition(new THREE.Vector3()).toArray();
      renderer.render(scene, camera);
      return { rootY: rig.group.position.y, bootMinY: bounds.min.y,
        bootBounds: { min: bounds.min.toArray(), max: bounds.max.toArray() },
        motionSource: rig.gait.reviewState(),
        bodyMinY: body.min.y, handsMinY: hands.min.y,
        toeL: toeL.y, toeR: toeR.y, head: rig.headPivot.getWorldPosition(new THREE.Vector3()).toArray(),
        hip: joint(rig.legLeft), knee: joint(rig.shinLeft), ankle: joint(rig.footLeft) };
    };
  });
  const results = {};
  for (const [name, speed, sprint, lateral, slope] of [['walk', 2, false, false, 0], ['run', 6.3, false, false, 0], ['sprint', 9, true, false, 0], ['strafe', 4, false, true, 0], ['uphill', 2, false, false, -0.15], ['downhill', 2, false, false, 0.15]]) {
    const sheet = await page.evaluate(args => window.__captureCycle(...args), [speed, sprint, lateral, slope]);
    await writeFile(`${output}/cycle-${name}.png`, Buffer.from(sheet, 'base64'));
  }
  for (const [name, speed, vx, vz, sprint] of [
    ['walk', 2, 0, 2, false], ['run', 6.3, 0, 6.3, false], ['sprint', 9, 0, 9, true],
    ['back', 3, 0, -3, false], ['strafe', 4, 4, 0, false],
  ]) results[`contact-${name}`] = await page.evaluate(args => window.__checkGait(...args), [speed, vx, vz, sprint]);
  for (const pose of ['idle', 'strafe-left', 'strafe-right', 'walk', 'sprint', 'sneak', 'retreat', 'aim', 'prone']) {
    for (const side of ['walk', 'sprint', 'retreat', 'sneak', 'prone'].includes(pose) ? [false, true] : [false]) {
      const name = side ? `${pose}-side` : pose;
      results[name] = await page.evaluate(({ pose, side }) => window.__captureMotion(pose, side), { pose, side });
      await page.screenshot({ path: `${output}/motion-${name}.png` });
    }
  }
  await writeFile(`${output}/motion-measurements.json`, JSON.stringify(results, null, 2));
  for (const [name, measurements] of Object.entries(results)) {
    if (name.startsWith('contact-') && measurements.maxStep > 0.35) throw new Error(`${name}: discontinuous foot motion`);
    if (name.startsWith('contact-') && measurements.minSole < -0.012) throw new Error(`${name}: boot penetrates floor`);
  }
  if (process.argv.includes('--video')) {
    const video = await page.evaluate(() => window.__recordGait());
    await writeFile(`${output}/locomotion-review.webm`, Buffer.from(video, 'base64'));
  }
  process.stdout.write(JSON.stringify(results, null, 2));
} finally {
  await browser.close();
}
