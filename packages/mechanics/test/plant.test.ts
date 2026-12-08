import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG, LAYOUT, safeOutputs, type OutputImage } from '@autoline/contracts';
import { Plant, Rng } from '../src/index.ts';

const cfg = () => DEFAULT_CONFIG;
const run = (o: Partial<OutputImage>): OutputImage => ({ ...safeOutputs(), ...o });

describe('Rng', () => {
  it('is deterministic per seed', () => {
    const a = new Rng(42);
    const b = new Rng(42);
    const c = new Rng(43);
    const sa = Array.from({ length: 5 }, () => a.next());
    expect(sa).toEqual(Array.from({ length: 5 }, () => b.next()));
    expect(sa).not.toEqual(Array.from({ length: 5 }, () => c.next()));
    expect(sa.every((v) => v >= 0 && v < 1)).toBe(true);
  });
});

describe('Plant mechanics', () => {
  it('belt ramps up with VFD acceleration and coasts when run drops', () => {
    const p = new Plant(1, cfg);
    p.actuate(run({ DO_ConveyorRun: true, AO_SpeedRef: 0.5 }), 100);
    const v1 = p.sense().AI_ActualSpeed;
    expect(v1).toBeGreaterThan(0);
    expect(v1).toBeLessThan(0.5);
    for (let i = 0; i < 20; i++) p.actuate(run({ DO_ConveyorRun: true, AO_SpeedRef: 0.5 }), 100);
    expect(p.sense().AI_ActualSpeed).toBeCloseTo(0.5, 3);
    for (let i = 0; i < 10; i++) p.actuate(safeOutputs(), 100);
    expect(p.sense().AI_ActualSpeed).toBe(0);
  });

  it('encoder counts 1000 pulses per metre of belt travel', () => {
    const p = new Plant(1, cfg);
    for (let i = 0; i < 300; i++) p.actuate(run({ DO_ConveyorRun: true, AO_SpeedRef: 0.5 }), 20);
    const s = p.snapshot([]);
    expect(p.sense().AI_EncoderPulses).toBe(Math.floor(s.encoderM * 1000));
  });

  it('products only move when the belt moves, and break the entry beam', () => {
    const p = new Plant(7, cfg);
    p.feedOne('A');
    p.actuate(safeOutputs(), 20);
    const x0 = p.snapshot([]).products[0]!.x;
    for (let i = 0; i < 50; i++) p.actuate(safeOutputs(), 20);
    expect(p.snapshot([]).products[0]!.x).toBe(x0);
    let sawEntry = false;
    for (let i = 0; i < 200; i++) {
      p.actuate(run({ DO_ConveyorRun: true, AO_SpeedRef: 0.4 }), 20);
      if (p.sense().DI_PE_Entry) sawEntry = true;
    }
    expect(sawEntry).toBe(true);
  });

  it('cylinder needs air and reports end positions', () => {
    const p = new Plant(1, cfg);
    p.actuate(run({ DO_DivA_Extend: true }), 300);
    expect(p.sense().DI_DivA_Extended).toBe(true);
    expect(p.sense().DI_DivA_Home).toBe(false);
    p.actuate(safeOutputs(), 300);
    p.inject('LOW_AIR');
    p.actuate(run({ DO_DivA_Extend: true }), 300);
    expect(p.sense().DI_DivA_Home).toBe(true);
    expect(p.sense().DI_AirHealthy).toBe(false);
  });

  it('jam stalls the belt even with run commanded', () => {
    const p = new Plant(1, cfg);
    for (let i = 0; i < 100; i++) p.actuate(run({ DO_ConveyorRun: true, AO_SpeedRef: 0.5 }), 20);
    p.inject('JAM');
    for (let i = 0; i < 100; i++) p.actuate(run({ DO_ConveyorRun: true, AO_SpeedRef: 0.5 }), 20);
    expect(p.sense().AI_ActualSpeed).toBe(0);
    expect(p.clear('JAM').accepted).toBe(true);
  });

  it('refuses to clear the line while the belt moves', () => {
    const p = new Plant(1, cfg);
    for (let i = 0; i < 50; i++) p.actuate(run({ DO_ConveyorRun: true, AO_SpeedRef: 0.5 }), 20);
    expect(p.clearLine().accepted).toBe(false);
  });

  it('E-stop and guard drop drive ready (STO model)', () => {
    const p = new Plant(1, cfg);
    p.inject('ESTOP');
    expect(p.sense().DI_DriveReady).toBe(false);
    expect(p.sense().DI_EStopHealthy).toBe(false);
    p.clear('ESTOP');
    expect(p.sense().DI_DriveReady).toBe(true);
  });

  it('class bits reflect the product under the classifier', () => {
    const p = new Plant(1, cfg);
    p.feedOne('B');
    let seen = false;
    for (let i = 0; i < 400; i++) {
      p.actuate(run({ DO_ConveyorRun: true, AO_SpeedRef: 0.4 }), 20);
      const s = p.sense();
      if (s.DI_PE_Classify) {
        expect(s.DI_ClassB).toBe(true);
        expect(s.DI_ClassA).toBe(false);
        seen = true;
      }
    }
    expect(seen).toBe(true);
    expect(LAYOUT.classifyX).toBeGreaterThan(LAYOUT.peEntryX);
  });
});
