/**
 * Virtual FAT runner. Each scenario builds its own seeded Simulation,
 * drives it with commands and records assertions. A scenario is PASS only
 * if every assertion passed. Results are labelled VIRTUAL: they are not
 * live-equipment FAT or SAT evidence and say nothing about a real PLC.
 */
import {
  HEAD_LIST,
  RECIPES,
  csvEscape,
  nominalNetG,
  tagN,
  type CommandBody,
  type CommandResult,
  type PackMLState,
  type RecipeId,
  type Setpoints,
  type SimSnapshot,
} from '@autoline/contracts';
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
  seed: number;
  setpoints?: Partial<Setpoints>;
  run: (ctx: FatContext) => void;
}

export class FatContext {
  readonly sim: Simulation;
  readonly assertions: FatAssertion[] = [];
  readonly notes: string[] = [];

  constructor(seed: number, setpoints?: Partial<Setpoints>) {
    this.sim = new Simulation({ seed, ...(setpoints ? { setpoints } : {}) });
  }

  get s(): SimSnapshot {
    return this.sim.snapshot();
  }

  get state(): PackMLState {
    return this.sim.controller.state;
  }

  get k() {
    return this.sim.controller.counters;
  }

  cmd(body: CommandBody): CommandResult {
    return this.sim.submit(body, 'FAT');
  }

  runFor(ms: number): void {
    this.sim.runFor(ms);
  }

  until(pred: (s: Simulation) => boolean, timeoutMs: number): boolean {
    return this.sim.runUntil(pred, timeoutMs);
  }

  untilState(state: PackMLState, timeoutMs: number): boolean {
    return this.sim.runUntil((s) => s.controller.state === state, timeoutMs);
  }

  expect(label: string, pass: boolean, detail = ''): boolean {
    this.assertions.push({ label, pass, detail });
    return pass;
  }

  note(text: string): void {
    this.notes.push(text);
  }


  /** Login as op1, create a batch, RESET to IDLE. */
  prepare(batchNo: string, recipeId: RecipeId = 'R-100', target = 0): boolean {
    const a = this.cmd({ type: 'LOGIN', username: 'op1', password: 'op1234' }).accepted;
    const b = this.cmd({ type: 'CREATE_BATCH', batchNo, recipeId, target }).accepted;
    const c = this.cmd({ type: 'RESET' }).accepted;
    return a && b && c && this.untilState('IDLE', 2000);
  }

  start(): boolean {
    return this.cmd({ type: 'START' }).accepted && this.untilState('EXECUTE', 2000);
  }

  /** Run until n more good bottles have been confirmed. */
  produce(n: number, timeoutMs = 300_000): boolean {
    const target = this.k.good + n;
    return this.until((s) => s.controller.counters.good >= target, timeoutMs);
  }

  transitions(): Array<{ from: string; to: string; tMs: number }> {
    return this.sim.trace.filter((e) => e.kind === 'STATE' && e.data && 'from' in e.data).map((e) => ({ from: String(e.data!.from), to: String(e.data!.to), tMs: e.tMs }));
  }

  stateSequence(): string[] {
    const t = this.transitions();
    return t.length ? [t[0]!.from, ...t.map((x) => x.to)] : [this.state];
  }

  /** All motion and dosing outputs de-energised. */
  motionSafe(): boolean {
    const o = this.sim.controller.outputs;
    return !o.DO_IndexStart && !o.DO_NozzleDive && !o.DO_CapperDown && !o.DO_CapperSpin && !o.DO_InfeedEnable && HEAD_LIST.every((h) => !o[tagN('DO_PumpDose', h)] && !o[tagN('DO_RejectPush', h)]);
  }

  /** Full recovery after an abort: ack, CLEAR, line clearance, RESET. */
  recoverFromAbort(): boolean {
    this.cmd({ type: 'ACKNOWLEDGE_ALARM' });
    const clear = this.cmd({ type: 'CLEAR' }).accepted && this.untilState('STOPPED', 1000);
    this.cmd({ type: 'REMOVE_BOTTLES' });
    this.runFor(200);
    if (this.sim.controller.lineClearancePending) this.cmd({ type: 'CONFIRM_LINE_CLEARANCE' });
    const reset = this.cmd({ type: 'RESET' }).accepted && this.untilState('IDLE', 6000);
    return clear && reset;
  }

  reconciliation() {
    const k = this.k;
    const inMachine = this.sim.controller.inMachine;
    return { ...k, inMachine, unaccounted: k.loaded - (k.good + k.rejected + k.cleared + inMachine) };
  }
}

const cpk = (mean: number, sd: number, lo: number, hi: number): number => (sd > 0 ? Math.min(hi - mean, mean - lo) / (3 * sd) : Infinity);

