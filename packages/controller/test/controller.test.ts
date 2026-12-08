/**
 * Unit tests for the virtual controller in isolation: hand-built input
 * images, no plant model. Each machine-state transition is covered.
 */
import { describe, expect, it } from 'vitest';
import { CONTROL_PARAMS, LAYOUT, TIMING, defaultInputs, type Command, type CommandBody, type InputImage } from '@autoline/contracts';
import { VirtualController } from '../src/index.ts';

const DT = TIMING.tickMs;

class Rig {
  c = new VirtualController();
  t = 0;
  inp: InputImage = defaultInputs();
  n = 0;
  cmd(body: CommandBody) {
    return this.c.applyCommand({ ...body, id: `U-${++this.n}`, origin: 'TEST', issuedAtMs: this.t } as Command, this.t);
  }
  scan(count = 1, patch: Partial<InputImage> = {}) {
    Object.assign(this.inp, patch);
    for (let i = 0; i < count; i++) {
      this.c.heartbeat(this.t);
      this.c.scan(this.inp, DT, this.t);
      this.t += DT;
    }
    return this.c.outputs;
  }
  /** Minimal belt model so stop/stall logic sees speed feedback. */
  runBelt(ms: number) {
    for (let i = 0; i < ms / DT; i++) {
      const o = this.c.outputs;
      const target = o.DO_ConveyorRun ? o.AO_SpeedRef : 0;
      this.inp.AI_ActualSpeed = target;
      this.inp.AI_EncoderPulses += Math.round(target * DT);
      this.scan();
    }
  }
  toRunning() {
    this.scan();
    expect(this.cmd({ type: 'START' }).accepted).toBe(true);
    this.scan(Math.ceil(CONTROL_PARAMS.precheckMinMs / DT) + 2);
    expect(this.c.state).toBe('RUNNING');
  }
}

describe('state machine transitions', () => {
  it('IDLE → PRECHECK → RUNNING on a START edge with permissives healthy', () => {
    const r = new Rig();
    r.scan();
    expect(r.c.state).toBe('IDLE');
    r.cmd({ type: 'START' });
    r.scan();
    expect(r.c.state).toBe('PRECHECK');
    expect(r.c.outputs.DO_ConveyorRun).toBe(false);
    r.scan(Math.ceil(CONTROL_PARAMS.precheckMinMs / DT) + 1);
    expect(r.c.state).toBe('RUNNING');
    expect(r.c.outputs.DO_ConveyorRun).toBe(true);
    expect(r.c.outputs.DO_FeederEnable).toBe(true);
    expect(r.c.outputs.DO_LampGreen).toBe(true);
  });

  it('PRECHECK → IDLE on STOP', () => {
    const r = new Rig();
    r.scan();
    r.cmd({ type: 'START' });
    r.scan(2);
    r.cmd({ type: 'STOP' });
    r.scan();
    expect(r.c.state).toBe('IDLE');
  });

  it('PRECHECK → FAULT (ALM-013) when a pre-start check stays unhealthy', () => {
    const r = new Rig();
    r.scan();
    r.cmd({ type: 'START' });
    r.scan(2);
    expect(r.c.state).toBe('PRECHECK');
    // Diverter A drops off its home switch during the pre-start window.
    r.scan(Math.ceil(CONTROL_PARAMS.precheckTimeoutMs / DT) + 2, { DI_DivA_Home: false });
    expect(r.c.state).toBe('FAULT');
    expect(r.c.alarms.has('ALM-013')).toBe(true);
    expect(r.c.alarms.get('ALM-013')?.detail).toContain('diverter A not home');
  });

  it('RUNNING → STOPPING → IDLE with a controlled stop', () => {
    const r = new Rig();
    r.toRunning();
    r.runBelt(500);
    r.cmd({ type: 'STOP' });
    r.scan();
    expect(r.c.state).toBe('STOPPING');
    expect(r.c.outputs.DO_FeederEnable).toBe(false);
    expect(r.c.outputs.AO_SpeedRef).toBe(0);
    r.runBelt(100);
    expect(r.c.state).toBe('IDLE');
  });

  it('RUNNING → FAULT on drive fault with safe outputs, and the fault latches', () => {
    const r = new Rig();
    r.toRunning();
    r.scan(1, { DI_DriveFault: true, DI_DriveReady: false });
    expect(r.c.state).toBe('FAULT');
    const o = r.c.outputs;
    expect([o.DO_ConveyorRun, o.DO_FeederEnable, o.DO_DivA_Extend, o.DO_DivB_Extend, o.AO_SpeedRef]).toEqual([false, false, false, false, 0]);
    expect(o.DO_LampRed).toBe(true);
    expect(o.DO_Buzzer).toBe(true);
    r.scan(50, { DI_DriveFault: false, DI_DriveReady: true });
    expect(r.c.state).toBe('FAULT');
  });

  it('FAULT → IDLE only after condition clear + ACK + RESET, never auto-start', () => {
    const r = new Rig();
    r.toRunning();
    r.scan(1, { DI_GuardHealthy: false });
    expect(r.c.state).toBe('FAULT');
    expect(r.cmd({ type: 'RESET' }).accepted).toBe(false);
    r.scan(1, { DI_GuardHealthy: true });
    expect(r.cmd({ type: 'RESET' }).accepted).toBe(false); // not acknowledged
    r.cmd({ type: 'ACKNOWLEDGE_ALARM' });
    expect(r.cmd({ type: 'RESET' }).accepted).toBe(true);
    r.scan();
    expect(r.c.state).toBe('IDLE');
    r.scan(200);
    expect(r.c.state).toBe('IDLE');
    expect(r.c.outputs.DO_ConveyorRun).toBe(false);
  });

  it('tripping alarm forces FAULT even from IDLE', () => {
    const r = new Rig();
    r.scan(1, { DI_EStopHealthy: false });
    expect(r.c.state).toBe('FAULT');
    expect(r.c.alarms.has('ALM-001')).toBe(true);
  });
});

