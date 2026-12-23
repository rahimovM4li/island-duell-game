import { chromium } from '@playwright/test';
import { writeFile } from 'node:fs/promises';

// Bake animation only, on the existing soldier skeleton. The source mesh is
// not shipped. Source and usage terms are recorded in art/source/locomotion.
const browser = await chromium.launch({ channel: 'msedge', headless: true });
try {
  const page = await browser.newPage();
  await page.goto('http://localhost:5173/');
  const result = await page.evaluate(async () => {
    const THREE = await import('/node_modules/.vite/deps/three.js');
    const { GLTFLoader } = await import('/node_modules/.vite/deps/three_addons_loaders_GLTFLoader__js.js');
    const { gameAssets } = await import('/src/game-assets.ts');
    const renderer = new THREE.WebGLRenderer();
    await gameAssets.preload(renderer);
    const target = gameAssets.cloneCharacter(0xffffff).group;
    const source = await new GLTFLoader().loadAsync('/@fs/C:/Users/braund/IdeaProjects/island-duell-game/art/source/locomotion/Soldier.glb');
    const mixer = new THREE.AnimationMixer(source.scene);
    const src = name => source.scene.getObjectByName(`mixamorig${name}`);
    const dst = name => target.getObjectByName(name);
    const pos = bone => bone.getWorldPosition(new THREE.Vector3());
    mixer.clipAction(source.animations.find(clip => clip.name === 'TPose')).play();
    mixer.setTime(0);
    source.scene.updateMatrixWorld(true); target.updateMatrixWorld(true);
    const sourceForward = pos(src('LeftToeBase')).sub(pos(src('LeftFoot'))).setY(0).normalize();
    const targetForward = pos(dst('DEF-toesL')).sub(pos(dst('DEF-footL'))).setY(0).normalize();
    source.scene.rotation.y += Math.atan2(targetForward.x, targetForward.z) - Math.atan2(sourceForward.x, sourceForward.z);
    source.scene.updateMatrixWorld(true);
    const pairs = [
      ['Hips', 'DEF-pelvis'], ['Spine', 'DEF-spine'], ['Spine2', 'DEF-Chest'],
      ['Neck', 'DEF-neck'], ['Head', 'DEF-head'],
      ...['Left', 'Right'].flatMap((side, i) => {
        const suffix = i === 0 ? 'L' : 'R';
        return [['Shoulder', `DEF-shoulder${suffix}`], ['Arm', `DEF-arm${suffix}`, 'ForeArm', `DEF-lowerarm${suffix}`],
          ['ForeArm', `DEF-lowerarm${suffix}`, 'Hand', `DEF-hand${suffix}`], ['Hand', `DEF-hand${suffix}`],
          ['UpLeg', `DEF-leg${suffix}`], ['Leg', `DEF-shin-${suffix}`], ['Foot', `DEF-foot${suffix}`], ['ToeBase', `DEF-toes${suffix}`]]
          .map(([name, bone, child, targetChild]) => [side + name, bone, child && side + child, targetChild]);
      }),
    ];
    const mappings = pairs.map(([name, bone, child, targetChild]) => {
      const from = src(name), to = dst(bone);
      if (!from || !to) throw new Error(`Missing retarget bone: ${name} / ${bone}`);
      const sourceRest = from.getWorldQuaternion(new THREE.Quaternion());
      const targetRest = to.getWorldQuaternion(new THREE.Quaternion());
      if (child) {
        // Match the source T-pose direction before transferring motion to the
        // soldier's A-pose. World rotation deltas alone leave the arms splayed.
        const a = pos(dst(targetChild)).sub(pos(to)).normalize();
        const b = pos(src(child)).sub(pos(from)).normalize();
        targetRest.premultiply(new THREE.Quaternion().setFromUnitVectors(a, b));
      } else if (name.endsWith('Hand')) {
        // Carry the A-to-T forearm alignment through the wrist. Otherwise
        // the hand counter-rotates to its original A-pose in world space.
        const side = name.startsWith('Left') ? 'Left' : 'Right';
        const suffix = side === 'Left' ? 'L' : 'R';
        const a = pos(dst(`DEF-hand${suffix}`)).sub(pos(dst(`DEF-lowerarm${suffix}`))).normalize();
        const b = pos(src(`${side}Hand`)).sub(pos(src(`${side}ForeArm`))).normalize();
        targetRest.premultiply(new THREE.Quaternion().setFromUnitVectors(a, b));
      }
      return { from, to, correction: sourceRest.invert().multiply(targetRest),
        restPosition: to.position.clone(), restQuaternion: to.quaternion.clone() };
    });
    const sourceHipRest = pos(src('Hips'));
    const targetHipRest = pos(dst('DEF-pelvis'));
    const ratio = targetHipRest.y / sourceHipRest.y;
    const clips = {};
    for (const name of ['Idle', 'Walk', 'Run']) {
      mixer.stopAllAction();
      const original = source.animations.find(clip => clip.name === name);
      mixer.clipAction(original).reset().play();
      const frames = Math.round(original.duration * 60);
      const rotations = mappings.map(mapping => ({ name: mapping.to.name, values: [] }));
      const pelvis = [], soles = [], ankles = [];
      for (let frame = 0; frame <= frames; frame++) {
        mixer.setTime(frame === frames ? 0 : frame / frames * original.duration);
        source.scene.updateMatrixWorld(true);
        for (const mapping of mappings) { mapping.to.position.copy(mapping.restPosition); mapping.to.quaternion.copy(mapping.restQuaternion); }
        target.updateMatrixWorld(true);
        const hipDelta = pos(src('Hips')).sub(sourceHipRest).multiplyScalar(ratio);
        // Clips are in place; retain lateral sway and vertical weight transfer.
        hipDelta.z = 0;
        const hip = dst('DEF-pelvis');
        hip.position.copy(hip.parent.worldToLocal(targetHipRest.clone().add(hipDelta)));
        for (const [i, mapping] of mappings.entries()) {
          target.updateMatrixWorld(true);
          const world = mapping.from.getWorldQuaternion(new THREE.Quaternion()).multiply(mapping.correction);
          mapping.to.quaternion.copy(mapping.to.parent.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(world));
          rotations[i].values.push(...mapping.to.quaternion.toArray());
        }
        target.updateMatrixWorld(true);
        pelvis.push(...hip.position.toArray());
        soles.push(new THREE.Box3().setFromObject(dst('player_boots'), true).min.y);
        ankles.push([pos(dst('DEF-footL')).toArray(), pos(dst('DEF-footR')).toArray()]);
      }
      clips[name.toLowerCase()] = { duration: original.duration, frames, rotations, pelvis, soles, ankles };
    }
    return { clips, sourceHipRest: sourceHipRest.toArray(), targetHipRest: targetHipRest.toArray(), ratio };
  });
  await writeFile('art/source/locomotion/retarget-review.json', JSON.stringify(result, null, 2));
  // Fixed sampled data keeps runtime playback small and independent of the source rig.
  await writeFile('client/src/soldier-motion-data.json', JSON.stringify(result.clips, (_, value) =>
    typeof value === 'number' ? Math.round(value * 1e6) / 1e6 : value));
  console.log(Object.fromEntries(Object.entries(result.clips).map(([name, clip]) => [name,
    { duration: clip.duration, frames: clip.frames, minSole: Math.min(...clip.soles), maxSole: Math.max(...clip.soles) }])));
} finally { await browser.close(); }