export const FAT_SCENARIOS: readonly FatScenario[] = [
  {
    id: 'FAT-01',
    title: 'Reset to IDLE',
    requirement: 'URS-01 PackML state model',
    precondition: 'Power-up, STOPPED, operator logged in',
    steps: ['Log in as operator', 'Press RESET'],
    expected: 'STOPPED → RESETTING → IDLE within 1 s; machine homed; amber light while resetting',
    seed: 101,
    run: (c) => {
      c.expect('Power-up state is STOPPED', c.state === 'STOPPED', c.state);
      c.cmd({ type: 'LOGIN', username: 'op1', password: 'op1234' });
      c.expect('RESET accepted', c.cmd({ type: 'RESET' }).accepted);
      c.runFor(100);
      c.expect('RESETTING with amber light', c.state === 'RESETTING' && c.sim.controller.outputs.DO_LampAmber, c.state);
      c.expect('IDLE within 1 s', c.untilState('IDLE', 1000), c.state);
      const i = c.s.inputs;
      c.expect('Machine homed (index in position, beam and capper up, pushers home)', i.DI_IndexInPosition && i.DI_NozzleBeamUp && i.DI_CapperUp && i.DI_RejectPushersHome);
      c.expect('No alarms', c.s.alarms.length === 0, c.s.activeAlarmIds.join(','));
    },
  },
  {
    id: 'FAT-02',
    title: 'Start needs an operator and a batch',
    requirement: 'URS-12 Access control · URS-14 Batch control',
    precondition: 'IDLE, nobody logged in',
    steps: ['START without login', 'Log in, START without batch', 'Create batch, START', 'Log out, STOP'],
    expected: 'START denied without a session and without a batch; accepted with both; STOP works without a session',
    seed: 202,
    run: (c) => {
      c.cmd({ type: 'LOGIN', username: 'op1', password: 'op1234' });
      c.cmd({ type: 'RESET' });
      c.untilState('IDLE', 1500);
      c.cmd({ type: 'LOGOUT' });
      const r1 = c.cmd({ type: 'START' });
      c.expect('START denied with no session', !r1.accepted && /log in/.test(r1.reason ?? ''), r1.reason);
      c.expect('Denial written to the audit trail', c.sim.gmp.auditTrail.some((a) => a.outcome === 'DENIED' && a.detail.startsWith('START')));
      c.cmd({ type: 'LOGIN', username: 'op1', password: 'op1234' });
      const r2 = c.cmd({ type: 'START' });
      c.expect('START refused with no batch', !r2.accepted && /batch/.test(r2.reason ?? ''), r2.reason);
      c.cmd({ type: 'CREATE_BATCH', batchNo: 'T-02', recipeId: 'R-100', target: 0 });
      c.expect('START accepted with session and batch', c.start(), c.state);
      c.runFor(3000);
      c.cmd({ type: 'LOGOUT' });
      const r3 = c.cmd({ type: 'STOP' });
      c.expect('STOP accepted without a session', r3.accepted, r3.reason);
      c.expect('Machine reaches STOPPED', c.untilState('STOPPED', 4000), c.state);
    },
  },
  {
    id: 'FAT-03',
    title: 'Healthy start and rated output',
    requirement: 'URS-02 Throughput',
    precondition: 'IDLE, batch R-100 loaded, cycle limit 40/min',
    steps: ['START', 'Run 60 s'],
    expected: 'STARTING 600 ms then EXECUTE; 160 bottles/min ±5 % at steady state; green light; no alarms',
    seed: 303,
    run: (c) => {
      c.prepare('T-03');
      c.cmd({ type: 'START' });
      c.runFor(100);
      c.expect('STARTING first', c.state === 'STARTING', c.state);
      c.expect('EXECUTE after the start checks', c.untilState('EXECUTE', 1000), c.state);
      c.runFor(15_000);
      const g0 = c.k.good + c.k.rejected;
      c.runFor(30_000);
      const rate = ((c.k.good + c.k.rejected - g0) / 30) * 60;
      c.expect('Output 152…168 bottles/min', rate >= 152 && rate <= 168, `${rate.toFixed(1)} bpm`);
      c.expect('Green light on, red off', c.sim.controller.outputs.DO_LampGreen && !c.sim.controller.outputs.DO_LampRed);
      c.expect('No alarms', c.s.alarms.length === 0, c.s.activeAlarmIds.join(','));
      c.expect('No rejects', c.k.rejected === 0, String(c.k.rejected));
    },
  },
  {
    id: 'FAT-04',
    title: 'Fill accuracy over 200 bottles',
    requirement: 'URS-03 Fill accuracy',
    precondition: 'R-100 60 mL × 1.10 g/mL = 66.0 g, tolerance ±1.5 %',
    steps: ['Run a 200-bottle batch with weight control on'],
    expected: 'Every net weight within tolerance; each nozzle mean within ±0.5 %; Cpk ≥ 1.33 per nozzle',
    seed: 404,
    run: (c) => {
      c.prepare('T-04', 'R-100', 200);
      c.start();
      c.expect('Batch completes', c.untilState('COMPLETE', 200_000), c.state);
      const r = RECIPES['R-100'];
      const nom = nominalNetG(r);
      const lo = nom * (1 - r.tolerancePct / 100);
      const hi = nom * (1 + r.tolerancePct / 100);
      c.expect('Zero weight rejects', c.k.rejectsByReason.UNDERFILL + c.k.rejectsByReason.OVERFILL === 0, JSON.stringify(c.k.rejectsByReason));
      for (const n of c.sim.controller.nozzles) {
        const sd = Math.sqrt(n.stats.m2 / Math.max(1, n.stats.n - 1));
        const dev = ((n.stats.mean - nom) / nom) * 100;
        c.expect(`Nozzle ${n.head}: mean within ±0.5 %`, Math.abs(dev) <= 0.5, `${n.stats.mean.toFixed(2)} g (${dev.toFixed(2)} %)`);
        const k = cpk(n.stats.mean, sd, lo, hi);
        c.expect(`Nozzle ${n.head}: Cpk ≥ 1.33`, k >= 1.33, `Cpk ${k.toFixed(2)}, SD ${sd.toFixed(3)} g, n ${n.stats.n}`);
      }
      c.expect('At least 200 good', c.k.good >= 200, String(c.k.good));
    },
  },
  {
    id: 'FAT-05',
    title: 'No bottle, no fill',
    requirement: 'URS-04 No-bottle-no-fill',
    precondition: 'Batch R-100, machine empty at start',
    steps: ['Start with an empty machine', 'Watch every dose command for 40 bottles'],
    expected: 'A pump is never commanded for an empty slot; no product spilled',
    seed: 505,
    run: (c) => {
      c.prepare('T-05', 'R-100', 40);
      c.cmd({ type: 'START' });
      let violations = 0;
      let doses = 0;
      c.until((s) => {
        const o = s.controller.outputs;
        for (const h of HEAD_LIST) {
          if (o[tagN('DO_PumpDose', h)]) {
            doses += 1;
            if (!s.controller.register[2]![h - 1]) violations += 1;
          }
        }
        return s.controller.state === 'COMPLETE';
      }, 120_000);
      c.expect('Batch completes', c.state === 'COMPLETE', c.state);
      c.expect('Pumps were commanded', doses > 0, `${doses} dose-scans`);
      c.expect('Never dosed into an empty slot', violations === 0, `${violations} violations`);
      c.expect('Empty slots skipped (start-up and run-out)', c.k.skippedDoses >= 8, `${c.k.skippedDoses} skipped`);
      c.expect('Zero spill', c.s.plant.spilledMl === 0, `${c.s.plant.spilledMl.toFixed(2)} mL`);
    },
  },
  {
    id: 'FAT-06',
    title: 'Light bottle rejected at tare-in and not filled',
    requirement: 'URS-05 Tare check',
    precondition: 'EXECUTE, R-100 tare window 16.5…19.5 g',
    steps: ['Inject one light bottle (80 % tare)'],
    expected: 'Rejected TARE, never dosed, confirmed in the reject chute; weight statistics unaffected',
    seed: 606,
    run: (c) => {
      c.prepare('T-06');
      c.start();
      c.runFor(5000);
      c.cmd({ type: 'INJECT_FAULT', fault: 'BAD_TARE' });
      let seen: { filled: boolean; doseMl: number | null } | null = null;
      c.until((s) => {
        for (let g = 3; g < 7; g++) for (const r of s.controller.register[g]!) if (r?.reject === 'TARE') seen = { filled: r.filled, doseMl: r.doseMl };
        return seen !== null;
      }, 20_000);
      const rec = seen as { filled: boolean; doseMl: number | null } | null;
      c.expect('Tare-rejected bottle passed the filler undosed', rec !== null && !rec.filled && rec.doseMl === null, JSON.stringify(rec));
      const ok = c.until((s) => s.controller.counters.rejectsByReason.TARE === 1, 20_000);
      c.expect('One TARE reject confirmed', ok, JSON.stringify(c.k.rejectsByReason));
      const ev = c.sim.trace.find((e) => e.kind === 'REJECT' && e.data?.reason === 'TARE');
      c.expect('Tare reject event names the bottle', !!ev, ev?.message ?? '');
      c.expect('No other rejects', c.k.rejected === 1, String(c.k.rejected));
      c.expect('Zero spill (pump not commanded for it)', c.s.plant.spilledMl === 0);
      c.expect('Still in EXECUTE', c.state === 'EXECUTE', c.state);
    },
  },
  {
    id: 'FAT-07',
    title: 'Nozzle drift corrected by weight control',
    requirement: 'URS-06 Closed-loop fill-weight control',
    precondition: 'EXECUTE, R-200 100 mL, weight control on',
    steps: ['Nozzle 3 drifts −4 %'],
    expected: 'At most 3 underfill rejects; nozzle 3 correction settles near +4 %; no hold; later fills in tolerance',
    seed: 707,
    run: (c) => {
      c.prepare('T-07', 'R-200');
      c.start();
      c.runFor(20_000);
      c.cmd({ type: 'INJECT_FAULT', fault: 'NOZZLE_DRIFT' });
      c.runFor(60_000);
      const under = c.k.rejectsByReason.UNDERFILL;
      c.expect('1 to 3 underfill rejects', under >= 1 && under <= 3, String(under));
      const corr = c.sim.controller.nozzles[2]!.correction;
      c.expect('Nozzle 3 correction 1.035…1.050', corr >= 1.035 && corr <= 1.05, corr.toFixed(4));
      c.expect('No ALM-010 / ALM-011 hold', !c.sim.controller.alarms.has('ALM-010') && !c.sim.controller.alarms.has('ALM-011'));
      const last = c.sim.controller.weightLog.filter((w) => w.head === 3).slice(-10);
      c.expect('Last 10 nozzle-3 fills in tolerance', last.length === 10 && last.every((w) => w.ok), last.map((w) => w.netG).join(' '));
      c.expect('Still in EXECUTE', c.state === 'EXECUTE', c.state);
    },
  },
  {
    id: 'FAT-08',
    title: 'Missing and slanted caps rejected and verified',
    requirement: 'URS-07 Cap inspection · URS-08 Reject verification',
    precondition: 'EXECUTE, R-100',
    steps: ['Next capping misses a cap', 'Later a cap goes on slanted'],
    expected: 'CAP_TORQUE and CAP_VISION rejects, each confirmed by the reject chute sensor; neither reaches the outfeed',
    seed: 808,
    run: (c) => {
      c.prepare('T-08');
      c.start();
      c.runFor(6000);
      c.cmd({ type: 'INJECT_FAULT', fault: 'CAP_MISSING' });
      c.until((s) => s.controller.counters.rejectsByReason.CAP_TORQUE === 1, 15_000);
      c.cmd({ type: 'INJECT_FAULT', fault: 'CAP_SLANT' });
      c.until((s) => s.controller.counters.rejectsByReason.CAP_VISION === 1, 15_000);
      c.runFor(3000);
      c.expect('One CAP_TORQUE reject confirmed', c.k.rejectsByReason.CAP_TORQUE === 1, JSON.stringify(c.k.rejectsByReason));
      c.expect('One CAP_VISION reject confirmed', c.k.rejectsByReason.CAP_VISION === 1, JSON.stringify(c.k.rejectsByReason));
      c.expect('Plant: 2 bottles in the reject tray', c.s.plant.totals.toReject === 2, String(c.s.plant.totals.toReject));
      c.expect('Plant outfeed equals controller good count', c.s.plant.totals.toOutfeed === c.k.good, `${c.s.plant.totals.toOutfeed} vs ${c.k.good}`);
      c.expect('Still in EXECUTE', c.state === 'EXECUTE', c.state);
    },
  },
  {
    id: 'FAT-09',
    title: 'Reject not verified aborts the line',
    requirement: 'URS-08 Reject verification',
    precondition: 'EXECUTE, R-100',
    steps: ['Reject pushers stick', 'A cap is missed', 'Recover: clear, line clearance, reset, start'],
    expected: 'ALM-008 within the 800 ms window; ABORTED; outputs safe; RESET blocked until line clearance; recovery to EXECUTE',
    seed: 909,
    run: (c) => {
      c.prepare('T-09');
      c.start();
      c.runFor(6000);
      c.cmd({ type: 'INJECT_FAULT', fault: 'REJECT_PUSHER_STUCK' });
      c.cmd({ type: 'INJECT_FAULT', fault: 'CAP_MISSING' });
      c.expect('ALM-008 raised', c.until((s) => s.controller.alarms.has('ALM-008'), 20_000));
      c.expect('ABORTED', c.untilState('ABORTED', 1000), c.state);
      c.expect('Motion outputs safe', c.motionSafe());
      c.expect('Red light on', c.sim.controller.outputs.DO_LampRed);
      c.expect('Line clearance pending', c.sim.controller.lineClearancePending);
      c.cmd({ type: 'CLEAR_FAULT', fault: 'REJECT_PUSHER_STUCK' });
      c.cmd({ type: 'ACKNOWLEDGE_ALARM' });
      c.expect('CLEAR accepted', c.cmd({ type: 'CLEAR' }).accepted && c.untilState('STOPPED', 1000), c.state);
      const r = c.cmd({ type: 'RESET' });
      c.expect('RESET refused before line clearance', !r.accepted && /line clearance/.test(r.reason ?? ''), r.reason);
      c.cmd({ type: 'REMOVE_BOTTLES' });
      c.runFor(200);
      c.expect('Line clearance confirmed', c.cmd({ type: 'CONFIRM_LINE_CLEARANCE' }).accepted);
      c.expect('RESET then IDLE', c.cmd({ type: 'RESET' }).accepted && c.untilState('IDLE', 6000), c.state);
      c.expect('START back to EXECUTE', c.start(), c.state);
      c.runFor(10_000);
      const rec = c.reconciliation();
      c.expect('Reconciliation balances with cleared bottles', rec.unaccounted === 0 && rec.cleared > 0, JSON.stringify(rec));
    },
  },
  {
    id: 'FAT-10',
    title: 'Infeed starved: suspend and resume',
    requirement: 'URS-09 Upstream / downstream handling',
    precondition: 'EXECUTE',
    steps: ['Stop bottle supply', 'Restore it'],
    expected: 'SUSPENDED with ALM-014, no indexing while suspended; back to EXECUTE ~1 s after supply returns',
    seed: 1010,
    run: (c) => {
      c.prepare('T-10');
      c.start();
      c.runFor(5000);
      c.cmd({ type: 'INJECT_FAULT', fault: 'INFEED_STARVED' });
      c.expect('SUSPENDED', c.untilState('SUSPENDED', 30_000), c.state);
      c.expect('ALM-014 active', c.sim.controller.alarms.get('ALM-014')?.active === true);
      const cyc = c.k.cycles;
      c.runFor(5000);
      c.expect('No index while suspended', c.k.cycles === cyc, `${c.k.cycles - cyc} cycles`);
      c.expect('Amber light', c.sim.controller.outputs.DO_LampAmber);
      c.cmd({ type: 'CLEAR_FAULT', fault: 'INFEED_STARVED' });
      const t0 = c.sim.timeMs;
      c.expect('Resumes EXECUTE automatically', c.untilState('EXECUTE', 3000), c.state);
      c.expect('Resume after the 1 s confirmation delay', c.sim.timeMs - t0 >= 1000, `${c.sim.timeMs - t0} ms`);
    },
  },
  {
    id: 'FAT-11',
    title: 'Outfeed full: suspend',
    requirement: 'URS-09 Upstream / downstream handling',
    precondition: 'EXECUTE',
    steps: ['Downstream stops taking bottles', 'Downstream restarts'],
    expected: 'Outfeed fills, SUSPENDED with ALM-015; resumes when cleared',
    seed: 1111,
    run: (c) => {
      c.prepare('T-11');
      c.start();
      c.runFor(5000);
      c.cmd({ type: 'INJECT_FAULT', fault: 'OUTFEED_BLOCKED' });
      c.expect('SUSPENDED', c.untilState('SUSPENDED', 30_000), c.state);
      c.expect('ALM-015 active', c.sim.controller.alarms.get('ALM-015')?.active === true);
      c.cmd({ type: 'CLEAR_FAULT', fault: 'OUTFEED_BLOCKED' });
      c.expect('Resumes EXECUTE', c.untilState('EXECUTE', 3000), c.state);
      c.runFor(5000);
      c.expect('Counts reconcile', c.reconciliation().unaccounted === 0, JSON.stringify(c.reconciliation()));
    },
  },
  {
    id: 'FAT-12',
    title: 'Cap chute empty: suspend before capping without caps',
    requirement: 'URS-09 Upstream / downstream handling',
    precondition: 'EXECUTE',
    steps: ['Cap bowl stops feeding', 'Refill'],
    expected: 'SUSPENDED with ALM-016 before the chute runs dry; no cap-missing rejects; resumes when refilled',
    seed: 1212,
    run: (c) => {
      c.prepare('T-12');
      c.start();
      c.runFor(5000);
      c.cmd({ type: 'INJECT_FAULT', fault: 'CAP_CHUTE_EMPTY' });
      c.expect('SUSPENDED', c.untilState('SUSPENDED', 40_000), c.state);
      c.expect('ALM-016 active', c.sim.controller.alarms.get('ALM-016')?.active === true);
      c.expect('No bottle capped without a cap', c.k.rejectsByReason.CAP_TORQUE === 0, JSON.stringify(c.k.rejectsByReason));
      c.cmd({ type: 'CLEAR_FAULT', fault: 'CAP_CHUTE_EMPTY' });
      c.expect('Resumes EXECUTE', c.untilState('EXECUTE', 3000), c.state);
    },
  },
  {
    id: 'FAT-13',
    title: 'Product tank low and low-low',
    requirement: 'URS-09 Upstream / downstream handling',
    precondition: 'EXECUTE, tank at 22 %',
    steps: ['Product supply fails', 'Supply restored'],
    expected: 'ALM-012 warning without stopping; ALM-013 suspends; inlet valve refills and the line resumes',
    seed: 1313,
    run: (c) => {
      c.prepare('T-13', 'R-300');
      c.start();
      c.sim.plant.setTankPct(22);
      c.cmd({ type: 'INJECT_FAULT', fault: 'TANK_SUPPLY_FAIL' });
      c.expect('ALM-012 low warning', c.until((s) => s.controller.alarms.has('ALM-012'), 60_000));
      c.expect('Still producing at low level', c.state === 'EXECUTE', c.state);
      c.expect('Inlet valve commanded open', c.sim.controller.outputs.DO_TankInletValve);
      c.expect('SUSPENDED at low-low', c.untilState('SUSPENDED', 120_000), c.state);
      c.expect('ALM-013 active', c.sim.controller.alarms.get('ALM-013')?.active === true);
      c.cmd({ type: 'CLEAR_FAULT', fault: 'TANK_SUPPLY_FAIL' });
      c.expect('Resumes EXECUTE after refill', c.untilState('EXECUTE', 30_000), c.state);
    },
  },
  {
    id: 'FAT-14',
    title: 'Guard door opened while running',
    requirement: 'URS-10 Abort on safety status',
    precondition: 'EXECUTE',
    steps: ['Open a guard door', 'Try CLEAR with the door open', 'Close, ack, CLEAR, line clearance, RESET, START'],
    expected: 'ALM-002 and ABORTING in the same scan; outputs safe; CLEAR refused while open; full recovery',
    seed: 1414,
    run: (c) => {
      c.prepare('T-14');
      c.start();
      c.runFor(7000);
      c.cmd({ type: 'INJECT_FAULT', fault: 'DOOR_OPEN' });
      c.sim.step();
      c.expect('ABORTING after one scan', c.state === 'ABORTING', c.state);
      c.expect('Outputs safe in the same scan', c.motionSafe());
      c.expect('ABORTED after 300 ms', c.untilState('ABORTED', 500), c.state);
      c.cmd({ type: 'ACKNOWLEDGE_ALARM' });
      const r = c.cmd({ type: 'CLEAR' });
      c.expect('CLEAR refused while the door is open', !r.accepted, r.reason);
      c.cmd({ type: 'CLEAR_FAULT', fault: 'DOOR_OPEN' });
      c.runFor(100);
      c.expect('Recovery to IDLE', c.recoverFromAbort(), c.state);
      c.expect('START back to EXECUTE', c.start(), c.state);
    },
  },
  {
    id: 'FAT-15',
    title: 'E-stop while running',
    requirement: 'URS-10 Abort on safety status',
    precondition: 'EXECUTE',
    steps: ['Operate E-stop', 'Release, recover'],
    expected: 'ALM-001, ABORTED, red light and horn; no automatic restart after release',
    seed: 1515,
    run: (c) => {
      c.prepare('T-15');
      c.start();
      c.runFor(8000);
      c.cmd({ type: 'INJECT_FAULT', fault: 'ESTOP' });
      c.expect('ABORTED', c.untilState('ABORTED', 500), c.state);
      c.expect('Red light and horn', c.sim.controller.outputs.DO_LampRed && c.sim.controller.outputs.DO_Buzzer);
      c.cmd({ type: 'CLEAR_FAULT', fault: 'ESTOP' });
      c.runFor(3000);
      c.expect('No automatic restart after release', c.state === 'ABORTED', c.state);
      c.expect('Recovery to IDLE', c.recoverFromAbort(), c.state);
      c.expect('Explicit START needed and works', c.start(), c.state);
    },
  },
  {
    id: 'FAT-16',
    title: 'Index jam',
    requirement: 'URS-11 Motion supervision',
    precondition: 'EXECUTE',
    steps: ['Next index stalls part-way', 'Clear the jam and recover'],
    expected: 'ALM-004 after the 1.5 s move timeout; ABORTED; RESETTING completes the partial move; IDLE',
    seed: 1616,
    run: (c) => {
      c.prepare('T-16');
      c.start();
      c.runFor(5000);
      c.cmd({ type: 'INJECT_FAULT', fault: 'INDEX_JAM' });
      c.expect('ALM-004 raised', c.until((s) => s.controller.alarms.has('ALM-004'), 5000));
      c.expect('ABORTED', c.untilState('ABORTED', 500), c.state);
      c.expect('Index output dropped', !c.sim.controller.outputs.DO_IndexStart);
      c.cmd({ type: 'CLEAR_FAULT', fault: 'INDEX_JAM' });
      c.expect('Recovery to IDLE', c.recoverFromAbort(), c.state);
      c.expect('Index in position after homing', c.s.inputs.DI_IndexInPosition);
    },
  },
  {
    id: 'FAT-17',
    title: 'Batch completes and reconciles',
    requirement: 'URS-14 Batch control · URS-15 Reconciliation',
    precondition: 'Batch R-300, target 100',
    steps: ['Run to target'],
    expected: 'COMPLETING then COMPLETE; good ≥ 100; loaded = good + rejected + cleared; controller counts equal plant counts',
    seed: 1717,
    run: (c) => {
      c.prepare('T-17', 'R-300', 100);
      c.start();
      c.expect('COMPLETING reached', c.untilState('COMPLETING', 200_000), c.state);
      c.expect('COMPLETE reached', c.untilState('COMPLETE', 30_000), c.state);
      c.expect('Good 100…103', c.k.good >= 100 && c.k.good <= 103, String(c.k.good));
      const rec = c.reconciliation();
      c.expect('Reconciliation balances', rec.unaccounted === 0 && rec.inMachine === 0, JSON.stringify(rec));
      const t = c.s.plant.totals;
      c.expect('Controller good = plant outfeed', t.toOutfeed === c.k.good, `${t.toOutfeed} vs ${c.k.good}`);
      c.expect('Controller rejects = plant reject tray', t.toReject === c.k.rejected, `${t.toReject} vs ${c.k.rejected}`);
      c.expect('Batch record COMPLETE', c.sim.gmp.batch?.status === 'COMPLETE', c.sim.gmp.batch?.status);
      c.expect('START refused after completion', !c.cmd({ type: 'START' }).accepted);
    },
  },
  {
    id: 'FAT-18',
    title: 'Setpoint changes: role, reason, range, audit',
    requirement: 'URS-12 Access control · URS-13 Audit trail',
    precondition: 'EXECUTE',
    steps: ['Operator changes fill trim', 'Supervisor without reason', 'Supervisor with reason', 'Out of range', 'Batch target while running'],
    expected: 'Operator denied; short reason denied; valid change applied with old/new/reason audited; out-of-range raises ALM-020',
    seed: 1818,
    run: (c) => {
      c.prepare('T-18');
      c.start();
      const r1 = c.cmd({ type: 'SET_PARAM', key: 'fillTrimPct', value: 0.5, reason: 'operator try' });
      c.expect('Operator denied', !r1.accepted, r1.reason);
      c.cmd({ type: 'LOGIN', username: 'sup1', password: 'sup1234' });
      const r2 = c.cmd({ type: 'SET_PARAM', key: 'fillTrimPct', value: 0.5, reason: 'x' });
      c.expect('Short reason denied', !r2.accepted && /reason/.test(r2.reason ?? ''), r2.reason);
      const r3 = c.cmd({ type: 'SET_PARAM', key: 'fillTrimPct', value: 0.5, reason: 'Density at top of spec, QA ref 0142' });
      c.expect('Valid change accepted', r3.accepted && c.sim.controller.setpoints.fillTrimPct === 0.5, r3.reason);
      const a = [...c.sim.gmp.auditTrail].reverse().find((x) => x.action === 'SETPOINT_CHANGE' && x.outcome === 'OK');
      c.expect('Audit holds user, old, new and reason', !!a && a.user === 'sup1' && a.oldValue === '0' && a.newValue === '0.5' && /QA ref/.test(a.reason ?? ''), JSON.stringify(a));
      const r4 = c.cmd({ type: 'SET_PARAM', key: 'fillTrimPct', value: 5, reason: 'too far on purpose' });
      c.expect('Out of range refused with ALM-020', !r4.accepted && c.sim.controller.alarms.has('ALM-020'), r4.reason);
      const r5 = c.cmd({ type: 'SET_PARAM', key: 'batchTarget', value: 500, reason: 'change while running' });
      c.expect('Batch target refused while running', !r5.accepted, r5.reason);
      c.expect('Change logged in the batch record', c.sim.gmp.batch?.setpointChanges.length === 1);
    },
  },
  {
    id: 'FAT-19',
    title: 'Audit trail tamper detection',
    requirement: 'URS-13 Audit trail',
    precondition: 'Audit trail with entries',
    steps: ['Run a short batch', 'Verify chain', 'Edit entry 3 directly', 'Verify again'],
    expected: 'Chain verifies; after the edit verification fails and names entry 3',
    seed: 1919,
    run: (c) => {
      c.prepare('T-19');
      c.start();
      c.runFor(5000);
      c.cmd({ type: 'STOP' });
      c.untilState('STOPPED', 5000);
      const n = c.sim.gmp.auditTrail.length;
      c.expect('Audit trail has entries', n >= 5, String(n));
      c.expect('Chain verifies', c.sim.gmp.verifyChain().ok);
      c.expect('Hashes are SHA-256 hex', c.sim.gmp.auditTrail.every((a) => /^[0-9a-f]{64}$/.test(a.hash)));
      c.sim.gmp.tamperForTest(3, 'edited after the fact');
      const v = c.sim.gmp.verifyChain();
      c.expect('Tamper detected at entry 3', !v.ok && v.brokenAt === 3, JSON.stringify(v));
    },
  },
  {
    id: 'FAT-20',
    title: 'Electronic signatures and release',
    requirement: 'URS-16 Electronic signatures',
    precondition: 'Batch R-100 target 20 completed',
    steps: ['Release before close', 'Wrong password', 'Operator signs Performed', 'Operator tries to release', 'Supervisor releases', 'Same person cannot do both'],
    expected: 'Order enforced; password re-entry required; release only by a different supervisor; signature bound to a record hash',
    seed: 2020,
    run: (c) => {
      c.prepare('T-20', 'R-100', 20);
      c.start();
      c.untilState('COMPLETE', 60_000);
      const sign = (u: string, pw: string, meaning: 'PERFORMED' | 'RELEASED', batchNo = 'T-20') => c.cmd({ type: 'SIGN_BATCH', batchNo, meaning, username: u, password: pw });
      c.expect('Release refused before Performed', !sign('op1', 'op1234', 'RELEASED').accepted);
      const w = sign('op1', 'wrong', 'PERFORMED');
      c.expect('Wrong password refused', !w.accepted && /password/.test(w.reason ?? ''), w.reason);
      c.expect('Operator signs Performed', sign('op1', 'op1234', 'PERFORMED').accepted && c.sim.gmp.batch?.status === 'CLOSED', c.sim.gmp.batch?.status);
      const r = sign('op1', 'op1234', 'RELEASED');
      c.expect('Operator cannot release', !r.accepted, r.reason);
      c.cmd({ type: 'LOGIN', username: 'sup1', password: 'sup1234' });
      c.expect('Supervisor releases', sign('sup1', 'sup1234', 'RELEASED').accepted && c.sim.gmp.batch?.status === 'RELEASED', c.sim.gmp.batch?.status);
      const sigs = c.sim.gmp.batch?.signatures ?? [];
      c.expect('Two signatures bound to record hashes', sigs.length === 2 && sigs.every((s) => /^[0-9a-f]{64}$/.test(s.recordHash)), JSON.stringify(sigs.map((s) => s.meaning)));
      c.cmd({ type: 'CREATE_BATCH', batchNo: 'T-20B', recipeId: 'R-100', target: 8 });
      c.cmd({ type: 'RESET' });
      c.untilState('IDLE', 2000);
      c.start();
      c.untilState('COMPLETE', 60_000);
      c.expect('Supervisor signs Performed on T-20B', sign('sup1', 'sup1234', 'PERFORMED', 'T-20B').accepted);
      const same = sign('sup1', 'sup1234', 'RELEASED', 'T-20B');
      c.expect('Same person cannot release', !same.accepted && /different/.test(same.reason ?? ''), same.reason);
      c.cmd({ type: 'LOGIN', username: 'adm1', password: 'adm1234' });
      c.expect('Administrator cannot sign', !sign('adm1', 'adm1234', 'RELEASED', 'T-20B').accepted);
    },
  },
  {
    id: 'FAT-21',
    title: 'Seeded replay reproduces the run',
    requirement: 'URS-17 Deterministic simulation',
    precondition: 'Recorded run with login, faults and recovery',
    steps: ['Record a run', 'Export trace', 'Replay it'],
    expected: 'Identical logical hash and counters; no password in the trace',
    seed: 2121,
    run: (c) => {
      c.prepare('T-21', 'R-200');
      c.start();
      c.runFor(10_000);
      c.cmd({ type: 'INJECT_FAULT', fault: 'NOZZLE_DRIFT' });
      c.runFor(15_000);
      c.cmd({ type: 'INJECT_FAULT', fault: 'DOOR_OPEN' });
      c.runFor(1000);
      c.cmd({ type: 'CLEAR_FAULT', fault: 'DOOR_OPEN' });
      c.recoverFromAbort();
      c.start();
      c.runFor(8000);
      const file = c.sim.exportTrace();
      const rep = Simulation.replay(file);
      c.expect('Same logical hash', rep.logicalHash === file.logicalHash, `${rep.logicalHash} vs ${file.logicalHash}`);
      c.expect('Same counters', JSON.stringify(rep.controller.counters) === JSON.stringify(file.finalCounters));
      c.expect('Same final state', rep.controller.state === c.state, `${rep.controller.state} vs ${c.state}`);
      const json = JSON.stringify(file);
      c.expect('No plaintext password in the trace', !json.includes('op1234'));
    },
  },
  {
    id: 'FAT-22',
    title: 'Hold, bottle down and unhold',
    requirement: 'URS-01 PackML state model',
    precondition: 'EXECUTE',
    steps: ['HOLD', 'UNHOLD', 'Bottle topples at infeed', 'UNHOLD before clearing', 'Clear, ack, UNHOLD'],
    expected: 'HOLDING finishes the cycle then HELD; UNHOLD returns to EXECUTE; ALM-018 holds; UNHOLD refused until cleared and acknowledged',
    seed: 2222,
    run: (c) => {
      c.prepare('T-22');
      c.start();
      c.runFor(5000);
      c.expect('HOLD accepted', c.cmd({ type: 'HOLD' }).accepted);
      c.expect('HELD at the cycle boundary', c.untilState('HELD', 3000), c.state);
      const cyc = c.k.cycles;
      c.runFor(3000);
      c.expect('No index while HELD', c.k.cycles === cyc);
      c.expect('UNHOLD → EXECUTE', c.cmd({ type: 'UNHOLD' }).accepted && c.untilState('EXECUTE', 1000), c.state);
      c.cmd({ type: 'INJECT_FAULT', fault: 'BOTTLE_DOWN' });
      c.expect('HELD on ALM-018', c.untilState('HELD', 4000) && c.sim.controller.alarms.has('ALM-018'), c.state);
      const r = c.cmd({ type: 'UNHOLD' });
      c.expect('UNHOLD refused while the bottle is down', !r.accepted, r.reason);
      c.cmd({ type: 'CLEAR_FAULT', fault: 'BOTTLE_DOWN' });
      c.runFor(100);
      const r2 = c.cmd({ type: 'UNHOLD' });
      c.expect('UNHOLD refused until acknowledged', !r2.accepted && /acknowledged/.test(r2.reason ?? ''), r2.reason);
      c.cmd({ type: 'ACKNOWLEDGE_ALARM' });
      c.expect('UNHOLD → EXECUTE', c.cmd({ type: 'UNHOLD' }).accepted && c.untilState('EXECUTE', 1000), c.state);
    },
  },
  {
    id: 'FAT-23',
    title: 'Four consecutive rejects hold the line',
    requirement: 'URS-06 Closed-loop fill-weight control',
    precondition: 'Weight control OFF (supervisor), R-200',
    steps: ['Disable weight control', 'Nozzle 3 drifts −4 %'],
    expected: 'Nozzle 3 rejected 4 times in a row; ALM-010 HOLD; HELD',
    seed: 2323,
    run: (c) => {
      c.prepare('T-23', 'R-200');
      c.cmd({ type: 'LOGIN', username: 'sup1', password: 'sup1234' });
      c.expect('Weight control disabled', c.cmd({ type: 'SET_PARAM', key: 'weightControl', value: 0, reason: 'FAT-23 test condition' }).accepted);
      c.start();
      c.runFor(8000);
      c.cmd({ type: 'INJECT_FAULT', fault: 'NOZZLE_DRIFT' });
      c.expect('ALM-010 raised', c.until((s) => s.controller.alarms.has('ALM-010'), 60_000));
      c.expect('HELD', c.untilState('HELD', 4000), c.state);
      c.expect('Nozzle 3 has 4 consecutive rejects', c.sim.controller.nozzles[2]!.consecutiveRejects >= 4, String(c.sim.controller.nozzles[2]!.consecutiveRejects));
    },
  },
  {
    id: 'FAT-24',
    title: 'Maintenance mode and jogs',
    requirement: 'URS-18 Maintenance functions',
    precondition: 'STOPPED, empty machine',
    steps: ['Operator tries to jog', 'Supervisor selects MAINTENANCE', 'Jog nozzle, capper, test reject, index', 'START in MAINTENANCE'],
    expected: 'Jogs need Supervisor and MAINTENANCE; each jog completes; START refused in MAINTENANCE',
    seed: 2424,
    run: (c) => {
      c.cmd({ type: 'LOGIN', username: 'op1', password: 'op1234' });
      c.expect('Operator jog denied', !c.cmd({ type: 'JOG_NOZZLE' }).accepted);
      c.cmd({ type: 'LOGIN', username: 'sup1', password: 'sup1234' });
      c.expect('Jog refused in PRODUCTION mode', !c.cmd({ type: 'JOG_NOZZLE' }).accepted);
      c.expect('MAINTENANCE selected', c.cmd({ type: 'SET_MODE', mode: 'MAINTENANCE' }).accepted);
      c.expect('Jog nozzle accepted', c.cmd({ type: 'JOG_NOZZLE' }).accepted);
      c.expect('Nozzle reaches down', c.until((s) => s.snapshot().inputs.DI_NozzleBeamDown, 1000));
      c.until((s) => s.snapshot().inputs.DI_NozzleBeamUp, 1000);
      c.runFor(100);
      c.expect('Jog capper', c.cmd({ type: 'JOG_CAPPER' }).accepted && c.until((s) => s.snapshot().inputs.DI_CapperDown, 1000));
      c.runFor(600);
      c.expect('Test reject pusher 2', c.cmd({ type: 'TEST_REJECT', head: 2 }).accepted && c.until((s) => s.plant.pushers[1]! > 0.9, 1000));
      c.runFor(1000);
      c.expect('Jog index one pitch group', c.cmd({ type: 'JOG_INDEX' }).accepted && c.until((s) => s.plant.indexMoving, 200));
      c.runFor(1000);
      c.expect('Index back in position', c.s.inputs.DI_IndexInPosition);
      c.cmd({ type: 'CREATE_BATCH', batchNo: 'T-24', recipeId: 'R-100', target: 0 });
      c.cmd({ type: 'RESET' });
      c.untilState('IDLE', 2000);
      const r = c.cmd({ type: 'START' });
      c.expect('START refused in MAINTENANCE', !r.accepted && /MAINTENANCE/.test(r.reason ?? ''), r.reason);
      c.expect('No alarms raised by the jogs', c.s.alarms.length === 0, c.s.activeAlarmIds.join(','));
    },
  },
];

export function runFatScenario(scn: FatScenario): FatResult {
  const ctx = new FatContext(scn.seed, scn.setpoints);
  let error: string | null = null;
  try {
    scn.run(ctx);
  } catch (e) {
    error = e instanceof Error ? e.message : String(e);
  }
  const failed = ctx.assertions.filter((a) => !a.pass);
  const status: FatStatus = error ? 'ERROR' : ctx.assertions.length > 0 && failed.length === 0 ? 'PASS' : 'FAIL';
  const traceHash = ctx.sim.logicalHash;
  const actualParts = [`${ctx.assertions.length - failed.length}/${ctx.assertions.length} assertions passed`, `final state ${ctx.state}`, `alarms [${ctx.s.activeAlarmIds.join(', ') || 'none'}]`];
  if (failed.length) actualParts.push(`failed: ${failed.map((f) => `${f.label} (${f.detail})`).join('; ')}`);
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
    seed: scn.seed,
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
    report: 'AutoLine 360 OLF-4: Virtual FAT report',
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
