import { chromium } from '@playwright/test';
const browser = await chromium.launch({ channel: 'msedge', headless: true });
try {
  const page = await browser.newPage();
  await page.goto('http://localhost:5173/');
  console.log(JSON.stringify(await page.evaluate(async () => {
    const THREE = await import('/node_modules/.vite/deps/three.js');
    const { gameAssets } = await import('/src/game-assets.ts');
    const { Entities } = await import('/src/entities.ts');
    await gameAssets.preload(new THREE.WebGLRenderer());
    const entities = new Entities(new THREE.Scene(), new THREE.PerspectiveCamera(), 1);
    entities.ensurePlayer('audit', 0);
    const rig = entities.players.get('audit');
    const root = rig.group;
    const point = bone => root.worldToLocal(bone.getWorldPosition(new THREE.Vector3())).toArray();
    const meshes = [];
    root.updateMatrixWorld(true);
    root.traverse(mesh => {
      if (!mesh.isSkinnedMesh) return;
      const weights = {};
      const { skinIndex, skinWeight } = mesh.geometry.attributes;
      for (let i = 0; i < skinIndex.count; i++) for (let j = 0; j < 4; j++) {
        const w = skinWeight.getComponent(i, j);
        if (w < 0.01) continue;
        const bone = mesh.skeleton.bones[skinIndex.getComponent(i, j)];
        weights[bone.name] = (weights[bone.name] ?? 0) + w;
      }
      meshes.push({ name: mesh.name, weights });
    });
    const bones = [];
    root.traverse(b => { if (b.isBone) bones.push({ name: b.name, parent: b.parent.name, position: point(b) }); });
    const poses = {};
    for (const [name, vx, vz, aim] of [['idle',0,0,false],['strafe',4,0,false],['aim',0,0,true]]) {
      for (let i=0;i<90;i++) {
        entities.updatePlayer('audit',vx*i/60,.1,vz*i/60,0,0,true,'rifle',false,false,aim,false,{speed:Math.hypot(vx,vz),vx,vz,grounded:true});
        entities.update(1/60,i/60);
      }
      poses[name] = ['L','R'].map(s => ['arm','lowerarm','hand'].map(n => ({ name:n+s, position:point(root.getObjectByName(`DEF-${n}${s}`)) })));
    }
    return { bones, meshes, poses };
  }), null, 2));
} finally { await browser.close(); }
