import { chromium } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
const label = process.argv[2] ?? 'current';
const folder = 'art/reviews/strafe-feet';
await mkdir(folder, { recursive: true });
const browser = await chromium.launch({ channel: 'msedge', headless: true });
try {
  const page = await browser.newPage();
  await page.goto('http://localhost:5173/animation-review.html');
  await page.waitForFunction(() => window.__animationReview);
  const result = await page.evaluate(async () => {
    const T = await import('/node_modules/.vite/deps/three.js');
    const r = window.__animationReview; r.stop(); r.renderer.setSize(400, 500);
    const camera = new T.PerspectiveCamera(34, .8, .05, 100);
    const sheet = document.createElement('canvas'); sheet.width = 2000; sheet.height = 1500;
    const ctx = sheet.getContext('2d'), cases = [];
    for (const fps of [30,60,120]) for (const yaw of [0,1.4])
    for (const direction of [90, 270]) for (const speed of [2, 4, 6.3, 9]) {
      r.reset(); Object.assign(r.options, { direction, speed, weapon: 'rifle', aim: false, pitch: 0, yaw });
      const rig = r.entities.players.get('review'), gait = rig.gait;
      const reference = gait.feet.map(f => f.ik.tip.getWorldQuaternion(new T.Quaternion()).invert());
      const sample = (f, i) => {
        const q = f.ik.tip.getWorldQuaternion(new T.Quaternion()).multiply(reference[i]);
        const side = new T.Vector3(1,0,0).applyQuaternion(q);
        const forward = new T.Vector3(0,0,-1).applyQuaternion(q);
        const shin = f.ik.lower.getWorldPosition(new T.Vector3());
        const ankle = f.ik.tip.getWorldPosition(new T.Vector3());
        const shinDirection = shin.clone().sub(ankle).normalize();
        const localShin = shinDirection.clone().applyAxisAngle(new T.Vector3(0,1,0),-yaw);
        return { roll: Math.asin(T.MathUtils.clamp(side.y,-1,1))*180/Math.PI,
          pitch: Math.asin(T.MathUtils.clamp(forward.y,-1,1))*180/Math.PI,
          yaw: Math.atan2(-forward.x,-forward.z)*180/Math.PI,
          shinLean: Math.atan2(-localShin.x,localShin.y)*180/Math.PI,
          ankleRoll: Math.asin(T.MathUtils.clamp(shinDirection.dot(side),-1,1))*180/Math.PI,
          ankle: ankle.toArray(), shin: shin.toArray() };
      };
      let before=[];
      gait.feet.forEach((f,i)=> { const solve = f.ik.solve.bind(f.ik); f.ik.solve = (...args) => {
        before[i] = sample(f,i);
        return solve(...args);
      }; });
      const frames=[];
      for(let n=0;n<fps*4;n++) {
        r.step(1/fps);
        if(n>=fps) frames.push({phase:gait.phase,before:structuredClone(before),after:gait.feet.map(sample),contacts:gait.feet.map(f=>f.contact)});
      }
      cases.push({direction,speed,fps,yaw,
        rawLean:Math.max(...frames.flatMap(f=>f.before.map(x=>Math.abs(x.shinLean)))),
        finalLean:Math.max(...frames.flatMap(f=>f.after.map(x=>Math.abs(x.shinLean)))),
        ankleRoll:Math.max(...frames.flatMap(f=>f.after.map(x=>Math.abs(x.ankleRoll)))),
        footRoll:Math.max(...frames.flatMap(f=>f.after.map(x=>Math.abs(x.roll)))) });
      if(direction===90 && fps===60 && yaw===0 && [2,4,9].includes(speed)) {
        const row=[2,4,9].indexOf(speed);
        for(let column=0;column<5;column++) {
          for(let n=0;n<4;n++)r.step(1/60);
          camera.position.set(rig.group.position.x, .70, rig.group.position.z-2.5);
          camera.lookAt(rig.group.position.x,.65,rig.group.position.z);
          r.renderer.render(r.scene,camera);ctx.drawImage(r.renderer.domElement,column*400,row*500);
          ctx.fillStyle='#14221a';ctx.font='18px sans-serif';ctx.fillText(`${speed} m/s · ${gait.phase.toFixed(2)}`,column*400+10,row*500+28);
        }
      }
    }
    return { png:sheet.toDataURL().split(',')[1],cases };
  });
  await writeFile(`${folder}/${label}.png`,Buffer.from(result.png,'base64'));
  await writeFile(`${folder}/${label}.json`,JSON.stringify(result.cases));
  console.log({cases:result.cases.length, maxLean:Math.max(...result.cases.map(c=>c.finalLean)),
    maxAnkleRoll:Math.max(...result.cases.map(c=>c.ankleRoll)),maxFootRoll:Math.max(...result.cases.map(c=>c.footRoll))});
  if(process.argv.includes('--verify')) for(const c of result.cases) {
    if(!Number.isFinite(c.finalLean)||c.finalLean>30||c.ankleRoll>30||c.footRoll>15)
      throw new Error(`Side-step ankle regression: ${JSON.stringify(c)}`);
  }
} finally { await browser.close(); }
