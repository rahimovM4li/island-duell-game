import {chromium} from '@playwright/test';
import {mkdir,writeFile} from 'node:fs/promises';
const folder='art/reviews/character-states';await mkdir(folder,{recursive:true});
const browser=await chromium.launch({channel:'msedge',headless:true});
try {const page=await browser.newPage();await page.goto('http://localhost:5173/animation-review.html');await page.waitForFunction(()=>window.__animationReview);
const result=await page.evaluate(async()=>{
 const T=await import('/node_modules/.vite/deps/three.js');const r=window.__animationReview;r.stop();
 const up=new T.Vector3(0,1,0), v=new T.Vector3(), metrics=[];
 for(const fps of [30,60,120]) for(const yaw of [0,1.2]) {
  r.reset();let previous=null,x=0,z=0,maxStep=0,minSole=Infinity,minProneBody=Infinity,minProneLegs=Infinity,minProneBoot=Infinity,maxProneDown=0;
  const timeline=[{seconds:.6},{seconds:.6,crouch:true},{seconds:.8,crouch:true,speed:3.2,dir:45},{seconds:.2,crouch:true,speed:3.2,dir:225},{seconds:.4,crouch:true},{seconds:.5},{seconds:.7,prone:true},{seconds:1.8,prone:true,speed:1.8},{seconds:.5},{seconds:.2,air:true,vy:5},{seconds:.2,air:true,vy:0},{seconds:.3,air:true,vy:-6},{seconds:.5}];
  let time=0;
  for(const state of timeline) for(let i=0;i<Math.round(state.seconds*fps);i++){
   const speed=state.speed??0, angle=(state.dir??0)*Math.PI/180;
   const vel=new T.Vector3(Math.sin(angle),0,-Math.cos(angle)).multiplyScalar(speed).applyAxisAngle(up,yaw);x+=vel.x/fps;z+=vel.z/fps;time+=1/fps;
   r.entities.updatePlayer('review',x,.1,z,yaw,0,true,'rifle',!!state.crouch,!!state.prone,false,false,{speed,vx:vel.x,vy:state.vy??0,vz:vel.z,grounded:!state.air});r.entities.update(1/fps,time);
   const rig=r.entities.players.get('review');rig.group.updateMatrixWorld(true);
   const joints=['DEF-head','DEF-footL','DEF-footR'].map(name=>rig.group.getObjectByName(name).getWorldPosition(new T.Vector3()));
   if(previous) for(let j=0;j<joints.length;j++)maxStep=Math.max(maxStep,joints[j].distanceTo(previous[j])*fps/60);previous=joints;
   if(state.prone && i>fps*.4 && i%3===0){
    const forward=new T.Vector3(0,0,1).applyQuaternion(rig.headPivot.getWorldQuaternion(new T.Quaternion()));maxProneDown=Math.max(maxProneDown,-forward.y);
    for(const name of ['player_body','player_boots','player_legs']){const mesh=rig.group.getObjectByName(name);mesh.skeleton.update();let low=Infinity;
      for(let j=0;j<mesh.geometry.attributes.position.count;j++){mesh.getVertexPosition(j,v).applyMatrix4(mesh.matrixWorld);low=Math.min(low,v.y);}
      if(name==='player_body')minProneBody=Math.min(minProneBody,low);if(name==='player_legs')minProneLegs=Math.min(minProneLegs,low);if(name==='player_boots')minProneBoot=Math.min(minProneBoot,low);
    }
   }
  }
  metrics.push({fps,yaw,maxStep,minProneBody,minProneLegs,minProneBoot,maxProneDown});
 }
 return metrics;
});await writeFile(`${folder}/transitions.json`,JSON.stringify(result,null,2));console.log(JSON.stringify(result));
if(result.some(m=>m.maxStep>.35||m.minProneBoot<-.02||m.minProneLegs<-.02||m.minProneBody<-.02||m.maxProneDown>.15))process.exitCode=1;
}finally{await browser.close();}
