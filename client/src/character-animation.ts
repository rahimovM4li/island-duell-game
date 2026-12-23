export type LocomotionState =
  | 'idle'
  | 'walk'
  | 'sprint'
  | 'sneak-idle'
  | 'sneak-walk'
  | 'prone-idle'
  | 'prone-crawl'
  | 'airborne';

export type CharacterAction = 'none' | 'aim' | 'reload' | 'fire' | 'melee' | 'hit';

export interface CharacterAnimationIntent {
  speed: number;
  /** World-space metres per second; separates jump rise from landing preparation. */
  verticalVelocity?: number;
  grounded: boolean;
  sprinting: boolean;
  sneaking: boolean;
  prone: boolean;
  aiming: boolean;
  reloading: boolean;
}

export interface CharacterPose {
  rootHeight: number;
  rootPitch: number;
  rootRoll: number;
  rootScaleY: number;
  armLeftX: number;
  armRightX: number;
  armLeftZ: number;
  armRightZ: number;
  forearmLeftX: number;
  forearmRightX: number;
  legLeftX: number;
  legRightX: number;
  shinLeftX: number;
  shinRightX: number;
  footLeftX: number;
  footRightX: number;
  legLeftZ: number;
  legRightZ: number;
  headLift: number;
  weaponCenter: number;
}

const ZERO_POSE: CharacterPose = {
  rootHeight: 0,
  rootPitch: 0,
  rootRoll: 0,
  rootScaleY: 1,
  armLeftX: 0,
  armRightX: 0,
  armLeftZ: 0,
  armRightZ: 0,
  forearmLeftX: 0,
  forearmRightX: 0,
  legLeftX: 0,
  legRightX: 0,
  shinLeftX: 0,
  shinRightX: 0,
  footLeftX: 0,
  footRightX: 0,
  legLeftZ: 0,
  legRightZ: 0,
  headLift: 0,
  weaponCenter: 0,
};

const MOTION_THRESHOLD = 0.32;

export function selectLocomotionState(intent: CharacterAnimationIntent, previous?: LocomotionState): LocomotionState {
  if (!intent.grounded) return 'airborne';
  const wasMoving = previous === 'walk' || previous === 'sprint' || previous === 'sneak-walk' || previous === 'prone-crawl';
  // Separate entry/exit speeds stop noisy remote snapshots restarting a step.
  const threshold = previous ? (wasMoving ? 0.18 : 0.42) : MOTION_THRESHOLD;
  const moving = intent.speed > threshold;
  if (intent.prone) return moving ? 'prone-crawl' : 'prone-idle';
  if (intent.sneaking) return moving ? 'sneak-walk' : 'sneak-idle';
  if (intent.sprinting && moving) return 'sprint';
  return moving ? 'walk' : 'idle';
}

export function selectCharacterAction(
  intent: Pick<CharacterAnimationIntent, 'aiming' | 'reloading'>,
  pulse: Partial<Record<'fire' | 'melee' | 'hit', boolean>> = {},
): CharacterAction {
  if (pulse.hit) return 'hit';
  if (pulse.melee) return 'melee';
  if (pulse.fire) return 'fire';
  if (intent.reloading) return 'reload';
  if (intent.aiming) return 'aim';
  return 'none';
}

export function transitionDuration(from: LocomotionState, to: LocomotionState): number {
  if (from === to) return 0;
  if (from.startsWith('prone') || to.startsWith('prone')) return 0.28;
  if (from === 'airborne' || to === 'airborne') return 0.12;
  if (from === 'sprint' || to === 'sprint') return 0.18;
  return 0.14;
}

