/**
 * Virtual FAT runner (spec §14). Each scenario builds its own seeded
 * Simulation, drives it with commands and records assertions. A scenario
 * is PASS only if every assertion passed. Results are labelled VIRTUAL:
 * they are not live-equipment FAT or SAT evidence.
 */
import { csvEscape, type CommandBody, type MachineConfig, type MachineState, type SimSnapshot } from '@autoline/contracts';
import type { ClassMix } from '@autoline/mechanics';
import { fnv1a } from './hash.ts';
import { Simulation } from './simulation.ts';

export type FatStatus = 'PASS' | 'FAIL' | 'ERROR' | 'NOT_RUN';

export interface FatAssertion {
  label: string;
  pass: boolean;
  detail: string;
}

export interface FatResult {
  id: string;
  title: string;
  requirement: string;
  expected: string;
  actual: string;
  status: FatStatus;
  assertions: FatAssertion[];
  stateSequence: string[];
  simDurationMs: number;
  seed: number;
  traceHash: string;
  evidenceId: string;
  scope: 'VIRTUAL_SIMULATION_ONLY';
}

export interface FatScenario {
  id: string;
  title: string;
  requirement: string;
  precondition: string;
  steps: string[];
  expected: string;
  run: (ctx: FatContext) => void;
}

export class FatContext {
  readonly sim: Simulation;
  readonly assertions: FatAssertion[] = [];
  readonly notes: string[] = [];

  constructor(seed: number, config?: Partial<MachineConfig>, classMix?: ClassMix) {
    this.sim = new Simulation({ seed, ...(config ? { config } : {}), ...(classMix ? { classMix } : {}) });
  }

  get s(): SimSnapshot {
    return this.sim.snapshot();
  }

  get state(): MachineState {
    return this.sim.controller.state;
  }

  cmd(body: CommandBody) {
    return this.sim.submit(body, 'FAT');
  }

  runFor(ms: number): void {
    this.sim.runFor(ms);
  }

  until(pred: (s: Simulation) => boolean, timeoutMs: number): boolean {
    return this.sim.runUntil(pred, timeoutMs);
  }

  untilState(state: MachineState, timeoutMs: number): boolean {
    return this.sim.runUntil((s) => s.controller.state === state, timeoutMs);
  }

  expect(label: string, pass: boolean, detail = ''): boolean {
    this.assertions.push({ label, pass, detail });
    return pass;
  }

  note(text: string): void {
    this.notes.push(text);
  }

  transitions(): Array<{ from: string; to: string; tMs: number }> {
    return this.sim.trace
      .filter((e) => e.kind === 'STATE' && e.data && 'from' in e.data)
      .map((e) => ({ from: String(e.data!.from), to: String(e.data!.to), tMs: e.tMs }));
  }

  stateSequence(): string[] {
    const t = this.transitions();
    return t.length ? [t[0]!.from, ...t.map((x) => x.to)] : [this.state];
  }

  safeOutputsNow(): boolean {
    const o = this.sim.snapshot().outputs;
    return !o.DO_ConveyorRun && !o.DO_FeederEnable && !o.DO_DivA_Extend && !o.DO_DivB_Extend && o.AO_SpeedRef === 0;
  }
}

const ONLY_A: ClassMix = { A: 1, B: 0, UNKNOWN: 0 };
const ONLY_B: ClassMix = { A: 0, B: 1, UNKNOWN: 0 };
const ONLY_UNKNOWN: ClassMix = { A: 0, B: 0, UNKNOWN: 1 };

function startRunning(c: FatContext): boolean {
  c.cmd({ type: 'START' });
  return c.untilState('RUNNING', 4000);
}