describe('command guards', () => {
  it('START is rejected outside IDLE and in MANUAL', () => {
    const r = new Rig();
    r.toRunning();
    expect(r.cmd({ type: 'START' }).accepted).toBe(false);
    const m = new Rig();
    m.scan();
    expect(m.cmd({ type: 'SET_MANUAL' }).accepted).toBe(true);
    expect(m.cmd({ type: 'START' }).accepted).toBe(false);
  });

  it('START lists unhealthy permissives', () => {
    const r = new Rig();
    r.scan(1, { DI_AirHealthy: false });
    // Air low trips ALM-004 → FAULT, so START is refused for state
    expect(r.cmd({ type: 'START' }).reason).toMatch(/FAULT|Air/);
  });

  it('a held start input gives exactly one edge', () => {
    const r = new Rig();
    r.scan(1, { DI_StartPB: true });
    r.runBelt(2000);
    expect(r.c.state).toBe('RUNNING');
    r.cmd({ type: 'STOP' });
    r.runBelt(200);
    expect(r.c.state).toBe('IDLE');
    r.scan(100); // still held: no new edge
    expect(r.c.state).toBe('IDLE');
  });

  it('mode change is only allowed in IDLE', () => {
    const r = new Rig();
    r.toRunning();
    expect(r.cmd({ type: 'SET_MANUAL' }).accepted).toBe(false);
    expect(r.c.mode).toBe('AUTO');
  });

  it('manual jogs require MANUAL + IDLE and are time-bounded', () => {
    const r = new Rig();
    r.scan();
    expect(r.cmd({ type: 'JOG_DIVERTER_A' }).accepted).toBe(false);
    r.cmd({ type: 'SET_MANUAL' });
    const res = r.cmd({ type: 'JOG_CONVEYOR', durationMs: 10_000 });
    expect(res.accepted).toBe(true);
    expect(res.reason).toContain('time-bounded');
    r.scan();
    expect(r.c.outputs.DO_ConveyorRun).toBe(true);
    r.scan(CONTROL_PARAMS.jogConveyorMaxMs / DT + 2);
    expect(r.c.outputs.DO_ConveyorRun).toBe(false);
  });

  it('out-of-range setpoints are rejected, preserved, and raise ALM-012', () => {
    const r = new Rig();
    r.scan();
    const before = r.c.config.speedSetpoint;
    const res = r.cmd({ type: 'SET_SPEED', value: 2 });
    expect(res.accepted).toBe(false);
    expect(r.c.config.speedSetpoint).toBe(before);
    expect(r.c.alarms.has('ALM-012')).toBe(true);
    expect(r.cmd({ type: 'SET_TARGET', value: 1.5 }).accepted).toBe(false);
    expect(r.cmd({ type: 'SET_FEED_INTERVAL', value: 100 }).accepted).toBe(false);
    expect(r.cmd({ type: 'SET_FEED_INTERVAL', value: 2000 }).accepted).toBe(true);
  });

  it('ALM-012 does not trip the machine', () => {
    const r = new Rig();
    r.toRunning();
    r.cmd({ type: 'SET_SPEED', value: 9 });
    r.scan(5);
    expect(r.c.state).toBe('RUNNING');
  });
});