export function sampleLocomotionPose(
  state: LocomotionState,
  stateTime: number,
  speed: number,
  verticalVelocity = 0,
): CharacterPose {
  const t = Math.max(0, stateTime);
  const movementScale = Math.min(1, Math.max(0.25, speed / 6.3));
  const pose = { ...ZERO_POSE };

  switch (state) {
    case 'idle': {
      const breath = Math.sin(t * 2.15);
      pose.rootHeight = breath * 0.012;
      pose.armLeftX = breath * 0.018;
      pose.armRightX = -breath * 0.018;
      break;
    }
    case 'walk':
    case 'sprint': {
      const sprint = state === 'sprint';
      const cycle = t * (sprint ? 10.8 : 7.5);
      const swing = Math.sin(cycle);
      const stride = (sprint ? 0.64 : 0.42) * movementScale;
      const arms = (sprint ? 0.40 : 0.24) * movementScale;
      // A forward thigh leads the step. The opposite shin folds during swing;
      // feet counter-rotate so boots land flat instead of penduluming.
      pose.legLeftX = swing * stride;
      pose.legRightX = -swing * stride;
      pose.shinLeftX = -Math.max(0, swing) * (sprint ? 0.57 : 0.42) * movementScale;
      pose.shinRightX = -Math.max(0, -swing) * (sprint ? 0.57 : 0.42) * movementScale;
      pose.footLeftX = -(pose.legLeftX + pose.shinLeftX) * 0.85;
      pose.footRightX = -(pose.legRightX + pose.shinRightX) * 0.85;
      pose.armLeftX = -swing * arms;
      pose.armRightX = swing * arms;
      pose.rootHeight = (1 - Math.cos(cycle * 2)) * (sprint ? 0.015 : 0.009);
      pose.rootPitch = sprint ? -0.065 : -0.018;
      pose.rootRoll = swing * (sprint ? 0.022 : 0.012);
      break;
    }
    case 'sneak-idle':
    case 'sneak-walk': {
      const moving = state === 'sneak-walk';
      const phase = moving ? Math.sin(t * 6.0) : 0;
      pose.rootHeight = -0.36;
      pose.rootPitch = -0.12;
      // The rig's knee bends toward the negative local X direction. Keep the
      // shin under the hip and the boot level instead of folding it backwards.
      pose.legLeftX = -0.70 + phase * 0.07 * movementScale;
      pose.legRightX = -0.70 - phase * 0.07 * movementScale;
      pose.shinLeftX = -1.35 - Math.max(0, phase) * 0.05;
      pose.shinRightX = -1.35 - Math.max(0, -phase) * 0.05;
      pose.footLeftX = 0.70 - phase * 0.035;
      pose.footRightX = 0.70 + phase * 0.035;
      pose.armLeftX = -phase * 0.1;
      pose.armRightX = phase * 0.1;
      break;
    }
    case 'prone-idle':
    case 'prone-crawl': {
      const moving = state === 'prone-crawl';
      const phase = moving ? Math.sin(t * 4.6) : Math.sin(t * 1.7) * 0.04;
      pose.rootHeight = 0.14 + (moving ? Math.abs(Math.sin(t * 9.2)) * 0.008 : 0);
      pose.rootPitch = -Math.PI / 2;
      pose.armLeftX = 1.20 + phase * 0.14;
      pose.armRightX = 1.20 - phase * 0.14;
      pose.armLeftZ = -0.08;
      pose.armRightZ = 0.08;
      pose.forearmLeftX = 1.50 - phase * 0.1;
      pose.forearmRightX = 1.50 + phase * 0.1;
      pose.legLeftX = -0.20 - phase * 0.06;
      pose.legRightX = -0.20 + phase * 0.06;
      pose.shinLeftX = -0.13 + phase * 0.08;
      pose.shinRightX = -0.13 - phase * 0.08;
      // Extend the ankles along the ground, with a small outward leg spread.
      // Leaving the standing ankle angle drove the prone boot toes 6 cm below it.
      pose.footLeftX = -1.35;
      pose.footRightX = -1.35;
      pose.legLeftZ = 0.08;
      pose.legRightZ = -0.08;
      pose.headLift = 1.52;
      pose.weaponCenter = 1;
      break;
    }
    case 'airborne': {
      // Tuck while rising; extend for the floor while falling. A small offset
      // between the legs keeps the pose alive without the old rigid scissor.
      const rise = (Math.tanh(verticalVelocity / 3) + 1) * 0.5;
      const tuck = 0.12 + rise * 0.35;
      pose.rootPitch = -0.035;
      pose.armLeftX = -0.16;
      pose.armRightX = -0.12;
      pose.legLeftX = -tuck;
      pose.legRightX = -tuck * 0.72;
      pose.shinLeftX = -0.24 - rise * 0.62;
      pose.shinRightX = -0.20 - rise * 0.48;
      pose.footLeftX = 0.12 + rise * 0.18;
      pose.footRightX = 0.10 + rise * 0.15;
      break;
    }
  }
  return pose;
}

