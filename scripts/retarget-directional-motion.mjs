import { chromium } from '@playwright/test';
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
const sourcePath = fileURLToPath(new URL('../art/source/locomotion/directional/', import.meta.url)).replaceAll('\\', '/');
const browser = await chromium.launch({ channel: 'msedge', headless: true });
try {
  const page = await browser.newPage();
  await page.goto('http://localhost:5173/');
  const result = await page.evaluate(async (sourcePath) => {
    const THREE = await import('/node_modules/.vite/deps/three.js');
    const { GLTFLoader } = await import('/node_modules/.vite/deps/three_addons_loaders_GLTFLoader__js.js');
    const { gameAssets } = await import('/src/game-assets.ts');
    const data = (await import('/src/soldier-motion-data.json')).default;
    await gameAssets.preload(new THREE.WebGLRenderer());
    const target = gameAssets.cloneCharacter(0xffffff).group;
    // Recover the actual bind pose, independent of the game's idle arm offsets.
    target.getObjectByName('DEF-armL').rotation.x += 0.9;
    target.getObjectByName('DEF-armR').rotation.x += 0.9;
    target.updateMatrixWorld(true);
    const pos = b => b.getWorldPosition(new THREE.Vector3());
    const pairs = [['pelvis','DEF-pelvis'],['spine_01','DEF-spine'],['spine_03','DEF-Chest'],
      ['neck_01','DEF-neck'],['head','DEF-head'],
      ...['l','r'].flatMap((s,i) => {
        const t = i ? 'R':'L';
        return [[`clavicle_${s}`,`DEF-shoulder${t}`],[`upperarm_${s}`,`DEF-arm${t}`,`lowerarm_${s}`,`DEF-lowerarm${t}`],
          [`lowerarm_${s}`,`DEF-lowerarm${t}`,`hand_${s}`,`DEF-hand${t}`],[`hand_${s}`,`DEF-hand${t}`],
          [`thigh_${s}`,`DEF-leg${t}`],[`calf_${s}`,`DEF-shin-${t}`],[`foot_${s}`,`DEF-foot${t}`],[`ball_${s}`,`DEF-toes${t}`]];
      })];
    const clips = {}, diagnostics = {};
    const rest = pairs.map(([,n]) => { const b=target.getObjectByName(n); return {b,p:b.position.clone(),q:b.quaternion.clone()}; });
    // Source labels use the source view convention. After facing conversion,
    // stance-foot velocity proves that Strafe_right travels toward actor -X.
    for (const [name,file,axis] of [['left','strafe-right',[-1,0,0]],['right','strafe-left',[1,0,0]],['back','walk-backwards',[0,0,1]]]) {
      for (const {b,p,q} of rest) { b.position.copy(p); b.quaternion.copy(q); }
      target.updateMatrixWorld(true);
      const src = await new GLTFLoader().loadAsync(`/@fs/${sourcePath}${file}.glb`);
      src.scene.updateMatrixWorld(true);
      const bone = n => src.scene.getObjectByName(n);
      const sf=pos(bone('ball_l')).sub(pos(bone('foot_l'))).setY(0).normalize();
      const tf=pos(target.getObjectByName('DEF-toesL')).sub(pos(target.getObjectByName('DEF-footL'))).setY(0).normalize();
      src.scene.rotation.y += Math.atan2(tf.x,tf.z)-Math.atan2(sf.x,sf.z);
      src.scene.updateMatrixWorld(true);
      const mappings = pairs.map(([s,t,child,tc]) => {
        const from=bone(s), to=target.getObjectByName(t);
        const sr=from.getWorldQuaternion(new THREE.Quaternion()), tr=to.getWorldQuaternion(new THREE.Quaternion());
        if (child) tr.premultiply(new THREE.Quaternion().setFromUnitVectors(pos(target.getObjectByName(tc)).sub(pos(to)).normalize(),pos(bone(child)).sub(pos(from)).normalize()));
        if (s.startsWith('hand_')) {
          const side=s.endsWith('l')?'L':'R', ss=s.slice(-1);
          tr.premultiply(new THREE.Quaternion().setFromUnitVectors(pos(to).sub(pos(target.getObjectByName(`DEF-lowerarm${side}`))).normalize(),pos(from).sub(pos(bone(`lowerarm_${ss}`))).normalize()));
        }
        return {from,to,correction:sr.invert().multiply(tr)};
      });
      const hipRest=pos(bone('pelvis')), targetHip=pos(target.getObjectByName('DEF-pelvis'));
      const ratio=targetHip.y/hipRest.y;
      const original=src.animations.find(c=>/Strafe|Backwards/i.test(c.name));
      if(!original) throw new Error(`Missing source clip ${file}: ${src.animations.map(c=>c.name)}`);
      const mixer=new THREE.AnimationMixer(src.scene); mixer.clipAction(original).play();
      const frames=48;
      const rotations=data.walk.rotations.map(t=>({name:t.name,values:[]})), pelvis=[], soles=[], ankles=[];
      const sample=time=>{
        mixer.setTime(time); src.scene.updateMatrixWorld(true);
        for(const {b,p,q} of rest){b.position.copy(p);b.quaternion.copy(q);}
        const hip=target.getObjectByName('DEF-pelvis');
        const d=pos(bone('pelvis')).sub(hipRest).multiplyScalar(ratio);
        // The source clips are in place; keep weight transfer, not root travel.
        hip.position.copy(hip.parent.worldToLocal(targetHip.clone().add(d)));
        for(const {from,to,correction} of mappings){
          to.parent.updateWorldMatrix(true,false);
          to.quaternion.copy(to.parent.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(from.getWorldQuaternion(new THREE.Quaternion()).multiply(correction)));
        }
        target.updateMatrixWorld(true);
      };
      // All clips share a left-foot passing phase, including left/right strafes.
      let phaseOffset=0, highest=-Infinity;
      for(let i=0;i<frames;i++){
        sample(i/frames*original.duration);
        const diff=pos(target.getObjectByName('DEF-footL')).y-pos(target.getObjectByName('DEF-footR')).y;
        if(diff>highest){highest=diff;phaseOffset=i/frames;}
      }
      for(let f=0;f<=frames;f++){
        sample(((f/frames+phaseOffset)%1)*original.duration);
        for(const track of rotations)track.values.push(...target.getObjectByName(track.name).quaternion.toArray());
        pelvis.push(...target.getObjectByName('DEF-pelvis').position.toArray());
        soles.push(new THREE.Box3().setFromObject(target.getObjectByName('player_boots'),true).min.y);
        ankles.push(['L','R'].map(s=>pos(target.getObjectByName(`DEF-foot${s}`)).toArray()));
      }
      // Measure stance travel in source metres per cycle; median rejects swing.
      const direction=new THREE.Vector3(...axis), distances=[];
      for(let i=0;i<frames;i++)for(let foot=0;foot<2;foot++){
        const a=new THREE.Vector3(...ankles[i][foot]), b=new THREE.Vector3(...ankles[i+1][foot]);
        const travel=a.clone().sub(b).dot(direction)*frames;
        if(a.y<0.19 && b.y<0.19 && travel>0.1)distances.push(travel);
      }
      distances.sort((a,b)=>a-b);
      const stride=distances[Math.floor(distances.length/2)] ?? 1.2;
      clips[name]={duration:original.duration,frames,rotations,pelvis,soles,ankles,stride};
      diagnostics[name]={source:original.name,duration:original.duration,phaseOffset,stride,range:[Math.min(...soles),Math.max(...soles)],ratio};
    }
    return {clips,diagnostics};
  }, sourcePath);
  await writeFile('client/src/soldier-directional-data.json', JSON.stringify(result.clips,(_,v)=> typeof v==='number'?Math.round(v*1e6)/1e6:v));
  await writeFile('art/source/locomotion/directional/retarget-report.json',JSON.stringify(result.diagnostics,null,2));
  console.log(result.diagnostics);
} finally { await browser.close(); }
