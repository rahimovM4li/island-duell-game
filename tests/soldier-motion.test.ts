import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import data from '../client/src/soldier-motion-data.json';
import directional from '../client/src/soldier-directional-data.json';
import { directionalWeights, directionalPose } from '../client/src/soldier-blend-space';

describe('retargeted soldier motion', () => {
  it('retains a coherent forward or backward performance on all four diagonals', () => {
    for (const side of [-1, 1]) for (const forward of [-1, 1]) {
      const pose = directionalPose(side, forward);
      expect(pose.left + pose.right).toBeCloseTo(0);
      expect(pose.forward).toBe(forward > 0 ? 1 : 0);
      expect(pose.back).toBe(forward < 0 ? 1 : 0);
      expect(forward > 0 ? pose.forwardYaw : pose.backYaw).toBeCloseTo(-side * forward * Math.PI / 4);
    }
  });
  it('joins warped diagonal steps continuously to side steps', () => {
    let previous = directionalPose(0, 1);
    for (let angle = .001; angle < Math.PI * 2; angle += .001) {
      const pose = directionalPose(Math.sin(angle), Math.cos(angle));
      expect(pose.forward + pose.back + pose.left + pose.right).toBeCloseTo(1);
      for (const key of ['forward', 'back', 'left', 'right'] as const) {
        expect(Math.abs(pose[key] - previous[key])).toBeLessThan(.002);
      }
      // A yaw wrap can only occur on a layer whose weight is zero.
      for (const key of ['forward', 'back'] as const) if (pose[key] > .01 && previous[key] > .01) {
        expect(Math.abs(pose[`${key}Yaw`] - previous[`${key}Yaw`])).toBeLessThan(.002);
      }
      previous = pose;
    }
  });
  it.each(Object.entries({ ...data, ...directional }))('%s keeps finite unit rotations and a continuous loop seam', (_, clip) => {
    expect(clip.pelvis).toHaveLength((clip.frames + 1) * 3);
    expect(clip.pelvis.every(Number.isFinite)).toBe(true);
    for (const track of clip.rotations) {
      expect(track.values).toHaveLength((clip.frames + 1) * 4);
      for (let frame = 0; frame <= clip.frames; frame++) {
        const q = new THREE.Quaternion().fromArray(track.values, frame * 4);
        expect(q.length()).toBeCloseTo(1, 4);
        if (frame > 0) {
          const previous = new THREE.Quaternion().fromArray(track.values, (frame - 1) * 4);
          expect(q.angleTo(previous), `${track.name}, frame ${frame}`).toBeLessThan(0.6);
        }
      }
      const first = new THREE.Quaternion().fromArray(track.values);
      const last = new THREE.Quaternion().fromArray(track.values, clip.frames * 4);
      expect(first.angleTo(last)).toBeLessThan(0.004);
    }
  });
  it('uses an actual directional performance with the support foot opposing travel', () => {
    for (const [name, axis] of [['left', -1], ['right', 1]] as const) {
      const clip = directional[name];
      // Left foot is planted in the middle of the aligned cycle. Its motion
      // in actor space must oppose the corresponding actor translation.
      const early = clip.ankles[Math.round(clip.frames * 0.3)][0][0];
      const late = clip.ankles[Math.round(clip.frames * 0.6)][0][0];
      expect((late - early) * axis).toBeLessThan(-0.15);
    }
  });
  it('has continuous normalized 2D weights across every directional boundary', () => {
    let previous = directionalWeights(0, 1);
    for (let angle = 0; angle <= Math.PI * 2; angle += 0.01) {
      const weights = directionalWeights(Math.sin(angle) * 4, Math.cos(angle) * 4);
      expect(Object.values(weights).reduce((sum, n) => sum + n, 0)).toBeCloseTo(1, 8);
      for (const key of Object.keys(weights) as (keyof typeof weights)[]) {
        expect(weights[key]).toBeGreaterThanOrEqual(0);
        expect(Math.abs(weights[key] - previous[key])).toBeLessThan(0.011);
      }
      previous = weights;
    }
    expect(directionalWeights(-3, -3)).toEqual({ forward: 0, back: 0.5, left: 0.5, right: 0 });
  });
  it('aligns walk/run support legs before blending speeds', () => {
    expect(data.walk.rotations.map(track => track.name)).toEqual(data.run.rotations.map(track => track.name));
    // At the shared passing phase the left leg recovers and the right supports.
    for (const clip of [data.walk, data.run]) {
      expect(clip.ankles[0][0][1] - clip.ankles[0][1][1]).toBeGreaterThan(0.1);
      expect(clip.ankles[Math.round(clip.frames / 2)][1][1]
        - clip.ankles[Math.round(clip.frames / 2)][0][1]).toBeGreaterThan(0.08);
    }
  });
});