function singleProductSort(c: FatContext, lane: 'A' | 'B' | 'REJECT'): void {
  c.expect('Machine reaches RUNNING', startRunning(c));
  const done = c.until((s) => {
    const k = s.controller.tracker.counters;
    return k.acceptedA + k.acceptedB + k.rejected >= 1 && s.controller.state === 'IDLE';
  }, 40_000);
  c.runFor(2000);
  const k = c.s.counters;
  const bins = c.s.plant.bins;
  c.expect('Batch of 1 completes and machine returns to IDLE', done, `state ${c.state}`);
  c.expect('Entry registered exactly one product', k.entered === 1, `entered=${k.entered}`);
  c.expect(`Exactly one ${lane} confirmation`, (lane === 'A' ? k.acceptedA : lane === 'B' ? k.acceptedB : k.rejected) === 1, JSON.stringify(k));
  c.expect('No other destination counted', k.acceptedA + k.acceptedB + k.rejected === 1, JSON.stringify(k));
  c.expect(`Product physically in bin ${lane}`, bins[lane] === 1, JSON.stringify(bins));
  c.expect('No untracked exits / duplicate counts', k.untrackedExits === 0);
  const countEvents = c.sim.trace.filter((e) => e.kind === 'COUNT').length;
  c.expect('Exactly one COUNT event in trace', countEvents === 1, `COUNT events=${countEvents}`);
}

