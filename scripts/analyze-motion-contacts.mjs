import { chromium } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';

const browser = await chromium.launch({ channel: 'msedge', headless: true });
try {
  const page = await browser.newPage();
  await page.goto('http://localhost:5173/');
  const result = await page.evaluate(async () => {
    const THREE = await import('/node_modules/.vite/deps/three.js');
    const { gameAssets } = await import('/src/game-assets.ts');
    const clips = { ...(await import('/src/soldier-motion-data.json')).default,
      ...(await import('/src/soldier-directional-data.json')).default };
    const renderer = new THREE.WebGLRenderer();
    await gameAssets.preload(renderer);
    const root = gameAssets.cloneCharacter(0xffffff).group;
    root.updateMatrixWorld(true);
    const boots = root.getObjectByName('player_boots');
    const p = new THREE.Vector3();
    // Fix vertex membership in the neutral model; never reclassify a crossed foot.
    const vertices = [[], []], soleVertices = [[], []];
    for (let i = 0; i < boots.geometry.attributes.position.count; i++) {
      boots.getVertexPosition(i, p).applyMatrix4(boots.matrixWorld);
      const side = p.x < 0 ? 0 : 1;
      vertices[side].push(i);
      if (p.y < 0.035) soleVertices[side].push(i);
    }
    const bones = ['L','R'].map(s => root.getObjectByName(`DEF-foot${s}`));
    const count = 240, q = new THREE.Quaternion();
    const range = a => [Math.min(...a), Math.max(...a)];
    const median = a => { a.sort((a,b)=>a-b); return a[Math.floor(a.length / 2)]; };
    const intervals = flags => {
      const output = []; let start = null;
      for (let i=0; i<=count; i++) {
        if (i<count && flags[i] && start===null) start=i;
        if ((i===count || !flags[i]) && start!==null) { output.push([start/count,i/count]);start=null; }
      }
      return output;
    };
    const output = {};
    for (const [name, clip] of Object.entries(clips)) {
      const tracks = clip.rotations.map(t => ({ ...t, bone: root.getObjectByName(t.name) }));
      const axis = name==='left' ? [-1,0,0] : name==='right' ? [1,0,0] : name==='back' ? [0,0,1] : [0,0,-1];
      const samples = [];
      for(let i=0;i<count;i++) {
        const f=i/count*clip.frames, a=Math.floor(f), b=Math.min(a+1,clip.frames), t=f-a;
        for(const track of tracks) {
          track.bone.quaternion.fromArray(track.values,a*4).slerp(q.fromArray(track.values,b*4),t);
        }
        const pelvis=root.getObjectByName('DEF-pelvis');
        for(let k=0;k<3;k++) pelvis.position.setComponent(k,THREE.MathUtils.lerp(clip.pelvis[a*3+k],clip.pelvis[b*3+k],t));
        root.updateMatrixWorld(true);
        const feet = [0,1].map(side => {
          let minimum=Infinity;
          for(const v of vertices[side]) { boots.getVertexPosition(v,p).applyMatrix4(boots.matrixWorld);minimum=Math.min(minimum,p.y); }
          const center=new THREE.Vector3();
          for(const v of soleVertices[side]) { boots.getVertexPosition(v,p).applyMatrix4(boots.matrixWorld);center.add(p); }
          center.multiplyScalar(1/soleVertices[side].length);
          return { sole:minimum, ankle:bones[side].getWorldPosition(new THREE.Vector3()).toArray(),soleCenter:center.toArray() };
        });
        samples.push({ phase:i/count,feet });
      }
      const minimums=[0,1].map(side=>Math.min(...samples.map(s=>s.feet[side].sole)));
      const sourceSpeedCandidates=[];
      for(let i=0;i<count;i++) for(let side=0;side<2;side++) {
        const previous=samples[(i-1+count)%count].feet[side], next=samples[(i+1)%count].feet[side];
        const current=samples[i].feet[side];
        const velocity=next.ankle.map((value,k)=>(value-previous.ankle[k])*count/(clip.duration*2));
        current.ankleVelocity=velocity;
        const stanceSpeed=-velocity.reduce((sum,v,k)=>sum+v*axis[k],0);
        current.stanceSpeed=stanceSpeed;
        if(current.sole<minimums[side]+0.025 && stanceSpeed>0.15 && Math.abs(velocity[1])<0.35) sourceSpeedCandidates.push(stanceSpeed);
      }
      const inferredSpeed=name==='idle'?0:median(sourceSpeedCandidates);
      const nominalStride=clip.stride ?? (name==='walk'?1.87:name==='run'?3.01:0);
      const legs=[0,1].map(side=>{
        const feet=samples.map(s=>s.feet[side]);
        const minimumAnkle=Math.min(...feet.map(f=>f.ankle[1]));
        for(const f of feet) {
          f.compensatedVelocity=f.ankleVelocity.map((v,k)=>v+axis[k]*inferredSpeed);
          f.compensatedHorizontalSpeed=Math.hypot(f.compensatedVelocity[0],f.compensatedVelocity[2]);
          f.low=f.sole<minimums[side]+0.025;
          f.contactCandidate=f.low && f.compensatedHorizontalSpeed<Math.max(0.25,inferredSpeed*0.35) && Math.abs(f.ankleVelocity[1])<0.35;
          // Separate the support window from strict world-lock suitability:
          // toe roll can keep the lowest mesh point down while the ankle rises.
          f.supportPlateau=f.ankle[1]<minimumAnkle+0.025 && Math.abs(f.ankleVelocity[1])<0.6 && f.stanceSpeed>0.1;
        }
        return { side:side?'R':'L',vertexCount:vertices[side].length,soleVertexCount:soleVertices[side].length,
          soleRange:range(feet.map(f=>f.sole)),ankleHeightRange:range(feet.map(f=>f.ankle[1])),
          lowSoleIntervals:intervals(feet.map(f=>f.low)),contactIntervals:intervals(feet.map(f=>f.contactCandidate)),
          supportPlateauIntervals:intervals(feet.map(f=>f.supportPlateau)),
          plateauSpeedRange:range(feet.filter(f=>f.supportPlateau).map(f=>f.stanceSpeed)),
          maximumLiftPhase:feet.findIndex(f=>f.sole===Math.max(...feet.map(f=>f.sole)))/count,
          stanceSpeedRange:range(feet.filter(f=>f.low).map(f=>f.stanceSpeed)),
          medianStanceSpeed:median(feet.filter(f=>f.contactCandidate).map(f=>f.stanceSpeed)) };
      });
      output[name]={duration:clip.duration,frames:clip.frames,axis,inferredSpeed,nominalStride,
        inferredStride:inferredSpeed*clip.duration,nominalNaturalSpeed:nominalStride/clip.duration,legs,samples};
    }
    renderer.dispose();
    return {method:{samplesPerCycle:count,pose:'Raw local quaternion/pelvis tracks on real GLB, no IK or upper-body layer',
      vertexMembership:'Per-boot immutable rest-position side; all boot vertices for independent min height',
      contactHeuristic:'Sole within 0.025m of per-leg cycle minimum, compensated ankle horizontal speed < max(0.25m/s,35% inferred speed), |vertical speed| <0.35m/s',
      caution:'Heuristic candidate intervals, not animator-authored definitive markers. In-place velocity compensated by inferred root speed; loop derivative may reveal seams.'},clips:output};
  });
  await mkdir('art/reviews/animation-overhaul-2026-10-06',{recursive:true});
  await writeFile('art/reviews/animation-overhaul-2026-10-06/clip-analysis.json',JSON.stringify(result,null,2));
  console.log(JSON.stringify(Object.fromEntries(Object.entries(result.clips).map(([k,{samples,...v}])=>[k,v])),null,2));
} finally { await browser.close(); }
