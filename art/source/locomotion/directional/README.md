# Directional motion source

Source: [Mesh2Motion/mesh2motion-assets](https://github.com/Mesh2Motion/mesh2motion-assets).
Pinned commit: `c5b0b6c821dbf2fa1dfe49590a6f431fd9f707ce`, retrieved 2026-10-05.
License: CC0 1.0, original text in `LICENSE.txt`.

Inputs from that commit:

- `rigs/rig-human.blend` → `rig-human.blend`
- `rigs/human/animation-human-strafe-left.blend` → `strafe-left.blend`
- `rigs/human/animation-human-strafe-right.blend` → `strafe-right.blend`
- `rigs/human/animation-human-walk-backwards.blend` → `walk-backwards.blend`

The source rig uses Blender Z-up and faces -Y; its exported character is aligned to the game's -Z forward. Stance-foot measurements after conversion determine movement direction. Consequently the source `Strafe_right` supplies actor-local left travel and `Strafe_left` supplies right travel. All clips are phase-aligned to the left-foot passing pose; direction is never inferred solely from a source filename.

Reproduction:

1. Run Blender with `--background --factory-startup --disable-autoexec --python scripts/blender/export_directional_motion.py`. The script relinks the source's missing absolute rig-library path to this folder, and exports three intermediate GLBs.
2. Start the client Vite server on port 5173.
3. Run `node scripts/retarget-directional-motion.mjs`.
4. Run `npx vitest run tests/soldier-motion.test.ts` and `node scripts/review-directional-motion.mjs --verify`.

`source-rig-report.json` records Blender bone heads, tails, parent relationships and action ranges. `retarget-report.json` records phase offsets, measured stride and scale. `client/src/soldier-directional-data.json` is the compact runtime output. The input rigs and meshes are build inputs only; the game keeps its existing Soldier character geometry and proportions.
