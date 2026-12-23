import { describe, expect, it } from 'vitest';
import {
  CharacterAnimationStateMachine,
  sampleVictoryPose,
  sampleLocomotionPose,
  selectCharacterAction,
  selectLocomotionState,
  transitionDuration,
} from '../client/src/character-animation';

const base = {
  speed: 0,
  grounded: true,
  sprinting: false,
  sneaking: false,
  prone: false,
  aiming: false,
  reloading: false,
};

describe('character animation state machine', () => {
  it('keeps a step running through small snapshot-speed fluctuations', () => {
    const machine = new CharacterAnimationStateMachine();
    machine.update({ ...base, speed: 0.6 }, 0.2);
    for (const speed of [0.31, 0.34, 0.29, 0.33]) {
      expect(machine.update({ ...base, speed }, 1 / 60).locomotion).toBe('walk');
    }
    expect(machine.update({ ...base, speed: 0.1 }, 1 / 60).locomotion).toBe('idle');
    expect(machine.update({ ...base, speed: 0.33 }, 1 / 60).locomotion).toBe('idle');
  });

  it('tucks the knees on ascent and extends toward the floor on descent', () => {
    const rise = sampleLocomotionPose('airborne', 0.2, 3, 5);
    const fall = sampleLocomotionPose('airborne', 0.6, 3, -5);
    expect(rise.shinLeftX).toBeLessThan(fall.shinLeftX - 0.4);
    expect(rise.shinRightX).toBeLessThan(fall.shinRightX - 0.3);
    expect(rise.legLeftX).toBeLessThan(0);
    expect(rise.legRightX).toBeLessThan(0);
    expect(fall.shinLeftX).toBeLessThan(0);
  });

  it('absorbs an actual landing once and returns to a stable grounded pose', () => {
    const machine = new CharacterAnimationStateMachine();
    machine.update({ ...base, grounded: false, verticalVelocity: 5 }, 0.2);
    machine.update({ ...base, grounded: false, verticalVelocity: -6 }, 0.4);
    expect(machine.update(base, 0).landing).toBe(0);
    expect(machine.update(base, 0.055).landing).toBeGreaterThan(0.8);
    expect(machine.update(base, 0.3).landing).toBe(0);
    expect(machine.update(base, 0.1).landing).toBe(0);
    machine.reset();
    expect(machine.update(base, 0.055).landing).toBe(0);
    machine.update({ ...base, grounded: false, verticalVelocity: -0.3 }, 0.1);
    expect(machine.update(base, 0.055).landing).toBe(0);
  });

  it('preserves the visible pose when a stance transition is interrupted repeatedly', () => {
    const machine = new CharacterAnimationStateMachine();
    machine.update({ ...base, speed: 6 }, 0.5);
    let frame = machine.update({ ...base, prone: true }, 0.09);
    for (const intent of [{ ...base, sneaking: true }, { ...base, speed: 9, sprinting: true }, base]) {
      const interrupted = machine.update(intent, 0);
      expect(interrupted.pose).toEqual(frame.pose);
      frame = machine.update(intent, 0.04);
    }
    machine.reset();
    const reset = machine.update(base, 0).pose;
    const idle = sampleLocomotionPose('idle', 0, 0);
    for (const key of Object.keys(idle) as (keyof typeof idle)[]) expect(reset[key]).toBeCloseTo(idle[key], 10);
  });

  it('uses stance and airborne priorities consistently', () => {
    expect(selectLocomotionState(base)).toBe('idle');
    expect(selectLocomotionState({ ...base, speed: 3 })).toBe('walk');
    expect(selectLocomotionState({ ...base, speed: 6, sprinting: true })).toBe('sprint');
    expect(selectLocomotionState({ ...base, speed: 2, sneaking: true, sprinting: true })).toBe('sneak-walk');
    expect(selectLocomotionState({ ...base, speed: 1, prone: true, sneaking: true })).toBe('prone-crawl');
    expect(selectLocomotionState({ ...base, speed: 6, grounded: false, prone: true })).toBe('airborne');
  });

  it('prioritizes short combat actions over persistent aim and reload layers', () => {
    expect(selectCharacterAction({ aiming: true, reloading: true })).toBe('reload');
    expect(selectCharacterAction({ aiming: true, reloading: true }, { fire: true })).toBe('fire');
    expect(selectCharacterAction({ aiming: true, reloading: true }, { hit: true })).toBe('hit');
  });

  it('keeps prone transitions deliberate and sprint motion stronger than walking', () => {
    expect(transitionDuration('walk', 'prone-crawl')).toBeGreaterThan(transitionDuration('walk', 'sprint'));
    const walk = sampleLocomotionPose('walk', 0.15, 4);
    const sprint = sampleLocomotionPose('sprint', 0.15, 6.3);
    const prone = sampleLocomotionPose('prone-crawl', 0.15, 1.6);
    expect(Math.abs(sprint.legLeftX)).toBeGreaterThan(Math.abs(walk.legLeftX));
    expect(prone.rootPitch).toBeCloseTo(-Math.PI / 2);
    expect(prone.weaponCenter).toBe(1);
  });

  it('smoothly blends rather than snapping directly to a new stance', () => {
    const machine = new CharacterAnimationStateMachine();
    machine.update({ ...base, speed: 3 }, 1 / 60);
    const firstProne = machine.update({ ...base, speed: 1.2, prone: true }, 1 / 60);
    expect(firstProne.locomotion).toBe('prone-crawl');
    expect(firstProne.transition).toBeGreaterThan(0);
    expect(firstProne.transition).toBeLessThan(1);
    for (let i = 0; i < 30; i++) machine.update({ ...base, speed: 1.2, prone: true }, 1 / 60);
    const settled = machine.update({ ...base, speed: 1.2, prone: true }, 1 / 60);
    expect(settled.transition).toBe(1);
    expect(settled.pose.rootPitch).toBeCloseTo(-Math.PI / 2);
  });

  it('bends the swing knee and keeps the boot aligned with the step', () => {
    const walk = sampleLocomotionPose('walk', Math.PI / (2 * 7.5), 6.3);
    expect(walk.legLeftX).toBeGreaterThan(0);
    expect(walk.shinLeftX).toBeLessThan(0);
    expect(Math.abs(walk.legLeftX + walk.shinLeftX + walk.footLeftX)).toBeLessThan(0.1);
    expect(walk.shinRightX).toBeCloseTo(0);
    const crouch = sampleLocomotionPose('sneak-idle', 0, 0);
    expect(crouch.rootScaleY).toBe(1);
    expect(crouch.shinLeftX).toBeLessThan(-0.5);
  });

  it('eases stride amplitude after a sudden speed change', () => {
    const machine = new CharacterAnimationStateMachine();
    machine.update({ ...base, speed: 6 }, 1);
    const before = machine.update({ ...base, speed: 6 }, 0).pose;
    const immediate = machine.update({ ...base, speed: 1 }, 0).pose;
    expect(immediate).toEqual(before);
    const next = machine.update({ ...base, speed: 1 }, 1 / 60).pose;
    expect(Math.abs(next.legLeftX - before.legLeftX)).toBeLessThan(0.15);
  });

  it('finishes the victory gesture with planted feet and a stable hold', () => {
    const opening = sampleVictoryPose(1.05, 0, false);
    const raised = sampleVictoryPose(2.0, 1, false);
    const held = sampleVictoryPose(3.3, 1, false);
    expect(opening.armRightZ).toBe(0);
    expect(raised.armRightZ).toBeGreaterThan(1.4);
    expect(Math.abs(held.armRightZ - raised.armRightZ)).toBeLessThan(0.02);
    expect(held.rootRoll).toBeCloseTo(raised.rootRoll, 2);
    const reduced = sampleVictoryPose(2.0, 1, true);
    expect(reduced.armRightZ).toBeLessThan(raised.armRightZ * 0.55);
  });
});