export const FAT_SCENARIOS: readonly FatScenario[] = [
  {
    id: 'FAT-01',
    title: 'Healthy start',
    requirement: 'FR-002',
    precondition: 'IDLE, AUTO, all permissives healthy',
    steps: ['Press START once'],
    expected: 'PRECHECK then RUNNING; feeder and conveyor enabled',
    run: (c) => {
      c.expect('Initial state IDLE', c.state === 'IDLE');
      const r = c.cmd({ type: 'START' });
      c.expect('START accepted', r.accepted, r.reason ?? '');
      c.runFor(40);
      c.expect('Enters PRECHECK', c.state === 'PRECHECK', c.state);
      c.expect('Reaches RUNNING within 3 s', c.untilState('RUNNING', 3000));
      c.runFor(40);
      const o = c.s.outputs;
      c.expect('DO_ConveyorRun TRUE', o.DO_ConveyorRun);
      c.expect('DO_FeederEnable TRUE', o.DO_FeederEnable);
      c.expect('AO_SpeedRef = setpoint', o.AO_SpeedRef === c.s.config.speedSetpoint, `${o.AO_SpeedRef}`);
      c.expect('Green beacon on', o.DO_LampGreen);
      c.runFor(2000);
      c.expect('Belt speed feedback ramps up', c.s.inputs.AI_ActualSpeed > 0.3, `${c.s.inputs.AI_ActualSpeed} m/s`);
    },
  },
  {
    id: 'FAT-02',
    title: 'Normal stop',
    requirement: 'FR-003',
    precondition: 'RUNNING with products in flight',
    steps: ['START', 'Run 8 s', 'Press STOP'],
    expected: 'Feeder disables, simulated controlled stop, returns IDLE',
    run: (c) => {
      c.expect('Running', startRunning(c));
      c.runFor(8000);
      c.cmd({ type: 'STOP' });
      c.runFor(20);
      c.expect('Enters STOPPING', c.state === 'STOPPING', c.state);
      c.expect('Feeder disabled immediately', !c.s.outputs.DO_FeederEnable);
      c.expect('Speed reference ramps to zero', c.s.outputs.AO_SpeedRef === 0);
      c.expect('Returns to IDLE within 3 s', c.untilState('IDLE', 3000));
      c.expect('Belt at standstill', c.s.inputs.AI_ActualSpeed === 0, `${c.s.inputs.AI_ActualSpeed}`);
      c.runFor(3000);
      c.expect('Stays IDLE (no restart)', c.state === 'IDLE');
    },
  },
  {
    id: 'FAT-03',
    title: 'Class A sorting',
    requirement: 'FR-007, FR-008, FR-009',
    precondition: 'Batch target 1, feeder producing class A',
    steps: ['START', 'Wait for batch complete'],
    expected: 'One confirmed A and zero duplicate counts',
    run: (c) => singleProductSort(c, 'A'),
  },
  {
    id: 'FAT-04',
    title: 'Class B sorting',
    requirement: 'FR-007, FR-008, FR-009',
    precondition: 'Batch target 1, feeder producing class B',
    steps: ['START', 'Wait for batch complete'],
    expected: 'One confirmed B and zero duplicate counts',
    run: (c) => singleProductSort(c, 'B'),
  },
  {
    id: 'FAT-05',
    title: 'Unknown class',
    requirement: 'FR-010',
    precondition: 'Batch target 1, feeder producing unclassifiable product',
    steps: ['START', 'Wait for batch complete'],
    expected: 'Reject count increments once',
    run: (c) => singleProductSort(c, 'REJECT'),
  },
  {
    id: 'FAT-06',
    title: '100 seeded items',
    requirement: 'FR-006, FR-009, NFR-001',
    precondition: 'Seed 4242, target 100, 0.6 m/s, 1.2 s feed interval',
    steps: ['START', 'Run until batch complete and IDLE'],
    expected: 'Count tally consistent; no duplicate exits',
    run: (c) => {
      c.expect('Running', startRunning(c));
      const done = c.until((s) => s.controller.state === 'IDLE' && s.controller.stopReason === 'BATCH_COMPLETE', 400_000);
      c.runFor(2000);
      const k = c.s.counters;
      const spawned = c.sim.trace.filter((e) => e.kind === 'PLANT' && e.data && 'cls' in e.data);
      const truth = { A: 0, B: 0, OTHER: 0 };
      for (const e of spawned) {
        const cls = e.data!.cls;
        if (cls === 'A') truth.A++;
        else if (cls === 'B') truth.B++;
        else truth.OTHER++;
      }
      const ids = new Set(spawned.map((e) => String(e.data!.product)));
      c.expect('Batch completes', done, `state=${c.state} t=${c.sim.timeMs} ms`);
      c.expect('100 products released with unique IDs', spawned.length === 100 && ids.size === 100, `released=${spawned.length}, unique=${ids.size}`);
      c.expect('100 entries registered', k.entered === 100, `entered=${k.entered}`);
      c.expect('A + B + Reject = 100', k.acceptedA + k.acceptedB + k.rejected === 100, JSON.stringify(k));
      c.expect('Accepted A equals true class A', k.acceptedA === truth.A, `A ${k.acceptedA} vs truth ${truth.A}`);
      c.expect('Accepted B equals true class B', k.acceptedB === truth.B, `B ${k.acceptedB} vs truth ${truth.B}`);
      c.expect('Rejects equal unknown products', k.rejected === truth.OTHER, `rej ${k.rejected} vs truth ${truth.OTHER}`);
      const b = c.s.plant.bins;
      c.expect('Bins match counters (physical = logical)', b.A === k.acceptedA && b.B === k.acceptedB && b.REJECT === k.rejected, JSON.stringify(b));
      c.expect('No untracked exits or missed diverts', k.untrackedExits === 0 && k.missedDiverts === 0, JSON.stringify(k));
      c.expect('No alarms raised', c.sim.trace.every((e) => e.kind !== 'ALARM'), '');
      c.note(`Truth A/B/other = ${truth.A}/${truth.B}/${truth.OTHER}`);
    },
  },
  {
    id: 'FAT-07',
    title: 'Conveyor jam',
    requirement: 'FR-004, FR-014',
    precondition: 'RUNNING with products on belt',
    steps: ['START', 'Run 6 s', 'Inject JAM', 'Observe', 'Clear jam, ACK, RESET', 'Wait 4 s'],
    expected: 'Fault ALM-005 and outputs disabled; no automatic restart',
    run: (c) => {
      c.expect('Running', startRunning(c));
      c.runFor(6000);
      c.cmd({ type: 'INJECT_FAULT', fault: 'JAM' });
      c.expect('FAULT within 3 s', c.untilState('FAULT', 3000), c.state);
      c.expect('ALM-005 raised', c.s.activeAlarmIds.includes('ALM-005'), c.s.activeAlarmIds.join(','));
      c.expect('Simulated outputs at safe defaults', c.safeOutputsNow());
      c.expect('Red beacon on', c.s.outputs.DO_LampRed);
      c.runFor(1500);
      c.expect('Jam cleared at standstill', c.cmd({ type: 'CLEAR_FAULT', fault: 'JAM' }).accepted);
      c.cmd({ type: 'ACKNOWLEDGE_ALARM' });
      const r = c.cmd({ type: 'RESET' });
      c.expect('RESET accepted', r.accepted, r.reason ?? '');
      c.runFor(100);
      c.expect('Returns to IDLE', c.state === 'IDLE', c.state);
      c.expect('Tracking purged on reset', c.s.tracking.length === 0, `${c.s.tracking.length} slots`);
      c.runFor(4000);
      c.expect('No automatic restart', c.state === 'IDLE' && !c.s.outputs.DO_ConveyorRun);
    },
  },
  {
    id: 'FAT-08',
    title: 'Drive fault',
    requirement: 'FR-004, FR-005',
    precondition: 'RUNNING',
    steps: ['START', 'Run 4 s', 'Inject DRIVE_FAULT', 'Clear drive fault (no reset)'],
    expected: 'ALM-003, outputs disabled, latched',
    run: (c) => {
      c.expect('Running', startRunning(c));
      c.runFor(4000);
      c.cmd({ type: 'INJECT_FAULT', fault: 'DRIVE_FAULT' });
      c.runFor(40);
      c.expect('FAULT within 2 scans', c.state === 'FAULT', c.state);
      c.expect('ALM-003 raised', c.s.activeAlarmIds.includes('ALM-003'));
      c.expect('All motion outputs FALSE / 0', c.safeOutputsNow());
      c.expect('Buzzer on while unacknowledged', c.s.outputs.DO_Buzzer);
      c.cmd({ type: 'CLEAR_FAULT', fault: 'DRIVE_FAULT' });
      c.runFor(2000);
      c.expect('Fault remains latched after root cause clears', c.state === 'FAULT');
      c.cmd({ type: 'ACKNOWLEDGE_ALARM' });
      c.runFor(40);
      c.expect('Buzzer silenced by ACK', !c.s.outputs.DO_Buzzer);
      c.expect('Still FAULT after ACK alone', c.state === 'FAULT');
    },
  },
  {
    id: 'FAT-09',
    title: 'Low air',
    requirement: 'FR-014',
    precondition: 'RUNNING',
    steps: ['START', 'Run 4 s', 'Inject LOW_AIR'],
    expected: 'ALM-004, outputs disabled, belt stops',
    run: (c) => {
      c.expect('Running', startRunning(c));
      c.runFor(4000);
      c.cmd({ type: 'INJECT_FAULT', fault: 'LOW_AIR' });
      c.runFor(40);
      c.expect('FAULT', c.state === 'FAULT', c.state);
      c.expect('ALM-004 raised', c.s.activeAlarmIds.includes('ALM-004'));
      c.expect('Safe simulated outputs', c.safeOutputsNow());
      c.runFor(1500);
      c.expect('Belt at standstill within 1.5 s', c.s.inputs.AI_ActualSpeed === 0, `${c.s.inputs.AI_ActualSpeed}`);
    },
  },
  {
    id: 'FAT-10',
    title: 'Guard interrupted',
    requirement: 'FR-004, FR-005',
    precondition: 'RUNNING',
    steps: ['Open guard', 'RESET (guard open)', 'Close guard', 'RESET (unacked)', 'ACK + RESET', 'Wait', 'START'],
    expected: 'ALM-002, deliberate reset and restart required',
    run: (c) => {
      c.expect('Running', startRunning(c));
      c.runFor(3000);
      c.cmd({ type: 'INJECT_FAULT', fault: 'GUARD_OPEN' });
      c.runFor(40);
      c.expect('FAULT with ALM-002', c.state === 'FAULT' && c.s.activeAlarmIds.includes('ALM-002'));
      c.expect('Drive ready dropped (STO model)', !c.s.inputs.DI_DriveReady);
      c.expect('RESET refused while guard open', !c.cmd({ type: 'RESET' }).accepted);
      c.cmd({ type: 'CLEAR_FAULT', fault: 'GUARD_OPEN' });
      c.runFor(40);
      c.expect('RESET refused before ACK', !c.cmd({ type: 'RESET' }).accepted);
      c.cmd({ type: 'ACKNOWLEDGE_ALARM' });
      c.expect('RESET accepted after ACK', c.cmd({ type: 'RESET' }).accepted);
      c.runFor(40);
      c.expect('IDLE after reset', c.state === 'IDLE', c.state);
      c.runFor(5000);
      c.expect('Reset alone does not restart', c.state === 'IDLE');
      c.expect('Explicit START restarts', startRunning(c));
    },
  },
  {
    id: 'FAT-11',
    title: 'Photoeye stuck',
    requirement: 'FR-014',
    precondition: 'RUNNING',
    steps: ['START', 'Inject STUCK_ENTRY_SENSOR', 'Observe at 2.0 s and up to 4 s'],
    expected: 'ALM-006 after dwell threshold (2.5 s)',
    run: (c) => {
      c.expect('Running', startRunning(c));
      c.runFor(1000);
      c.cmd({ type: 'INJECT_FAULT', fault: 'STUCK_ENTRY_SENSOR' });
      const t0 = c.sim.timeMs;
      c.runFor(2000);
      c.expect('No ALM-006 before dwell limit', !c.s.activeAlarmIds.includes('ALM-006') && c.state === 'RUNNING');
      c.expect('ALM-006 raised', c.until((s) => s.controller.alarms.has('ALM-006'), 2000));
      const dt = c.sim.timeMs - t0;
      c.expect('Raised at ≥ 2.5 s dwell', dt >= 2500 && dt <= 2700, `${dt} ms`);
      c.runFor(40);
      c.expect('Machine in FAULT', c.state === 'FAULT');
    },
  },
  {
    id: 'FAT-12',
    title: 'Diverter timeout',
    requirement: 'FR-014',
    precondition: 'RUNNING, class A stream, cylinder A stuck',
    steps: ['START', 'Inject DIVERTER_A_TIMEOUT', 'Wait for first A product at diverter'],
    expected: 'ALM-007 with correct actuator',
    run: (c) => {
      c.expect('Running', startRunning(c));
      c.cmd({ type: 'INJECT_FAULT', fault: 'DIVERTER_A_TIMEOUT' });
      c.expect('FAULT within 20 s', c.untilState('FAULT', 20_000));
      const a = c.s.alarms.find((x) => x.id === 'ALM-007');
      c.expect('ALM-007 raised', a !== undefined);
      c.expect('Detail names diverter A', a?.detail.includes('Diverter A') ?? false, a?.detail ?? '');
      c.expect('Detail does not blame diverter B', !(a?.detail.includes('Diverter B') ?? true));
      c.expect('Safe outputs', c.safeOutputsNow());
    },
  },
  {
    id: 'FAT-13',
    title: 'Bridge heartbeat stale',
    requirement: 'FR-014, NFR-005',
    precondition: 'RUNNING',
    steps: ['START', 'Inject BRIDGE_TIMEOUT', 'Wait > 1 s', 'Restore, ACK, RESET'],
    expected: 'Disconnected and simulated safe defaults',
    run: (c) => {
      c.expect('Running', startRunning(c));
      c.runFor(3000);
      c.cmd({ type: 'INJECT_FAULT', fault: 'BRIDGE_TIMEOUT' });
      c.runFor(500);
      c.expect('Link still within heartbeat tolerance at 0.5 s', c.s.connection.connected && c.state === 'RUNNING');
      c.expect('ALM-009 raised within 1.2 s', c.until((s) => s.controller.alarms.has('ALM-009'), 1200));
      c.runFor(40);
      c.expect('Connection reported DISCONNECTED', !c.s.connection.connected);
      c.expect('Machine FAULT', c.state === 'FAULT');
      c.runFor(2000);
      c.expect('Plant received safe defaults (belt stopped)', c.s.inputs.AI_ActualSpeed === 0);
      c.cmd({ type: 'CLEAR_FAULT', fault: 'BRIDGE_TIMEOUT' });
      c.runFor(100);
      c.expect('Reconnected', c.s.connection.connected);
      c.cmd({ type: 'ACKNOWLEDGE_ALARM' });
      c.cmd({ type: 'RESET' });
      c.runFor(3000);
      c.expect('Manual restart required (IDLE)', c.state === 'IDLE');
    },
  },
  {
    id: 'FAT-14',
    title: 'Held START / double click',
    requirement: 'FR-002',
    precondition: 'IDLE',
    steps: ['Two START commands in the same scan', 'STOP', 'Hold START pushbutton 5 s'],
    expected: 'One transition only',
    run: (c) => {
      const r1 = c.cmd({ type: 'START' });
      const r2 = c.cmd({ type: 'START' });
      c.runFor(20);
      const r3 = c.cmd({ type: 'START' });
      c.expect('First START accepted', r1.accepted);
      c.expect('Double click in the same scan yields one edge', c.transitions().filter((t) => t.to === 'PRECHECK').length === 1, `r2 accepted=${r2.accepted}`);
      c.expect('START during PRECHECK rejected', !r3.accepted, r3.reason ?? '');
      c.untilState('RUNNING', 3000);
      c.cmd({ type: 'STOP' });
      c.untilState('IDLE', 4000);
      const before = c.transitions().filter((t) => t.to === 'PRECHECK').length;
      c.cmd({ type: 'HOLD_PUSHBUTTON', button: 'START', durationMs: 5000 });
      c.runFor(6000);
      const after = c.transitions().filter((t) => t.to === 'PRECHECK').length;
      c.expect('Held pushbutton produces exactly one start transition', after - before === 1, `${after - before}`);
      c.expect('Machine RUNNING once', c.state === 'RUNNING');
    },
  },
  {
    id: 'FAT-15',
    title: 'Recovery',
    requirement: 'FR-005',
    precondition: 'FAULT (drive) with START pushbutton held',
    steps: ['START', 'Inject+clear DRIVE_FAULT', 'Hold START PB', 'ACK, RESET', 'Wait', 'Release; press START'],
    expected: 'Reset returns to IDLE, never auto restart',
    run: (c) => {
      c.expect('Running', startRunning(c));
      c.cmd({ type: 'INJECT_FAULT', fault: 'DRIVE_FAULT' });
      c.runFor(1500);
      c.cmd({ type: 'CLEAR_FAULT', fault: 'DRIVE_FAULT' });
      c.cmd({ type: 'HOLD_PUSHBUTTON', button: 'START', durationMs: 4000 });
      c.runFor(200);
      c.cmd({ type: 'ACKNOWLEDGE_ALARM' });
      const r = c.cmd({ type: 'RESET' });
      c.expect('RESET accepted', r.accepted, r.reason ?? '');
      c.runFor(40);
      c.expect('IDLE after RESET', c.state === 'IDLE', c.state);
      c.runFor(4500);
      c.expect('Held START through reset does not restart', c.state === 'IDLE');
      c.expect('Fresh START edge required and works', startRunning(c));
    },
  },
  {
    id: 'FAT-16',
    title: 'Seeded replay',
    requirement: 'FR-016, NFR-001',
    precondition: 'Seed 1601 scripted session with a fault',
    steps: ['Run session twice with same seed', 'Replay exported trace', 'Run with another seed'],
    expected: 'Identical logical trace',
    run: (c) => {
      const session = (seed: number): Simulation => {
        const s = new Simulation({ seed });
        s.submit({ type: 'START' }, 'SCENARIO');
        s.runFor(25_000);
        s.submit({ type: 'INJECT_FAULT', fault: 'JAM' }, 'SCENARIO');
        s.runFor(4000);
        s.submit({ type: 'CLEAR_FAULT', fault: 'JAM' }, 'SCENARIO');
        s.submit({ type: 'ACKNOWLEDGE_ALARM' }, 'SCENARIO');
        s.submit({ type: 'RESET' }, 'SCENARIO');
        s.submit({ type: 'START' }, 'SCENARIO');
        s.runFor(15_000);
        return s;
      };
      const a = session(1601);
      const b = session(1601);
      const replay = Simulation.replay(a.exportTrace());
      const other = session(1602);
      c.expect('Run 1 and run 2 logical hashes equal', a.logicalHash === b.logicalHash, `${a.logicalHash} / ${b.logicalHash}`);
      c.expect('Counters identical', JSON.stringify(a.snapshot().counters) === JSON.stringify(b.snapshot().counters));
      c.expect('Replay from exported trace reproduces hash', replay.logicalHash === a.logicalHash, `${replay.logicalHash}`);
      c.expect('Different seed gives a different trace (sanity)', other.logicalHash !== a.logicalHash, other.logicalHash);
      c.note(`Logical hash ${a.logicalHash}, counters ${JSON.stringify(a.snapshot().counters)}`);
    },
  },
  {
    id: 'FAT-17',
    title: 'Manual jog in AUTO',
    requirement: 'FR-001, FR-023',
    precondition: 'IDLE, AUTO',
    steps: ['JOG_DIVERTER_A in AUTO', 'Switch to MANUAL', 'JOG_DIVERTER_A'],
    expected: 'Rejected without action',
    run: (c) => {
      const r = c.cmd({ type: 'JOG_DIVERTER_A' });
      c.runFor(1000);
      c.expect('Jog rejected in AUTO', !r.accepted, r.reason ?? '');
      c.expect('No actuator movement', c.s.plant.cylA === 0 && !c.s.outputs.DO_DivA_Extend);
      c.expect('Conveyor jog rejected in AUTO', !c.cmd({ type: 'JOG_CONVEYOR', durationMs: 1000 }).accepted);
      c.expect('Switch to MANUAL in IDLE accepted', c.cmd({ type: 'SET_MANUAL' }).accepted);
      c.expect('START rejected in MANUAL', !c.cmd({ type: 'START' }).accepted);
      const ok = c.cmd({ type: 'JOG_DIVERTER_A' });
      c.runFor(300);
      c.expect('Jog accepted in MANUAL (positive control)', ok.accepted && c.s.plant.cylA > 0.9, `cylA=${c.s.plant.cylA.toFixed(2)}`);
      c.runFor(1500);
      c.expect('Jog is time-bounded (cylinder home)', c.s.plant.cylA === 0);
    },
  },
  {
    id: 'FAT-18',
    title: 'Invalid speed',
    requirement: 'FR-022, ALM-012',
    precondition: 'RUNNING',
    steps: ['SET_SPEED 5.0', 'SET_SPEED -1', 'SET_SPEED 0.6'],
    expected: 'Rejected with operator explanation; no state change',
    run: (c) => {
      c.expect('Running', startRunning(c));
      const before = c.s.config.speedSetpoint;
      const r = c.cmd({ type: 'SET_SPEED', value: 5 });
      c.expect('5.0 m/s rejected', !r.accepted);
      c.expect('Explanation names permitted range', (r.reason ?? '').includes('0.1–0.8'), r.reason ?? '');
      c.expect('Setpoint preserved', c.s.config.speedSetpoint === before);
      c.expect('ALM-012 warning raised', c.s.activeAlarmIds.includes('ALM-012'));
      c.expect('-1 m/s rejected', !c.cmd({ type: 'SET_SPEED', value: -1 }).accepted);
      const raw = c.sim.submitRaw({ id: 'X', type: 'SET_SPEED', value: 'fast', origin: 'FAT', issuedAtMs: 0 });
      c.expect('Malformed payload rejected by schema', !raw.accepted && raw.type === 'INVALID', raw.reason ?? '');
      c.runFor(200);
      c.expect('Machine still RUNNING (no state change)', c.state === 'RUNNING');
      c.expect('Valid change accepted', c.cmd({ type: 'SET_SPEED', value: 0.6 }).accepted && c.s.config.speedSetpoint === 0.6);
    },
  },
];