function mixPose(a: CharacterPose, b: CharacterPose, alpha: number): CharacterPose {
  const t = Math.max(0, Math.min(1, alpha));
  const result = {} as CharacterPose;
  for (const key of Object.keys(ZERO_POSE) as (keyof CharacterPose)[]) {
    result[key] = a[key] + (b[key] - a[key]) * t;
  }
  return result;
}

export interface CharacterAnimationFrame {
  locomotion: LocomotionState;
  previous: LocomotionState;
  transition: number;
  pose: CharacterPose;
  /** Bounded absorption weight, applied before the planted-foot IK pass. */
  landing: number;
}

export interface VictoryPose {
  rootPitch: number;
  rootRoll: number;
  rootYaw: number;
  armLeftX: number;
  armRightX: number;
  armLeftZ: number;
  armRightZ: number;
  forearmLeftX: number;
  forearmRightX: number;
  legLeftX: number;
  legRightX: number;
  headPitch: number;
  headYaw: number;
}

const smoothstep = (start: number, end: number, value: number): number => {
  const t = Math.max(0, Math.min(1, (value - start) / (end - start)));
  return t * t * (3 - 2 * t);
};

/** A planted, one-time victory salute. Camera weight controls the entry; no loop
 * moves the character's feet or capsule after the gesture has settled. */
export function sampleVictoryPose(time: number, cameraWeight: number, reducedMotion: boolean): VictoryPose {
  const gestureTime = Math.max(0, time - 1.05);
  const raise = smoothstep(0.04, reducedMotion ? 0.55 : 0.48, gestureTime)
    * Math.max(0, Math.min(1, cameraWeight));
  const emphasis = reducedMotion ? 0 : Math.sin(Math.max(0, gestureTime - 0.48) * 10)
    * Math.exp(-Math.max(0, gestureTime - 0.48) * 5) * raise;
  const amount = reducedMotion ? 0.48 : 1;
  return {
    rootPitch: -0.035 * raise * amount,
    rootRoll: -0.035 * raise * amount + emphasis * 0.012,
    rootYaw: 0.10 * raise * amount,
    armLeftX: -0.10 * raise,
    armRightX: 0.10 * raise * amount + emphasis * 0.035,
    armLeftZ: -0.24 * raise * amount,
    armRightZ: (1.45 * raise + emphasis * 0.08) * amount,
    forearmLeftX: -0.12 * raise,
    forearmRightX: 0.30 * raise * amount,
    legLeftX: 0.045 * raise * amount,
    legRightX: -0.035 * raise * amount,
    headPitch: -0.09 * raise * amount,
    headYaw: -0.09 * raise * amount,
  };
}

/** Shared impact envelope for the remote legs and the local weapon. */
export class LandingMotion {
  private fallSpeed = 0;
  private time = 1;
  private strength = 0;

  reset(): void {
    this.fallSpeed = this.strength = 0;
    this.time = 1;
  }

