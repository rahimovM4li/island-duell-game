import { chromium } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
const out = 'art/reviews/directional-2026-10-05';
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ channel: 'msedge', headless: true,
  args: ['--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'] });
try {
  const page = await browser.newPage({ viewport: { width: 640, height: 640 } });
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto('http://localhost:5173/animation-review.html');
  await page.waitForFunction(() => window.__animationReview);
  await page.evaluate(() => window.__animationReview.stop());
  const result = await page.evaluate(() => {
    const r = window.__animationReview;
    const sheets = {}, metrics = {};
    for (const direction of [0,45,90,135,180,225,270,315]) {
      r.reset(); Object.assign(r.options,{direction,speed:4,weapon:'rifle',aim:false,pitch:0,yaw:0});
      let maxGrip=0, minSole=Infinity, maxDrift=0, maxStep=0, contacts=0, previous;
      for(let f=0;f<240;f++) {
        r.step(1/60); const m=r.measure();
        if(f>60){
          maxGrip=Math.max(maxGrip,...m.palms); minSole=Math.min(minSole,m.sole);
          m.feet.forEach((foot,i)=>{
            const d=Math.hypot(...foot.map((v,k)=>v-previous.feet[i][k])); maxStep=Math.max(maxStep,d);
            if(m.motion.contacts[i]&&previous.motion.contacts[i]){
              maxDrift=Math.max(maxDrift,Math.hypot(foot[0]-previous.feet[i][0],foot[2]-previous.feet[i][2]));contacts++;
            }
          });
        }
        previous=m;
      }
      metrics[direction]={maxGrip,minSole,maxDrift,maxStep,contacts,pose:previous};
      const sheet=document.createElement('canvas');sheet.width=1600;sheet.height=800;
      const ctx=sheet.getContext('2d');
      for(let row=0;row<2;row++)for(let col=0;col<4;col++){
        r.options.view=row?'right':'front';
        for(let f=0;f<6;f++)r.step(1/60);
        r.draw();ctx.drawImage(r.renderer.domElement,col*400,row*400,400,400);
        ctx.fillStyle='#14221a';ctx.font='18px sans-serif';ctx.fillText(`${direction}° · ${r.options.view} · Phase ${r.measure().motion.phase.toFixed(2)}`,col*400+14,row*400+26);
      }
      sheets[direction]=sheet.toDataURL().split(',')[1];
    }
    return {sheets,metrics};
  });
  for(const [name,png] of Object.entries(result.sheets)) await writeFile(`${out}/direction-${name}.png`,Buffer.from(png,'base64'));
  await writeFile(`${out}/measurements.json`,JSON.stringify({errors,...result.metrics},null,2));
  console.log(JSON.stringify(Object.fromEntries(Object.entries(result.metrics).map(([k,{pose,...v}])=>[k,v])),null,2));
  if(errors.length)throw new Error(errors.join('\n'));
  if (process.argv.includes('--verify')) {
    const audit = await page.evaluate(() => {
      const r=window.__animationReview, cases=[];
      const distance=(a,b)=>Math.hypot(...a.map((v,k)=>v-b[k]));
      for(const fps of [30,60,120])for(const speed of [2,4,6.3,9])for(const direction of [0,45,90,135,180,225,270,315]) {
        r.reset();Object.assign(r.options,{direction,speed,weapon:'rifle',pitch:0,yaw:0,aim:false});
        const record={fps,speed,direction,sole:Infinity,step:0,drift:0,grip:0,elbow:Infinity,wrist:0,stanceWidth:Infinity};let previous;
        for(let f=0;f<fps*2;f++) {
          r.step(1/fps);const m=r.measure();
          if(f>fps/2) {
            record.sole=Math.min(record.sole,m.sole);record.grip=Math.max(record.grip,...m.palms);
            const centre=(m.shoulders[0][0]+m.shoulders[1][0])/2;
            const chestZ=(m.shoulders[0][2]+m.shoulders[1][2])/2;
            record.elbow=Math.min(record.elbow,...m.elbows.map(e=>((e[0]-centre)/.19)**2+((e[2]-chestZ)/.14)**2));
            record.wrist=Math.max(record.wrist,...m.wrists);
            if(direction===45||direction===315) {
              const angle=direction*Math.PI/180;
              record.stanceWidth=Math.min(record.stanceWidth,(m.feet[1][0]-m.feet[0][0])*Math.cos(angle)+(m.feet[1][2]-m.feet[0][2])*Math.sin(angle));
            }
            m.feet.forEach((p,i)=>{
              record.step=Math.max(record.step,distance(p,previous.feet[i])*fps/60);
              if(m.motion.contacts[i]&&previous.motion.contacts[i])record.drift=Math.max(record.drift,Math.hypot(p[0]-previous.feet[i][0],p[2]-previous.feet[i][2]));
            });
          }previous=m;
        }cases.push(record);
      }
      const transitions=[];
      for(const weapon of ['knife','pistol','rifle','shotgun','sniper']) {
        r.reset(); Object.assign(r.options,{weapon,aim:false,yaw:0,pitch:0});
        const record={weapon,step:0,sole:Infinity,grip:0};let previous;
        const states=[[0,0],[0,2],[0,6.3],[0,9],[90,4],[45,4],[135,4],[180,4],[270,4],[0,0],[270,4],[90,4],[0,0]];
        for(const [direction,speed] of states) {
          Object.assign(r.options,{direction,speed});
          for(let f=0;f<40;f++){
            r.step(1/60);const m=r.measure();
            record.sole=Math.min(record.sole,m.sole);
            if(previous)m.feet.forEach((p,i)=>{const d=distance(p,previous.feet[i]);if(d>record.step){record.step=d;record.worst={direction,speed,f,phase:m.motion.phase,previousPhase:previous.motion.phase,foot:i,from:previous.feet[i],to:p};}});
            if(f>25)record.grip=Math.max(record.grip,...m.palms);
            previous=m;
          }
        }transitions.push(record);
      }
      const aim=[];
      for(const weapon of ['pistol','rifle','shotgun','sniper'])for(const pitch of [-1.2,-0.6,0,0.6,1.2]){
        r.reset();Object.assign(r.options,{weapon,pitch,direction:90,speed:4,aim:true,yaw:1.4});
        let grip=0,elbow=Infinity;
        for(let f=0;f<100;f++){
          r.step(1/60);if(f<60)continue;const m=r.measure();grip=Math.max(grip,...m.palms);
          const centre=(m.shoulders[0][0]+m.shoulders[1][0])/2;
          elbow=Math.min(elbow,centre-m.elbows[0][0],m.elbows[1][0]-centre);
        }aim.push({weapon,pitch,grip,elbow});
      }
      return {cases,transitions,aim};
    });
    await writeFile(`${out}/regressions.json`,JSON.stringify(audit,null,2));
    console.log('Regression maxima', {step:Math.max(...audit.cases.map(c=>c.step)),drift:Math.max(...audit.cases.map(c=>c.drift)),sole:Math.min(...audit.cases.map(c=>c.sole)),elbow:Math.min(...audit.cases.map(c=>c.elbow))});
    console.log('Transitions',audit.transitions); console.log('Aim',audit.aim);
    for (const c of audit.cases) {
      if (c.drift > 0.002 || c.sole < -0.016 || c.grip > 0.004 || c.step > 0.41 || c.elbow < 1 || c.wrist > 45 || c.stanceWidth < 0)
        throw new Error(`Directional regression: ${JSON.stringify(c)}`);
    }
    for (const t of audit.transitions) if (t.step > 0.32 || t.sole < -0.016 || t.grip > 0.004)
      throw new Error(`Transition regression: ${JSON.stringify(t)}`);
    for (const a of audit.aim) if (a.grip > 0.004) throw new Error(`Aim grip regression: ${JSON.stringify(a)}`);
  }
  if(process.argv.includes('--video')){
    const video=await page.evaluate(async()=>{
      const r=window.__animationReview;r.reset();
      Object.assign(r.options,{speed:4,direction:90,weapon:'rifle',view:'three',aim:false,pitch:0,yaw:0});
      const canvas=document.createElement('canvas');canvas.width=960;canvas.height=720;const ctx=canvas.getContext('2d');
      const stream=canvas.captureStream(30), recorder=new MediaRecorder(stream,{mimeType:'video/webm;codecs=vp9',videoBitsPerSecond:3500000});
      const chunks=[];recorder.ondataavailable=e=>chunks.push(e.data);
      const complete=new Promise(resolve=>recorder.onstop=async()=>{
        const bytes=new Uint8Array(await new Blob(chunks).arrayBuffer());let text='';
        for(let i=0;i<bytes.length;i+=16384)text+=String.fromCharCode(...bytes.subarray(i,i+16384));resolve(btoa(text));
      });
      const shots=[['rifle',90,4,false,'Strafe rechts'],['rifle',270,4,false,'Strafe links'],['rifle',45,4,false,'Diagonal vorwärts'],
        ['rifle',135,4,true,'Diagonal rückwärts · Zielen'],['pistol',180,3,false,'Rückwärts · Pistole'],
        ['shotgun',315,4,false,'Diagonal · Schrotflinte'],['sniper',90,4,true,'Strafe · Scharfschützengewehr'],['rifle',0,0,false,'Abbremsen → Idle']];
      recorder.start();let start=performance.now(),last=start;
      await new Promise(resolve=>{const frame=now=>{
        const elapsed=(now-start)/1000, dt=Math.min(.06,(now-last)/1000);last=now;
        const shot=shots[Math.min(shots.length-1,Math.floor(elapsed/3))];
        Object.assign(r.options,{weapon:shot[0],direction:shot[1],speed:shot[2],aim:shot[3],view:['front','back','right'][Math.floor(elapsed%3)]});
        r.step(dt);r.draw();ctx.fillStyle='#18242b';ctx.fillRect(0,0,960,720);ctx.drawImage(r.renderer.domElement,160,60,640,640);
        ctx.fillStyle='#edf5f4';ctx.font='24px system-ui';ctx.fillText(shot[4],28,38);ctx.font='17px system-ui';ctx.fillText(`Gegneransicht · ${r.options.view}`,28,700);
        if(elapsed<shots.length*3)setTimeout(()=>frame(performance.now()), 33);else resolve();
      };frame(performance.now());});
      recorder.stop();const result=await complete;stream.getTracks().forEach(t=>t.stop());return result;
    });
    await writeFile(`${out}/directional-motion.webm`,Buffer.from(video,'base64'));
  }
} finally {await browser.close();}