const FAT_SETUP: Record<string, { seed: number; config?: Partial<MachineConfig>; mix?: ClassMix }> = {
  'FAT-03': { seed: 303, config: { targetCount: 1 }, mix: ONLY_A },
  'FAT-04': { seed: 404, config: { targetCount: 1 }, mix: ONLY_B },
  'FAT-05': { seed: 505, config: { targetCount: 1 }, mix: ONLY_UNKNOWN },
  'FAT-06': { seed: 4242, config: { targetCount: 100, speedSetpoint: 0.6, feedIntervalMs: 1200 } },
  'FAT-12': { seed: 1212, mix: ONLY_A },
};

export function runFatScenario(scn: FatScenario): FatResult {
  const setup = FAT_SETUP[scn.id] ?? { seed: Number.parseInt(scn.id.slice(4), 10) * 101 };
  const ctx = new FatContext(setup.seed, setup.config, setup.mix);
  let error: string | null = null;
  try {
    scn.run(ctx);
  } catch (e) {
    error = e instanceof Error ? e.message : String(e);
  }
  const failed = ctx.assertions.filter((a) => !a.pass);
  const status: FatStatus = error ? 'ERROR' : ctx.assertions.length > 0 && failed.length === 0 ? 'PASS' : 'FAIL';
  const traceHash = ctx.sim.logicalHash;
  const actualParts = [
    `${ctx.assertions.length - failed.length}/${ctx.assertions.length} assertions passed`,
    `final state ${ctx.state}`,
    `alarms [${ctx.s.activeAlarmIds.join(', ') || 'none'}]`,
  ];
  if (failed.length) actualParts.push(`failed: ${failed.map((f) => f.label).join('; ')}`);
  if (error) actualParts.push(`error: ${error}`);
  if (ctx.notes.length) actualParts.push(ctx.notes.join('; '));
  const evidence = fnv1a(`${scn.id}|${traceHash}|${ctx.assertions.map((a) => (a.pass ? 1 : 0)).join('')}`);
  return {
    id: scn.id,
    title: scn.title,
    requirement: scn.requirement,
    expected: scn.expected,
    actual: actualParts.join(' · '),
    status,
    assertions: ctx.assertions,
    stateSequence: ctx.stateSequence(),
    simDurationMs: ctx.sim.timeMs,
    seed: setup.seed,
    traceHash,
    evidenceId: `EV-${scn.id}-${evidence}`,
    scope: 'VIRTUAL_SIMULATION_ONLY',
  };
}

