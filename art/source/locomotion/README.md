# Soldier locomotion source

- Source: https://github.com/mrdoob/three.js/blob/r180/examples/models/gltf/Soldier.glb
- Download: https://raw.githubusercontent.com/mrdoob/three.js/r180/examples/models/gltf/Soldier.glb
- Official example and attribution: https://threejs.org/examples/webgl_animation_skinning_blending.html (model from Mixamo).
- Adobe usage FAQ: https://helpx.adobe.com/creative-cloud/faq/mixamo-faq.html — use of characters and animations in video games is permitted, including commercial games.
- Retrieved 2026-10-02. Original file is a build/reference input. Do not offer the raw source as a standalone asset download.

Only Idle, Walk and Run motion is transferred to the existing Sketchfab soldier; its mesh, rig dimensions, textures and collision capsule are retained. The retargeter emits sampled local quaternions and pelvis positions for the game. No source soldier geometry or textures are included in the runtime bundle.

Rebuild with Vite running on port 5173: `node scripts/retarget-soldier-motion.mjs`.
The generated `retarget-review.json` records source/target hip scale, sampled ankle positions and sole heights. Runtime data is `client/src/soldier-motion-data.json`.
