/**
 * Controller tests against a hand-written input image (no plant model),
 * so the logic is checked on its own.
 */
import { describe, expect, it } from 'vitest';
import { RECIPES, defaultInputs, type Command, type CommandBody, type InputImage } from '@autoline/contracts';
import { VirtualController } from '../src/index.ts';

let n = 0;
const cmd = (body: CommandBody): Command => ({ ...body, id: `T-${++n}`, origin: 'TEST', issuedAtMs: 0 }) as Command;

function rig() {
  const c = new VirtualController();
  let t = 0;
  let inp: InputImage = defaultInputs();
  const scan = (patch: Partial<InputImage> = {}, ms = 20) => {
    inp = { ...inp, ...patch };
    const o = c.scan(inp, 20, t);
    t += 20;
    for (let k = 20; k < ms; k += 20) {
      c.scan(inp, 20, t);
      t += 20;
    }
    return o;
  };
  const apply = (b: CommandBody) => c.applyCommand(cmd(b), t);
  return { c, scan, apply, now: () => t };
}

function toIdle() {
  const r = rig();
  r.c.hmiSessionActive = true;
  r.c.loadBatch({ batchNo: 'B-1', recipe: RECIPES['R-100'], target: 0 }, 0);
  r.scan();
  expect(r.apply({ type: 'RESET' }).accepted).toBe(true);
  r.scan({}, 600);
  expect(r.c.state).toBe('IDLE');
  return r;
}

describe('PackML state machine', () => {
  it('powers up in STOPPED with safe outputs', () => {
    const r = rig();
    const o = r.scan();
    expect(r.c.state).toBe('STOPPED');
    expect(o.DO_IndexStart || o.DO_NozzleDive || o.DO_CapperDown).toBe(false);
  });

  it('START is refused without session, batch, or in MAINTENANCE', () => {
    const r = rig();
    r.scan();
    r.apply({ type: 'RESET' });
    r.scan({}, 600);
    expect(r.apply({ type: 'START' }).reason).toMatch(/logged in/);
    r.c.hmiSessionActive = true;
    expect(r.apply({ type: 'START' }).reason).toMatch(/batch/);
    r.apply({ type: 'SET_MODE', mode: 'MAINTENANCE' });
    r.c.loadBatch({ batchNo: 'B', recipe: RECIPES['R-100'], target: 0 }, 0);
    expect(r.apply({ type: 'START' }).reason).toMatch(/MAINTENANCE/);
  });

  it('STARTING lasts 600 ms then EXECUTE, and commands the first index', () => {
    const r = toIdle();
    r.apply({ type: 'START' });
    r.scan({}, 580);
    expect(r.c.state).toBe('STARTING');
    r.scan({}, 40);
    expect(r.c.state).toBe('EXECUTE');
    const o = r.scan();
    expect(o.DO_IndexStart).toBe(true);
    expect(o.DO_InfeedEnable).toBe(true);
    expect(o.DO_LampGreen).toBe(true);
  });

  it('E-stop aborts in the same scan with all motion off', () => {
    const r = toIdle();
    r.apply({ type: 'START' });
    r.scan({}, 700);
    const o = r.scan({ DI_EStopHealthy: false, DI_IndexServoReady: false, DI_PumpReady: false });
    expect(r.c.state).toBe('ABORTING');
    expect(o.DO_IndexStart || o.DO_InfeedEnable || o.DO_NozzleDive).toBe(false);
    expect(o.DO_LampRed).toBe(true);
    r.scan({}, 400);
    expect(r.c.state).toBe('ABORTED');
  });

  it('CLEAR needs the abort alarm cleared and acknowledged', () => {
    const r = toIdle();
    r.scan({ DI_DoorsClosed: false }, 400);
    expect(r.c.state).toBe('ABORTED');
    expect(r.apply({ type: 'CLEAR' }).accepted).toBe(false);
    r.scan({ DI_DoorsClosed: true });
    expect(r.apply({ type: 'CLEAR' }).reason).toMatch(/acknowledged/);
    r.apply({ type: 'ACKNOWLEDGE_ALARM' });
    expect(r.apply({ type: 'CLEAR' }).accepted).toBe(true);
    r.scan({}, 400);
    expect(r.c.state).toBe('STOPPED');
  });

  it('an index that never reaches position raises ALM-004 and aborts', () => {
    const r = toIdle();
    r.apply({ type: 'START' });
    r.scan({}, 640);
    r.scan({ DI_IndexInPosition: false }, 1600);
    expect(r.c.alarms.has('ALM-004')).toBe(true);
    expect(['ABORTING', 'ABORTED']).toContain(r.c.state);
    expect(r.c.lineClearancePending).toBe(true);
  });

  it('suspends when starved and resumes 1 s after supply returns', () => {
    const r = toIdle();
    r.apply({ type: 'START' });
    r.scan({ DI_InfeedBottlesOK: false }, 700);
    expect(r.c.state).toBe('SUSPENDED');
    r.scan({ DI_InfeedBottlesOK: true }, 980);
    expect(r.c.state).toBe('SUSPENDED');
    r.scan({}, 60);
    expect(r.c.state).toBe('EXECUTE');
  });

  it('out-of-range setpoint is refused and raises ALM-020; value kept', () => {
    const r = toIdle();
    const res = r.apply({ type: 'SET_PARAM', key: 'cycleRateLimit', value: 99, reason: 'test' });
    expect(res.accepted).toBe(false);
    expect(r.c.alarms.has('ALM-020')).toBe(true);
    expect(r.c.setpoints.cycleRateLimit).toBe(40);
  });

  it('is deterministic: same inputs give the same outputs and events', () => {
    const run = () => {
      const r = toIdle();
      r.apply({ type: 'START' });
      const outs = [];
      for (let i = 0; i < 100; i++) outs.push(r.scan({ DI_IndexInPosition: i % 10 > 3 }));
      return JSON.stringify([outs, r.c.drainEvents()]);
    };
    expect(run()).toBe(run());
  });
});
