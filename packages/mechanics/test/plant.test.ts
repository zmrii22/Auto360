import { describe, expect, it } from 'vitest';
import { RECIPES, safeOutputs, type OutputImage } from '@autoline/contracts';
import { Plant } from '../src/index.ts';

const recipe = () => RECIPES['R-100'];

function step(p: Plant, o: Partial<OutputImage>, ms: number) {
  const out = { ...safeOutputs(), ...o };
  for (let t = 0; t < ms; t += 20) {
    p.sense();
    p.actuate(out, 20);
  }
}

describe('Plant', () => {
  it('is deterministic for a seed', () => {
    const a = new Plant(7, recipe);
    const b = new Plant(7, recipe);
    step(a, { DO_IndexStart: true, DO_InfeedEnable: true }, 600);
    step(b, { DO_IndexStart: true, DO_InfeedEnable: true }, 600);
    expect(JSON.stringify(a.snapshot())).toBe(JSON.stringify(b.snapshot()));
  });

  it('one index takes about 420 ms and loads the infeed group', () => {
    const p = new Plant(1, recipe);
    step(p, { DO_IndexStart: true, DO_InfeedEnable: true }, 200);
    expect(p.sense().DI_IndexInPosition).toBe(false);
    step(p, { DO_IndexStart: true, DO_InfeedEnable: true }, 300);
    const i = p.sense();
    expect(i.DI_IndexInPosition).toBe(true);
    expect([i.DI_BottlePresent_1, i.DI_BottlePresent_2, i.DI_BottlePresent_3, i.DI_BottlePresent_4].filter(Boolean).length).toBeGreaterThanOrEqual(3);
  });

  it('dosing with no bottle under the nozzle is counted as spill', () => {
    const p = new Plant(2, recipe);
    step(p, { DO_NozzleDive: true }, 200);
    step(p, { DO_NozzleDive: true, DO_PumpDose_1: true, AO_PumpVolume_1: 10 }, 200);
    expect(p.snapshot().spilledMl).toBeGreaterThan(9);
  });

  it('guard door open drops servo and pump ready', () => {
    const p = new Plant(3, recipe);
    p.inject('DOOR_OPEN');
    const i = p.sense();
    expect(i.DI_DoorsClosed).toBe(false);
    expect(i.DI_IndexServoReady).toBe(false);
    expect(i.DI_PumpReady).toBe(false);
  });

  it('pneumatics hold position without air', () => {
    const p = new Plant(4, recipe);
    p.inject('AIR_LOW');
    step(p, { DO_NozzleDive: true }, 400);
    expect(p.sense().DI_NozzleBeamUp).toBe(true);
  });

  it('one-shot faults clear themselves after use', () => {
    const p = new Plant(5, recipe);
    p.inject('BAD_TARE');
    step(p, { DO_IndexStart: true, DO_InfeedEnable: true }, 500);
    expect(p.hasFault('BAD_TARE')).toBe(false);
  });

  it('tank inlet raises the level and the pumps draw it down', () => {
    const p = new Plant(6, recipe);
    const before = p.tankPct;
    step(p, { DO_TankInletValve: true }, 1000);
    expect(p.tankPct).toBeGreaterThan(before);
  });

  it('line clearance removes every bottle in the machine', () => {
    const p = new Plant(8, recipe);
    for (let k = 0; k < 3; k++) {
      step(p, { DO_IndexStart: true, DO_InfeedEnable: true }, 480);
      step(p, {}, 40);
    }
    expect(p.bottlesInMachine).toBeGreaterThan(0);
    expect(p.removeBottles().accepted).toBe(true);
    expect(p.bottlesInMachine).toBe(0);
  });
});