  update(dt: number, grounded: boolean, verticalVelocity: number): number {
    if (!grounded) {
      this.fallSpeed = Math.max(this.fallSpeed, -verticalVelocity);
      this.strength = 0;
      return 0;
    }
    if (this.fallSpeed > 0) {
      this.time = 0;
      this.strength = Math.max(0, Math.min(1, (this.fallSpeed - 0.8) / 6));
      this.fallSpeed = 0;
    }
    this.time += dt;
    return this.strength * smoothstep(0, 0.055, this.time) * (1 - smoothstep(0.055, 0.30, this.time));
  }
}

export class CharacterAnimationStateMachine {
  private current: LocomotionState = 'idle';
  private previous: LocomotionState = 'idle';
  private stateTime = 0;
  private transition = 1;
  private duration = 0;
  private visiblePose: CharacterPose = { ...ZERO_POSE };
  private transitionStart: CharacterPose = { ...ZERO_POSE };
  private smoothedSpeed = 0;
  private smoothedVerticalVelocity = 0;
  private readonly impact = new LandingMotion();

  reset(state: LocomotionState = 'idle'): void {
    this.current = state;
    this.previous = state;
    this.stateTime = 0;
    this.transition = 1;
    this.duration = 0;
    this.visiblePose = sampleLocomotionPose(state, 0, 0);
    this.transitionStart = { ...this.visiblePose };
    this.smoothedSpeed = 0;
    this.smoothedVerticalVelocity = 0;
    this.impact.reset();
  }

  update(intent: CharacterAnimationIntent, dt: number): CharacterAnimationFrame {
    const next = selectLocomotionState(intent, this.current);
    if (next !== this.current) {
      const cycleRate = (state: LocomotionState): number => state === 'sprint' ? 10.8
        : state === 'walk' ? 7.5 : state === 'sneak-walk' ? 6 : state === 'prone-crawl' ? 4.6 : 0;
      const oldRate = cycleRate(this.current);
      const newRate = cycleRate(next);
      const continuedCycle = oldRate && newRate ? this.stateTime * oldRate / newRate : 0;
      this.previous = this.current;
      // Continue from what is actually on screen, including an unfinished blend.
      this.transitionStart = { ...this.visiblePose };
      this.current = next;
      this.stateTime = continuedCycle;
      this.transition = 0;
      this.duration = transitionDuration(this.previous, this.current);
    }
    const safeDt = Math.max(0, dt);
    const verticalVelocity = intent.verticalVelocity ?? 0;
    const landing = this.impact.update(safeDt, intent.grounded, verticalVelocity);
    this.smoothedVerticalVelocity += (verticalVelocity - this.smoothedVerticalVelocity)
      * (1 - Math.exp(-safeDt * 12));
    // Snapshot speed changes are discrete; smooth stride size and cadence
    // together so legs do not jerk when interpolation crosses a packet.
    this.smoothedSpeed += (Math.max(0, intent.speed) - this.smoothedSpeed)
      * (1 - Math.exp(-safeDt * 11));
    // Integrate cadence; multiplying total elapsed time by live speed would
    // jump the leg phase every time the player accelerates or stops.
    const cadence = (state: LocomotionState): number => {
      const reference = state === 'sprint' ? 9 : state === 'walk' ? 6
        : state === 'sneak-walk' ? 3.2 : state === 'prone-crawl' ? 1.8 : 0;
      return reference ? Math.max(0.2, this.smoothedSpeed / reference) : 1;
    };
    this.stateTime += safeDt * cadence(this.current);
    this.transition = this.duration <= 0
      ? 1
      : Math.min(1, this.transition + safeDt / this.duration);
    const eased = this.transition * this.transition * (3 - 2 * this.transition);
    this.visiblePose = mixPose(
      this.transitionStart,
      sampleLocomotionPose(this.current, this.stateTime, this.smoothedSpeed, this.smoothedVerticalVelocity),
      eased,
    );
    return {
      locomotion: this.current,
      previous: this.previous,
      transition: eased,
      pose: this.visiblePose,
      landing: intent.prone ? 0 : landing,
    };
  }
}
