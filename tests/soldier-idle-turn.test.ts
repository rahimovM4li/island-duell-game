import { describe, expect, it } from 'vitest';
import { SoldierIdleTurn } from '../client/src/soldier-idle-turn';

describe('idle stance turns', () => {
  it('holds the feet for small aim changes and steps sequentially for large turns', () => {
    const turn = new SoldierIdleTurn(); turn.update(0, 0, 0);
    expect(turn.update(1/60,.3,0).feet.map(f=>f.yaw)).toEqual([0,0]);
    let lifted = [false,false];
    for(let i=0;i<60;i++) {
      const p=turn.update(1/60,Math.PI/2,0);
      expect(p.feet.filter(f=>f.lift>.001).length).toBeLessThanOrEqual(1);
      p.feet.forEach((f,j)=> { if(f.lift>.02) lifted[j]=true; });
      if(i===59) expect(p.feet.map(f=>f.yaw)).toEqual([Math.PI/2,Math.PI/2]);
    }
    expect(lifted).toEqual([true,true]);
  });
  it('takes the short route across the angle seam', () => {
    const turn=new SoldierIdleTurn();turn.update(0,Math.PI-.05,0);
    const p=turn.update(1/60,-Math.PI+.05,0);
    expect(Math.abs(p.offset)).toBeLessThan(.11);
    expect(p.turning).toBe(false);
  });
  it('breaks a reversal into small steps without twisting a foot through the other leg', () => {
    const turn = new SoldierIdleTurn(); turn.update(0, 0, 0);
    let last = turn.update(1/60, Math.PI, 0);
    for (let i = 0; i < 100; i++) {
      const p = turn.update(1/60, Math.PI, 0);
      expect(Math.abs(p.feet[0].yaw - p.feet[1].yaw)).toBeLessThanOrEqual(Math.PI / 3 + 1e-8);
      expect(Math.abs(p.yaw - last.yaw)).toBeLessThan(.12);
      last = p;
    }
    expect(last.yaw).toBeCloseTo(Math.PI);
  });
  it('releases an unfinished turn on starting to move', () => {
    const turn=new SoldierIdleTurn();turn.update(0,0,0);turn.update(.1,1.5,0);
    for(let i=0;i<45;i++) turn.update(1/60,1.5,4);
    const p=turn.update(1/60,1.5,4);
    expect(p.turning).toBe(false);expect(Math.abs(p.offset)).toBeLessThan(.001);
    expect(p.feet.every(f=>f.lift<.001)).toBe(true);
  });
  it('plants both feet at the new heading after resetting an unfinished step', () => {
    const turn = new SoldierIdleTurn();
    turn.update(0, 0, 0); turn.update(.08, 1.4, 0); turn.reset();
    const next = turn.update(0, 2, 0);
    expect(next.turning).toBe(false);
    expect(next.feet.map(f => f.yaw)).toEqual([2, 2]);
    expect(next.feet.every(f => f.lift < .001)).toBe(true);
  });
});
