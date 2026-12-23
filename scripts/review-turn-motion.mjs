import { chromium } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';

const folder = 'art/reviews/turn-motion';
const variant = process.argv[2] ?? 'current';
await mkdir(folder, { recursive: true });
const browser = await chromium.launch({ channel: 'msedge', headless: true });
try {
  const page = await browser.newPage();
  await page.goto('http://localhost:5173/animation-review.html');
  await page.waitForFunction(() => window.__animationReview);
  const result = await page.evaluate(async () => {
    const T = await import('/node_modules/.vite/deps/three.js');
    const r = window.__animationReview;
    r.stop(); r.renderer.setSize(400, 500);
    const camera = new T.PerspectiveCamera(34, .8, .05, 100);
    const sheet = document.createElement('canvas'); sheet.width = 2400; sheet.height = 2000;
    const ctx = sheet.getContext('2d'), cases = [];
    const p = bone => bone.getWorldPosition(new T.Vector3());
    let row = 0;
    for (const scenario of ['idle', 'turn90', 'turn180', 'startStop', 'turn-90', 'turn-180', 'turnSeam']) {
      r.reset(); Object.assign(r.options, { direction: 0, speed: 0, weapon: 'rifle', aim: false, pitch: 0,
        yaw: scenario === 'turnSeam' ? Math.PI - .1 : 0 });
      const rig = r.entities.players.get('review');
      for (let n = 0; n < 120; n++) r.step(1 / 60);
      const frames = [];
      let previousFeet = null;
      const captures = scenario === 'startStop' ? [0, 15, 40, 62, 72, 100] : [0, 6, 12, 18, 24, 36];
      for (let n = 0; n <= 120; n++) {
        if (scenario === 'turn90') r.options.yaw = Math.PI / 2;
        if (scenario === 'turn180') r.options.yaw = Math.PI;
        if (scenario === 'turn-90') r.options.yaw = -Math.PI / 2;
        if (scenario === 'turn-180') r.options.yaw = -Math.PI;
        if (scenario === 'turnSeam') r.options.yaw = -Math.PI + .6;
        if (scenario === 'startStop') r.options.speed = n < 60 ? 4 : 0;
        r.step(1 / 60);
        const gait = rig.gait;
        const measured = r.measure();
        const feet = measured.feet;
        const step = previousFeet ? Math.max(...feet.map((f, i) => new T.Vector3(...f).distanceTo(new T.Vector3(...previousFeet[i])))) : 0;
        previousFeet = feet;
        const ankleRoll = gait.feet.map(f => {
          const shin = p(f.ik.lower).sub(p(f.ik.tip)).normalize();
          const side = new T.Vector3(1, 0, 0).applyQuaternion(f.ik.tip.getWorldQuaternion(new T.Quaternion()).multiply(f.restRotation.clone().invert()));
          return Math.asin(T.MathUtils.clamp(shin.dot(side), -1, 1)) * 180 / Math.PI;
        });
        const pelvis = p(rig.group.getObjectByName('DEF-pelvis'));
        const polygons = gait.feet.map(foot => {
          const points = foot.sole.map(index => gait.boots.getVertexPosition(index, new T.Vector3()).applyMatrix4(gait.boots.matrixWorld));
          const center = points.reduce((sum, point) => sum.add(point), new T.Vector3()).multiplyScalar(.25);
          return points.sort((a, b) => Math.atan2(a.z - center.z, a.x - center.x) - Math.atan2(b.z - center.z, b.x - center.x));
        });
        let soleGap = -Infinity;
        for (const polygon of polygons) for (let i = 0; i < polygon.length; i++) {
          const edge = polygon[(i + 1) % polygon.length].clone().sub(polygon[i]);
          const axis = new T.Vector3(-edge.z, 0, edge.x).normalize();
          const projected = polygons.map(points => points.map(point => point.dot(axis)));
          const gap = Math.max(Math.min(...projected[0]) - Math.max(...projected[1]), Math.min(...projected[1]) - Math.max(...projected[0]));
          soleGap = Math.max(soleGap, gap);
        }
        frames.push({ n, feet, sole: measured.sole, step, ankleRoll, contacts: measured.motion.contacts,
          soleGap,
          footSeparation: new T.Vector3(...feet[0]).setY(0).distanceTo(new T.Vector3(...feet[1]).setY(0)),
          rootYaw: rig.group.rotation.y, stanceYaw: measured.motion.stanceYaw, turning: measured.motion.turning, pelvis: pelvis.toArray(), lean: measured.motion.lean });
        const column = captures.indexOf(n);
        if (column >= 0 && row < 4) {
          // The stationary world camera makes the turn and planted foot visible.
          camera.position.set(rig.group.position.x - 2.4, 1.45, rig.group.position.z - 3.3);
          camera.lookAt(rig.group.position.x, 1.02, rig.group.position.z);
          r.renderer.render(r.scene, camera); ctx.drawImage(r.renderer.domElement, column * 400, row * 500);
          ctx.fillStyle = '#14221a'; ctx.font = '18px sans-serif';
          ctx.fillText(`${scenario} · ${(n / 60).toFixed(2)}s`, column * 400 + 10, row * 500 + 26);
        }
      }
      cases.push({ scenario, maxStep: Math.max(...frames.map(f => f.step)), minSole: Math.min(...frames.map(f => f.sole)),
        minFootSeparation: Math.min(...frames.map(f => f.footSeparation)),
        minSoleGap: Math.min(...frames.map(f => f.soleGap)),
        maxAnkleRoll: Math.max(...frames.flatMap(f => f.ankleRoll.map(Math.abs))), frames });
      row++;
    }
    return { png: sheet.toDataURL().split(',')[1], cases };
  });
  await writeFile(`${folder}/${variant}.png`, Buffer.from(result.png, 'base64'));
  await writeFile(`${folder}/${variant}.json`, JSON.stringify(result.cases, null, 2));
  console.log(result.cases.map(({ frames, ...summary }) => summary));
  if (process.argv.includes('--verify')) for (const c of result.cases) {
    if (c.scenario.startsWith('turn') && (c.minSoleGap < .015 || c.maxAnkleRoll > 12 || c.maxStep > .055))
      throw new Error(`Turn contact regression: ${JSON.stringify({ ...c, frames: undefined })}`);
    if (c.minSole < -.016) throw new Error(`Turn ground regression: ${c.scenario}`);
  }
} finally { await browser.close(); }