export function runAllFat(): FatResult[] {
  return FAT_SCENARIOS.map(runFatScenario);
}

export function fatResultsToCsv(results: readonly FatResult[], executedAtIso: string): string {
  const header = 'test_id,scenario,requirement,expected_result,actual_result,status,evidence_ref,seed,sim_duration_ms,state_sequence,scope,executed_at';
  const rows = results.map((r) =>
    [
      r.id,
      csvEscape(r.title),
      csvEscape(r.requirement),
      csvEscape(r.expected),
      csvEscape(r.actual),
      r.status,
      r.evidenceId,
      String(r.seed),
      String(r.simDurationMs),
      csvEscape(r.stateSequence.join(' > ')),
      r.scope,
      executedAtIso,
    ].join(','),
  );
  return [header, ...rows].join('\n') + '\n';
}

export function fatReportJson(results: readonly FatResult[], executedAtIso: string, build: string) {
  return {
    report: 'AutoLine 360 — Virtual FAT report',
    scope: 'VIRTUAL SIMULATION ONLY. Not a live-equipment FAT or SAT. PLC_RUNTIME_VALIDATION=NOT_VERIFIED',
    executedAt: executedAtIso,
    build,
    summary: {
      total: results.length,
      pass: results.filter((r) => r.status === 'PASS').length,
      fail: results.filter((r) => r.status === 'FAIL').length,
      error: results.filter((r) => r.status === 'ERROR').length,
    },
    results,
  };
}