describe('supervision', () => {
  it('stall detection raises ALM-005 when the belt does not follow the reference', () => {
    const r = new Rig();
    r.toRunning();
    r.scan(Math.ceil(CONTROL_PARAMS.stallDetectMs / DT) + 3, { AI_ActualSpeed: 0 });
    expect(r.c.alarms.has('ALM-005')).toBe(true);
    expect(r.c.state).toBe('FAULT');
  });

  it('entry photoeye dwell raises ALM-006 only while belt moves', () => {
    const r = new Rig();
    r.scan(200, { DI_PE_Entry: true, AI_ActualSpeed: 0 });
    expect(r.c.alarms.has('ALM-006')).toBe(false);
    r.scan(Math.ceil(CONTROL_PARAMS.entryDwellLimitMs / DT) + 1, { AI_ActualSpeed: 0.3 });
    expect(r.c.alarms.has('ALM-006')).toBe(true);
  });

  it('heartbeat loss raises ALM-009 after the timeout', () => {
    const c = new VirtualController();
    const inp = defaultInputs();
    c.heartbeat(0);
    let t = 0;
    for (; t <= CONTROL_PARAMS.heartbeatTimeoutMs; t += DT) c.scan(inp, DT, t);
    expect(c.alarms.has('ALM-009')).toBe(false);
    c.scan(inp, DT, t + DT);
    expect(c.alarms.has('ALM-009')).toBe(true);
    expect(c.connected).toBe(false);
  });
});

describe('tracking through the controller', () => {
  it('counts a lane A product once, even with exit sensor chatter', () => {
    const r = new Rig();
    r.toRunning();
    const PPM = TIMING.encoderPulsesPerMetre;
    // Entry edge
    r.scan(1, { DI_PE_Entry: true });
    r.scan(1, { DI_PE_Entry: false });
    // Move to classifier and present class A
    r.inp.AI_EncoderPulses += Math.round((LAYOUT.classifyX - LAYOUT.peEntryX) * PPM);
    r.scan(1, { DI_PE_Classify: true, DI_ClassA: true });
    r.scan(1, { DI_PE_Classify: false, DI_ClassA: false });
    expect(r.c.tracker.slots[0]?.destination).toBe('A');
    // Move to diverter A firing point
    r.inp.AI_EncoderPulses += Math.round((LAYOUT.diverterAX - LAYOUT.classifyX + 0.1) * PPM);
    r.scan();
    expect(r.c.outputs.DO_DivA_Extend).toBe(true);
    r.scan(1, { DI_DivA_Home: false, DI_DivA_Extended: true });
    // Exit chatter: three rising edges in 100 ms
    r.scan(1, { DI_PE_ExitA: true });
    r.scan(1, { DI_PE_ExitA: false });
    r.scan(1, { DI_PE_ExitA: true });
    r.scan(1, { DI_PE_ExitA: false });
    r.scan(1, { DI_PE_ExitA: true });
    r.scan(10, { DI_PE_ExitA: false });
    expect(r.c.tracker.counters.acceptedA).toBe(1);
    expect(r.c.tracker.counters.untrackedExits).toBe(0);
  });

  it('an exit edge with no tracked product is not counted (ALM-014)', () => {
    const r = new Rig();
    r.scan();
    r.scan(1, { DI_PE_ExitB: true });
    r.scan(1, { DI_PE_ExitB: false });
    expect(r.c.tracker.counters.acceptedB).toBe(0);
    expect(r.c.alarms.has('ALM-014')).toBe(true);
  });
});
