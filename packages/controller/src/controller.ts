/**
 * VirtualController: one PLC scan of the OLF-4 filling line.
 *
 * Fixed scan order (docs/03-SEQUENCE.md):
 *   1. pushbutton edges
 *   2. alarm conditions
 *   3. alarm reactions (ABORT / HOLD)
 *   4. PackML state machine
 *   5. machine cycle (WAIT → INDEX → SETTLE → WORK) and stations
 *   6. reject / outfeed confirmation
 *   7. jog (MAINTENANCE)
 *   8. output image, stack light
 *   9. time accounting (OEE)
 *
 * Deterministic: no wall clock, no Math.random. Time comes from the caller.
 */
import {
  ACTING_STATES,
  ALARMS,
  CONTROL_PARAMS as P,
  DEFAULT_SETPOINTS,
  G,
  GROUPS,
  HEADS,
  HEAD_LIST,
  REJECT_REASONS,
  SETPOINTS,
  SEVERITY_RANK,
  nominalNetG,
  safeOutputs,
  tagN,
  type AlarmId,
  type BatchCounters,
  type BottleRecord,
  type Command,
  type CommandResult,
  type ControllerBatch,
  type CycleStep,
  type Head,
  type InputImage,
  type MachineMode,
  type NozzleStatus,
  type OeeFigures,
  type OutputImage,
  type PackMLState,
  type RejectReason,
  type Setpoints,
  type ShiftRegister,
  type StationStatus,
  type StationStep,
  type TraceKind,
  type WeightSample,
} from '@autoline/contracts';
import { AlarmManager, type AlarmCondition } from './alarm-manager.ts';
import { RTrig } from './primitives.ts';

export interface ControllerEvent {
  kind: TraceKind;
  message: string;
  data?: Record<string, string | number | boolean | null>;
}

type FillPhase = 'IDLE' | 'DIVE' | 'DOSE' | 'UP' | 'DONE';
type CapPhase = 'IDLE' | 'DOWN' | 'SPIN' | 'UP' | 'DONE';
type RejPhase = 'IDLE' | 'PUSH' | 'CONFIRM' | 'DONE';

interface Pending {
  rec: BottleRecord;
  deadline: number;
}

interface Jog {
  kind: 'INDEX' | 'NOZZLE' | 'CAPPER' | 'REJECT';
  phase: 'OUT' | 'BACK';
  t0: number;
  head?: Head;
  sawMoving?: boolean;
}

const CYCLE_STATES: ReadonlySet<PackMLState> = new Set<PackMLState>(['EXECUTE', 'COMPLETING', 'HOLDING', 'STOPPING']);
const PRODUCING: ReadonlySet<PackMLState> = new Set<PackMLState>(['EXECUTE', 'COMPLETING']);
const STOP_FROM: ReadonlySet<PackMLState> = new Set<PackMLState>(['IDLE', 'RESETTING', 'STARTING', 'EXECUTE', 'HOLDING', 'HELD', 'UNHOLDING', 'SUSPENDED', 'COMPLETING', 'COMPLETE']);
const ABORT_IMMUNE: ReadonlySet<PackMLState> = new Set<PackMLState>(['ABORTING', 'ABORTED']);

export function emptyCounters(): BatchCounters {
  return {
    loaded: 0,
    good: 0,
    rejected: 0,
    rejectsByReason: Object.fromEntries(REJECT_REASONS.map((r) => [r, 0])) as Record<RejectReason, number>,
    cleared: 0,
    cycles: 0,
    skippedDoses: 0,
  };
}

function emptyNozzles(): NozzleStatus[] {
  return HEAD_LIST.map((head) => ({ head, correction: 1, generation: 0, consecutiveRejects: 0, lastNetG: null, stats: { n: 0, mean: 0, m2: 0, min: 0, max: 0 } }));
}

function emptyRegister(): ShiftRegister {
  return Array.from({ length: GROUPS }, () => Array<BottleRecord | null>(HEADS).fill(null));
}

const r2 = (v: number): number => Math.round(v * 100) / 100;

export class VirtualController {
  state: PackMLState = 'STOPPED';
  stateEnteredMs = 0;
  mode: MachineMode = 'PRODUCTION';
  step: CycleStep = 'WAIT';
  stepEnteredMs = 0;
  setpoints: Setpoints;
  batch: ControllerBatch | null = null;
  register: ShiftRegister = emptyRegister();
  counters: BatchCounters = emptyCounters();
  nozzles: NozzleStatus[] = emptyNozzles();
  weightLog: WeightSample[] = [];
  readonly alarms = new AlarmManager();
  permissives: Record<string, boolean> = {};
  lineClearancePending = false;
  hmiSessionActive = false;
  lastCycleMs: number | null = null;
  oeeMs = { planned: 0, run: 0, held: 0, suspended: 0, down: 0 };
  batchStarted = false;
  pendingReject: Pending[] = [];
  pendingOutfeed: Pending[] = [];

  private out: OutputImage = safeOutputs();
  private inp: InputImage | null = null;
  private now = 0;
  private events: ControllerEvent[] = [];
  private nextBottleId = 1;
  private weightSeq = 0;
  private wcBuffer: number[][] = [[], [], [], []];
  private lastIndexStartMs = -1e9;
  private sawMoving = false;
  private fill: { phase: FillPhase; t0: number; heads: Head[]; doseTimeout: number } = { phase: 'IDLE', t0: 0, heads: [], doseTimeout: 0 };
  private cap: { phase: CapPhase; t0: number } = { phase: 'IDLE', t0: 0 };
  private rej: { phase: RejPhase; t0: number; heads: Head[] } = { phase: 'IDLE', t0: 0, heads: [] };
  private jog: Jog | null = null;
  private suspendClearMs = 0;
  private startEdge = new RTrig();
  private stopEdge = new RTrig();
  private resetEdge = new RTrig();
  private rejectEdge = new RTrig();
  private outfeedEdge = new RTrig();
  private holdNozzles = new Set<Head>();

  constructor(setpoints: Partial<Setpoints> = {}) {
    this.setpoints = { ...DEFAULT_SETPOINTS, ...setpoints };
  }

  // ================================================================ batch
  loadBatch(b: ControllerBatch, nowMs: number): void {
    this.batch = { ...b };
    this.oeeIdealBpm = b.recipe.idealBpm;
    this.setpoints.batchTarget = b.target;
    this.counters = emptyCounters();
    this.nozzles = emptyNozzles();
    this.wcBuffer = [[], [], [], []];
    this.weightLog = [];
    this.oeeMs = { planned: 0, run: 0, held: 0, suspended: 0, down: 0 };
    this.batchStarted = false;
    this.emit('BATCH', `Batch ${b.batchNo} loaded: ${b.recipe.id} ${b.recipe.product}, target ${b.target || 'unlimited'}`, { batch: b.batchNo, recipe: b.recipe.id });
    void nowMs;
  }

  endBatch(): void {
    if (this.batch) this.emit('BATCH', `Batch ${this.batch.batchNo} unloaded from the controller`);
    this.batch = null;
  }

  get registerCount(): number {
    let n = 0;
    for (const g of this.register) for (const r of g) if (r) n += 1;
    return n;
  }

  get inMachine(): number {
    return this.registerCount + this.pendingReject.length + this.pendingOutfeed.length;
  }

  get pendingGood(): number {
    let n = this.pendingOutfeed.length;
    for (const g of this.register) for (const r of g) if (r && r.reject === null) n += 1;
    return n;
  }

  // ============================================================= commands
  applyCommand(cmd: Command, nowMs: number): CommandResult {
    this.now = nowMs;
    const base = { commandId: cmd.id, type: cmd.type, atMs: nowMs };
    const ok = (note?: string): CommandResult => ({ ...base, accepted: true, ...(note ? { reason: note } : {}) });
    const no = (reason: string): CommandResult => {
      this.emit('REJECTED', `${cmd.type} rejected: ${reason}`, { command: cmd.type });
      return { ...base, accepted: false, reason };
    };
    switch (cmd.type) {
      case 'START': {
        const why = this.startBlocker();
        if (why) return no(why);
        this.enter('STARTING');
        return ok();
      }
      case 'STOP':
        if (!STOP_FROM.has(this.state)) return no(`not possible in ${this.state}`);
        this.enter('STOPPING');
        return ok();
      case 'HOLD':
        if (this.state === 'EXECUTE' || this.state === 'UNHOLDING') {
          this.enter('HOLDING');
          return ok();
        }
        if (this.state === 'SUSPENDED') {
          this.enter('HELD');
          return ok();
        }
        return no(`HOLD needs EXECUTE or SUSPENDED (now ${this.state})`);
      case 'UNHOLD': {
        if (this.state !== 'HELD') return no(`UNHOLD needs HELD (now ${this.state})`);
        const b = this.alarms.blockers('HOLD');
        if (b.length) return no(`hold alarm ${b[0]!.id} ${b[0]!.active ? 'still active' : 'not acknowledged'}`);
        const p = this.basicPermissives();
        if (p) return no(p);
        this.alarms.reset('HOLD');
        for (const h of this.holdNozzles) {
          const n = this.nozzles[h - 1]!;
          n.consecutiveRejects = 0;
          if (Math.abs(n.correction - 1) >= P.wcLimit - 1e-9) {
            n.correction = 1;
            n.generation += 1;
            this.wcBuffer[h - 1] = [];
            this.emit('WEIGHT', `Nozzle ${h}: correction reset to 1.000 after inspection`, { head: h });
          }
        }
        this.holdNozzles.clear();
        this.enter('UNHOLDING');
        return ok();
      }
      case 'RESET': {
        if (this.state !== 'STOPPED' && this.state !== 'COMPLETE') return no(`RESET needs STOPPED or COMPLETE (now ${this.state})`);
        if (this.lineClearancePending) return no('line clearance not confirmed');
        const b = this.alarms.blockers();
        if (b.length) return no(`alarm ${b[0]!.id} ${b[0]!.active ? 'still active' : 'not acknowledged'}`);
        this.alarms.reset();
        this.enter('RESETTING');
        return ok();
      }
      case 'CLEAR': {
        if (this.state !== 'ABORTED') return no(`CLEAR needs ABORTED (now ${this.state})`);
        const b = this.alarms.blockers('ABORT');
        if (b.length) return no(`alarm ${b[0]!.id} ${b[0]!.active ? 'still active' : 'not acknowledged'}`);
        this.alarms.reset('ABORT');
        this.enter('CLEARING');
        return ok();
      }
      case 'ACKNOWLEDGE_ALARM': {
        const n = this.alarms.acknowledge(cmd.alarmId);
        if (n === 0) return no(cmd.alarmId ? `${cmd.alarmId} has nothing to acknowledge` : 'nothing to acknowledge');
        this.emit('ACK', `Acknowledged ${n} alarm(s)${cmd.alarmId ? ` (${cmd.alarmId})` : ''}`);
        this.flushAlarmTransitions();
        return ok();
      }
      case 'SET_MODE':
        if (this.state !== 'STOPPED' && this.state !== 'IDLE') return no(`mode change needs STOPPED or IDLE (now ${this.state})`);
        if (this.mode === cmd.mode) return no(`already ${cmd.mode}`);
        this.mode = cmd.mode;
        this.jog = null;
        this.emit('MODE', `Mode → ${cmd.mode}`, { mode: cmd.mode });
        return ok();
      case 'SET_PARAM': {
        const def = SETPOINTS[cmd.key];
        if (cmd.value < def.min || cmd.value > def.max) {
          this.alarms.raiseEvent('ALM-020', `${def.label} ${cmd.value} outside ${def.min}…${def.max} ${def.unit}`, nowMs);
          this.flushAlarmTransitions();
          return no(`${def.label} must be within ${def.min}…${def.max} ${def.unit}`);
        }
        if ((cmd.key === 'weightControl' || cmd.key === 'batchTarget') && Math.round(cmd.value) !== cmd.value) return no(`${def.label} must be a whole number`);
        if (def.stoppedOnly && !['STOPPED', 'IDLE', 'COMPLETE'].includes(this.state)) {
          this.alarms.raiseEvent('ALM-020', `${def.label} can only change while stopped`, nowMs);
          this.flushAlarmTransitions();
          return no(`${def.label} can only change in STOPPED or IDLE`);
        }
        const old = this.setpoints[cmd.key];
        this.setpoints[cmd.key] = cmd.value;
        if (cmd.key === 'batchTarget' && this.batch) this.batch.target = cmd.value;
        if (cmd.key === 'weightControl') this.wcBuffer = [[], [], [], []];
        this.emit('CONFIG', `${def.label}: ${old} → ${cmd.value} ${def.unit}`, { key: cmd.key, old, value: cmd.value });
        return ok();
      }
      case 'JOG_INDEX':
      case 'JOG_NOZZLE':
      case 'JOG_CAPPER':
      case 'TEST_REJECT': {
        const why = this.jogBlocker();
        if (why) return no(why);
        if (cmd.type === 'JOG_INDEX' && this.inMachine > 0) return no('bottles in the machine: do a line clearance before jogging the index');
        const kind = cmd.type === 'JOG_INDEX' ? 'INDEX' : cmd.type === 'JOG_NOZZLE' ? 'NOZZLE' : cmd.type === 'JOG_CAPPER' ? 'CAPPER' : 'REJECT';
        this.jog = { kind, phase: 'OUT', t0: nowMs, ...(cmd.type === 'TEST_REJECT' ? { head: cmd.head } : {}), sawMoving: false };
        this.emit('COMMAND', `Jog ${kind}${cmd.type === 'TEST_REJECT' ? ` ${cmd.head}` : ''} started`);
        return ok();
      }
      case 'CONFIRM_LINE_CLEARANCE': {
        if (!this.lineClearancePending) return no('no line clearance pending');
        if (this.state !== 'STOPPED' && this.state !== 'ABORTED') return no(`line clearance needs STOPPED or ABORTED (now ${this.state})`);
        const i = this.inp;
        if (i) {
          for (const h of HEAD_LIST) {
            if (i[tagN('DI_BottlePresent', h)]) return no(`bottle still detected at infeed slot ${h}`);
            if (i[tagN('AI_TareIn', h)] > P.emptyCellMaxG) return no(`tare-in cell ${h} still loaded`);
            if (i[tagN('AI_Gross', h)] > P.emptyCellMaxG) return no(`tare-out cell ${h} still loaded`);
          }
        }
        const n = this.inMachine;
        this.counters.cleared += n;
        this.register = emptyRegister();
        this.pendingReject = [];
        this.pendingOutfeed = [];
        this.lineClearancePending = false;
        this.step = 'WAIT';
        this.emit('BATCH', `Line clearance confirmed: ${n} tracked bottle(s) written off as cleared`, { cleared: n });
        return ok(`${n} bottle(s) cleared`);
      }
      default:
        return no('not a machine command');
    }
  }

  private basicPermissives(): string | null {
    const i = this.inp;
    if (!i) return null;
    if (!i.DI_EStopHealthy) return 'E-stop not healthy';
    if (!i.DI_DoorsClosed) return 'guard door open';
    if (!i.DI_AirHealthy) return 'air pressure low';
    if (!i.DI_IndexServoReady) return 'index servo not ready';
    if (!i.DI_PumpReady) return 'pumps not ready';
    if (!i.DI_VisionReady) return 'vision not ready';
    return null;
  }

  startBlocker(): string | null {
    if (this.state !== 'IDLE') return `START needs IDLE (now ${this.state})`;
    if (this.mode !== 'PRODUCTION') return 'machine is in MAINTENANCE mode';
    if (!this.hmiSessionActive) return 'no operator logged in at the HMI';
    if (!this.batch) return 'no batch loaded';
    if (this.lineClearancePending) return 'line clearance not confirmed';
    if (this.batch.target > 0 && this.counters.good >= this.batch.target) return 'batch target already reached';
    const p = this.basicPermissives();
    if (p) return p;
    if (this.alarms.present('ABORT')) return 'abort alarm present';
    if (this.alarms.blockers('HOLD').length) return 'hold alarm present';
    if (this.inp?.DI_TankLowLow) return 'product tank low-low';
    return null;
  }

  private jogBlocker(): string | null {
    if (this.mode !== 'MAINTENANCE') return 'jog needs MAINTENANCE mode';
    if (this.state !== 'STOPPED' && this.state !== 'IDLE') return `jog needs STOPPED or IDLE (now ${this.state})`;
    if (this.jog) return 'a jog is already running';
    const p = this.basicPermissives();
    if (p) return p;
    if (this.alarms.present('ABORT')) return 'abort alarm present';
    return null;
  }

  // ================================================================= scan
  scan(inp: InputImage, dtMs: number, nowMs: number): OutputImage {
    this.inp = inp;
    this.now = nowMs;

    // 1. pushbuttons (STOP always works; START/RESET need an HMI session)
    if (this.stopEdge.update(inp.DI_StopPB) && STOP_FROM.has(this.state)) {
      this.emit('COMMAND', 'Stop pushbutton');
      this.enter('STOPPING');
    }
    if (this.startEdge.update(inp.DI_StartPB)) {
      const why = this.startBlocker();
      if (why) this.emit('REJECTED', `Start pushbutton ignored: ${why}`);
      else {
        this.emit('COMMAND', 'Start pushbutton');
        this.enter('STARTING');
      }
    }
    if (this.resetEdge.update(inp.DI_ResetPB)) {
      if (!this.hmiSessionActive) this.emit('REJECTED', 'Reset pushbutton ignored: no operator logged in');
      else if (this.state === 'ABORTED') this.applyCommand({ type: 'CLEAR', id: 'PB-CLEAR', origin: 'HMI', issuedAtMs: nowMs }, nowMs);
      else if (this.state === 'STOPPED' || this.state === 'COMPLETE') this.applyCommand({ type: 'RESET', id: 'PB-RESET', origin: 'HMI', issuedAtMs: nowMs }, nowMs);
    }

    // 2. alarm conditions
    this.evaluateAlarms(inp);

    // 3. reactions
    this.react();
    this.flushAlarmTransitions();

    // 4. PackML state machine
    this.runStateMachine(inp, dtMs);

    // 5-6. cycle, stations, confirmations
    this.out = safeOutputs();
    this.runConfirmations(inp);
    if (CYCLE_STATES.has(this.state)) this.runCycle(inp);
    else if (this.state === 'RESETTING') this.homing(inp);

    // 7. jog
    if (this.jog) this.runJog(inp);

    // Event alarms raised by steps 5-7 act in this same scan.
    this.react();

    // 8. utilities and stack light
    this.finishOutputs(inp);
    this.flushAlarmTransitions();

    // 9. time accounting
    this.account(dtMs);
    return { ...this.out };
  }

  // ------------------------------------------------------------- alarms
  private evaluateAlarms(i: InputImage): void {
    const producing = PRODUCING.has(this.state) || this.state === 'SUSPENDED';
    const c = (active: boolean, detail: string): AlarmCondition => ({ active, detail });
    let cellFault = '';
    for (const h of HEAD_LIST) {
      for (const [tag, v] of [
        [tagN('AI_TareIn', h), i[tagN('AI_TareIn', h)]],
        [tagN('AI_Gross', h), i[tagN('AI_Gross', h)]],
      ] as const) {
        if (v < P.loadCellMinG || v > P.loadCellMaxG) cellFault = `${tag} = ${v} g`;
      }
    }
    const powered = i.DI_EStopHealthy && i.DI_DoorsClosed;
    const infeedWanted = this.state === 'EXECUTE' || (this.state === 'SUSPENDED' && this.infeedWanted());
    this.alarms.evaluate(
      {
        'ALM-001': c(!i.DI_EStopHealthy, 'E-stop feedback lost'),
        'ALM-002': c(!i.DI_DoorsClosed, 'Guard door open'),
        'ALM-003': c(i.DI_IndexServoFault || (powered && !i.DI_IndexServoReady), 'Index servo drive fault'),
        'ALM-005': c(!i.DI_AirHealthy, 'Air pressure below threshold'),
        'ALM-012': c(i.DI_TankLow, `Tank level ${i.AI_TankLevel.toFixed(1)} %`),
        'ALM-013': c(i.DI_TankLowLow, `Tank level ${i.AI_TankLevel.toFixed(1)} %`),
        'ALM-014': c(infeedWanted && !i.DI_InfeedBottlesOK, 'Fewer than 4 bottles waiting at the infeed'),
        'ALM-015': c(producing && i.DI_OutfeedFull, 'Outfeed table full'),
        'ALM-016': c(producing && !i.DI_CapChuteOK, 'Cap chute below minimum'),
        'ALM-017': c(cellFault !== '', cellFault || 'Load cell in range'),
        'ALM-018': c(i.DI_BottleDown, 'Fallen bottle at the infeed'),
        'ALM-019': c(!i.DI_VisionReady, 'Vision system not ready'),
        'ALM-021': c(powered && !i.DI_PumpReady, 'Pump drives not ready'),
      },
      this.now,
    );
  }

  private raise(id: AlarmId, detail: string): void {
    this.alarms.raiseEvent(id, detail, this.now);
    const a = ALARMS[id].action;
    if (a === 'ABORT') this.pendingAbort ??= id;
    else if (a === 'HOLD') this.pendingHold ??= id;
  }

  private pendingAbort: AlarmId | null = null;
  private pendingHold: AlarmId | null = null;

  /** Alarm reactions. In STOPPED the machine is already at rest: abort alarms block RESET but do not abort. */
  private react(): void {
    const abortId = this.pendingAbort ?? this.alarms.raisedWith('ABORT')?.id ?? null;
    const holdId = this.pendingHold ?? this.alarms.raisedWith('HOLD')?.id ?? null;
    this.pendingAbort = null;
    this.pendingHold = null;
    if (abortId && !ABORT_IMMUNE.has(this.state)) {
      if (this.state === 'STOPPED') this.jog = null;
      else {
        this.abort(abortId);
        return;
      }
    }
    if (holdId) {
      if (this.state === 'EXECUTE' || this.state === 'UNHOLDING' || this.state === 'COMPLETING') this.enter('HOLDING', `${holdId} ${ALARMS[holdId].title}`);
      else if (this.state === 'SUSPENDED' || this.state === 'STARTING') this.enter('HELD', `${holdId} ${ALARMS[holdId].title}`);
    }
  }

  private flushAlarmTransitions(): void {
    for (const t of this.alarms.drainTransitions()) {
      const def = ALARMS[t.id];
      this.emit(t.kind === 'ACKNOWLEDGED' ? 'ACK' : 'ALARM', `${t.id} ${t.kind.toLowerCase()}: ${def.title}${t.kind === 'RAISED' ? ` (${t.detail})` : ''}`, { alarm: t.id, transition: t.kind, action: def.action });
    }
  }

  private abort(id: AlarmId): void {
    const tracked = this.inMachine > 0 || this.step === 'INDEX' || this.step === 'WORK';
    this.enter('ABORTING', `${id} ${ALARMS[id].title}`);
    if (tracked) this.lineClearancePending = true;
    this.step = 'WAIT';
    this.fill = { phase: 'IDLE', t0: 0, heads: [], doseTimeout: 0 };
    this.cap = { phase: 'IDLE', t0: 0 };
    this.rej = { phase: 'IDLE', t0: 0, heads: [] };
    this.jog = null;
    for (const p of [...this.pendingReject, ...this.pendingOutfeed]) p.deadline = Number.POSITIVE_INFINITY;
  }

  // -------------------------------------------------------- state machine
  private enter(s: PackMLState, why?: string): void {
    if (s === this.state) return;
    const from = this.state;
    this.state = s;
    this.stateEnteredMs = this.now;
    if (s === 'EXECUTE' || s === 'COMPLETING') this.stepEnteredMs = this.now;
    this.emit('STATE', `${from} → ${s}${why ? ` (${why})` : ''}`, { from, to: s });
    if (s === 'EXECUTE' && !this.batchStarted) this.batchStarted = true;
  }

  private infeedWanted(): boolean {
    const t = this.batch?.target ?? 0;
    return t === 0 || this.counters.good + this.pendingGood < t;
  }

  private suspendReason(i: InputImage): AlarmId | null {
    if (i.DI_TankLowLow) return 'ALM-013';
    if (!i.DI_CapChuteOK) return 'ALM-016';
    if (i.DI_OutfeedFull) return 'ALM-015';
    if (this.infeedWanted() && !i.DI_InfeedBottlesOK) return 'ALM-014';
    return null;
  }

  private runStateMachine(i: InputImage, dtMs: number): void {
    const inState = this.now - this.stateEnteredMs;
    switch (this.state) {
      case 'RESETTING': {
        const homed = i.DI_IndexInPosition && i.DI_NozzleBeamUp && i.DI_CapperUp && i.DI_RejectPushersHome;
        const p = this.basicPermissives();
        if (inState >= P.resettingMinMs && homed && !p) this.enter('IDLE');
        else if (inState >= P.resettingTimeoutMs) {
          this.raise('ALM-022', `RESETTING: ${p ?? 'machine did not reach home position'}`);
          this.enter('STOPPED', 'reset check failed');
        }
        break;
      }
      case 'STARTING': {
        const p = this.basicPermissives() ?? (i.DI_TankLowLow ? 'product tank low-low' : null) ?? (!this.hmiSessionActive ? 'operator logged out' : null);
        if (p) {
          this.raise('ALM-022', `STARTING: ${p}`);
          this.enter('STOPPED', 'start check failed');
        } else if (inState >= P.startingMs) this.enter('EXECUTE');
        break;
      }
      case 'EXECUTE':
        if (this.step === 'WAIT') {
          if (!this.infeedWanted()) {
            this.enter('COMPLETING', 'batch target covered, running out');
            break;
          }
          const s = this.suspendReason(i);
          if (s) {
            this.suspendClearMs = 0;
            this.enter('SUSPENDED', ALARMS[s].title);
          }
        }
        break;
      case 'SUSPENDED':
        if (this.suspendReason(i)) this.suspendClearMs = 0;
        else {
          this.suspendClearMs += dtMs;
          if (this.suspendClearMs >= P.suspendResumeMs) this.enter('EXECUTE', 'condition clear');
        }
        break;
      case 'HOLDING':
        if (this.step === 'WAIT' || this.step === 'SETTLE') this.enter('HELD');
        break;
      case 'UNHOLDING':
        if (inState >= P.unholdingMs) this.enter('EXECUTE');
        break;
      case 'COMPLETING':
        if (this.step === 'WAIT' && this.registerEmptyAndNoPending()) this.enter('COMPLETE', `${this.counters.good} good, ${this.counters.rejected} rejected`);
        break;
      case 'STOPPING':
        if (this.step === 'WAIT' || this.step === 'SETTLE') this.enter('STOPPED');
        break;
      case 'ABORTING':
        if (inState >= P.abortingMs) this.enter('ABORTED');
        break;
      case 'CLEARING':
        if (inState >= P.clearingMs) this.enter('STOPPED');
        break;
      default:
        break;
    }
  }

  private registerEmptyAndNoPending(): boolean {
    return this.inMachine === 0;
  }

  private homing(i: InputImage): void {
    // Finish a partial index move so the pitch conveyor is in position.
    this.out.DO_IndexStart = !i.DI_IndexInPosition;
  }

  // ---------------------------------------------------------------- cycle
  private setStep(s: CycleStep): void {
    this.step = s;
    this.stepEnteredMs = this.now;
  }

  private runCycle(i: InputImage): void {
    const producing = PRODUCING.has(this.state);
    const inStep = this.now - this.stepEnteredMs;
    switch (this.step) {
      case 'WAIT': {
        if (!producing) break;
        const minCycle = 60_000 / this.setpoints.cycleRateLimit;
        const ready = i.DI_IndexInPosition && i.DI_NozzleBeamUp && i.DI_CapperUp && i.DI_RejectPushersHome && HEAD_LIST.every((h) => !i[tagN('DI_PumpBusy', h)]);
        if (!ready || this.now - this.lastIndexStartMs < minCycle) break;
        if (this.suspendReason(i)) break; // EXECUTE suspends (next scan); COMPLETING just waits
        const infeed = this.state === 'EXECUTE' && this.infeedWanted() && i.DI_InfeedBottlesOK;
        if (this.state === 'COMPLETING' && this.registerCount === 0) break;
        // Good bottles at discharge leave on this index: expect them at the outfeed.
        const dis = this.register[G.DISCHARGE]!;
        for (let k = 0; k < HEADS; k++) {
          const r = dis[k];
          if (r) {
            this.pendingOutfeed.push({ rec: r, deadline: this.now + P.outfeedConfirmWindowMs });
            dis[k] = null;
          }
        }
        if (this.lastIndexStartMs > 0) this.lastCycleMs = this.now - this.lastIndexStartMs;
        this.lastIndexStartMs = this.now;
        this.sawMoving = false;
        this.infeedThisIndex = infeed;
        this.setStep('INDEX');
        break;
      }
      case 'INDEX': {
        this.out.DO_IndexStart = true;
        this.out.DO_InfeedEnable = this.infeedThisIndex;
        if (!i.DI_IndexInPosition) this.sawMoving = true;
        if (this.sawMoving && i.DI_IndexInPosition) {
          this.out.DO_IndexStart = false;
          this.shiftRegister(i);
          this.setStep('SETTLE');
        } else if (inStep >= P.indexTimeoutMs) {
          this.raise('ALM-004', `index not in position after ${P.indexTimeoutMs} ms`);
        }
        break;
      }
      case 'SETTLE':
        if (producing && inStep >= P.settleMs) {
          this.fill = { phase: 'IDLE', t0: this.now, heads: [], doseTimeout: 0 };
          this.cap = { phase: 'IDLE', t0: this.now };
          this.rej = { phase: 'IDLE', t0: this.now, heads: [] };
          this.startWork(i);
          this.setStep('WORK');
        }
        break;
      case 'WORK':
        this.runFill(i);
        this.runCap(i);
        this.runReject(i);
        if (this.fill.phase === 'DONE' && this.cap.phase === 'DONE' && this.rej.phase === 'DONE') this.setStep('WAIT');
        break;
    }
  }

  private infeedThisIndex = false;

  private shiftRegister(i: InputImage): void {
    for (let g = GROUPS - 1; g > 0; g--) this.register[g] = this.register[g - 1]!;
    const g0: Array<BottleRecord | null> = Array<BottleRecord | null>(HEADS).fill(null);
    let loaded = 0;
    for (const h of HEAD_LIST) {
      if (i[tagN('DI_BottlePresent', h)]) {
        g0[h - 1] = { id: this.nextBottleId++, head: h, tareG: null, filled: false, doseMl: null, corrGen: 0, grossG: null, netG: null, capTorque: null, visionOk: null, reject: null };
        loaded += 1;
      }
    }
    this.register[0] = g0;
    this.counters.loaded += loaded;
    this.counters.cycles += 1;
    this.emit('CYCLE', `Index ${this.counters.cycles}: ${loaded} bottle(s) in, ${this.registerCount} tracked`, { cycle: this.counters.cycles, loaded });
  }

  private setReject(r: BottleRecord, reason: RejectReason): void {
    if (r.reject === null) r.reject = reason;
  }

  /** Instant stations (tare-in, tare-out, vision) read their inputs once the cells have settled. */
  private startWork(i: InputImage): void {
    const recipe = this.batch?.recipe;
    if (!recipe) return;
    // Tare-in
    for (const h of HEAD_LIST) {
      const r = this.register[G.TARE_IN]![h - 1];
      if (!r) continue;
      const t = i[tagN('AI_TareIn', h)];
      r.tareG = r2(t);
      if (t < recipe.tareMinG || t > recipe.tareMaxG) {
        this.setReject(r, 'TARE');
        this.emit('REJECT', `Bottle ${r.id} (head ${h}) tare ${t.toFixed(2)} g outside ${recipe.tareMinG}…${recipe.tareMaxG} g`, { bottle: r.id, reason: 'TARE' });
      }
    }
    // Vision
    for (const h of HEAD_LIST) {
      const r = this.register[G.VISION]![h - 1];
      if (!r) continue;
      r.visionOk = i[tagN('DI_VisCapOK', h)];
      if (!r.visionOk) {
        const first = r.reject === null;
        this.setReject(r, 'CAP_VISION');
        if (first) this.emit('REJECT', `Bottle ${r.id} (head ${h}) cap not seen straight by vision`, { bottle: r.id, reason: 'CAP_VISION' });
      }
    }
    // Tare-out check-weigher + weight control
    const target = recipe.fillVolumeMl * (1 + this.setpoints.fillTrimPct / 100) * recipe.densityGPerMl;
    const nominal = nominalNetG(recipe);
    const tol = recipe.tolerancePct / 100;
    for (const h of HEAD_LIST) {
      const r = this.register[G.TARE_OUT]![h - 1];
      if (!r || r.tareG === null || !r.filled) continue;
      const gross = i[tagN('AI_Gross', h)];
      if (gross < P.loadCellMinG || gross > P.loadCellMaxG) continue;
      r.grossG = r2(gross);
      const net = gross - r.tareG - recipe.capMassG;
      r.netG = r2(net);
      const errNom = (net - nominal) / nominal;
      const inTol = Math.abs(errNom) <= tol;
      const n = this.nozzles[h - 1]!;
      const priorReject = r.reject !== null;
      if (!inTol) {
        const reason: RejectReason = errNom < 0 ? 'UNDERFILL' : 'OVERFILL';
        if (!priorReject) this.emit('REJECT', `Bottle ${r.id} (nozzle ${h}) net ${net.toFixed(2)} g, ${(errNom * 100).toFixed(2)} % from nominal`, { bottle: r.id, reason });
        this.setReject(r, reason);
      }
      if (priorReject) continue; // cap / tare rejects say nothing about the nozzle
      n.lastNetG = r2(net);
      const s = n.stats;
      s.n += 1;
      const d = net - s.mean;
      s.mean += d / s.n;
      s.m2 += d * (net - s.mean);
      s.min = s.n === 1 ? net : Math.min(s.min, net);
      s.max = s.n === 1 ? net : Math.max(s.max, net);
      this.weightLog.push({ seq: ++this.weightSeq, tMs: this.now, head: h, netG: r2(net), ok: inTol });
      if (this.weightLog.length > 240) this.weightLog.shift();
      if (inTol) n.consecutiveRejects = 0;
      else {
        n.consecutiveRejects += 1;
        if (n.consecutiveRejects >= P.consecutiveRejectLimit) {
          this.holdNozzles.add(h);
          this.raise('ALM-010', `nozzle ${h}: ${n.consecutiveRejects} consecutive weight rejects`);
        }
      }
      if (this.setpoints.weightControl === 1 && r.corrGen === n.generation) this.weightControl(h, (net - target) / target, !inTol);
    }
  }

  private weightControl(h: Head, err: number, coarse: boolean): void {
    const n = this.nozzles[h - 1]!;
    const buf = this.wcBuffer[h - 1]!;
    let e: number | null = null;
    let gain: number = P.wcGainFine;
    if (coarse) {
      e = err;
      gain = P.wcGainCoarse;
    } else {
      buf.push(err);
      if (buf.length >= P.wcSamples) {
        const m = buf.reduce((a, b) => a + b, 0) / buf.length;
        this.wcBuffer[h - 1] = [];
        if (Math.abs(m) > P.wcDeadband) e = m;
      }
    }
    if (e === null) return;
    const old = n.correction;
    let c = old / (1 + gain * e);
    let limited = false;
    if (c > 1 + P.wcLimit) {
      c = 1 + P.wcLimit;
      limited = true;
    } else if (c < 1 - P.wcLimit) {
      c = 1 - P.wcLimit;
      limited = true;
    }
    n.correction = Math.round(c * 10000) / 10000;
    n.generation += 1;
    this.wcBuffer[h - 1] = [];
    this.emit('WEIGHT', `Nozzle ${h} correction ${old.toFixed(4)} → ${n.correction.toFixed(4)} (error ${(e * 100).toFixed(2)} %, ${coarse ? 'coarse' : 'fine'})`, { head: h, correction: n.correction });
    if (limited) {
      this.holdNozzles.add(h);
      this.raise('ALM-011', `nozzle ${h} correction at ${((n.correction - 1) * 100).toFixed(1)} %`);
    }
  }

  private runFill(i: InputImage): void {
    const f = this.fill;
    const recipe = this.batch?.recipe;
    const t = this.now - f.t0;
    switch (f.phase) {
      case 'IDLE': {
        const grp = this.register[G.FILL]!;
        const heads = HEAD_LIST.filter((h) => grp[h - 1] && grp[h - 1]!.reject === null && !grp[h - 1]!.filled);
        this.counters.skippedDoses += HEADS - heads.length;
        if (!recipe || heads.length === 0) {
          f.phase = 'DONE';
          return;
        }
        this.fill = { phase: 'DIVE', t0: this.now, heads, doseTimeout: 0 };
        this.out.DO_NozzleDive = true;
        return;
      }
      case 'DIVE':
        this.out.DO_NozzleDive = true;
        if (i.DI_NozzleBeamDown) {
          let maxVol = 0;
          for (const h of f.heads) {
            const vol = this.doseVolume(h);
            maxVol = Math.max(maxVol, vol);
            const r = this.register[G.FILL]![h - 1]!;
            r.filled = true;
            r.doseMl = r2(vol);
            r.corrGen = this.nozzles[h - 1]!.generation;
          }
          f.phase = 'DOSE';
          f.t0 = this.now;
          f.doseTimeout = (maxVol / P.pumpNominalFlowMlPerS) * 1000 + P.doseTimeoutMarginMs;
          this.setDoseOutputs(f.heads, true);
        } else if (t >= P.nozzleTimeoutMs) this.raise('ALM-006', `beam not down after ${P.nozzleTimeoutMs} ms`);
        return;
      case 'DOSE': {
        this.out.DO_NozzleDive = true;
        const busy = f.heads.some((h) => i[tagN('DI_PumpBusy', h)]);
        this.setDoseOutputs(f.heads, true);
        if (t >= 60 && !busy) {
          this.setDoseOutputs(f.heads, false);
          f.phase = 'UP';
          f.t0 = this.now;
        } else if (t >= f.doseTimeout) this.raise('ALM-021', `dose not finished after ${Math.round(f.doseTimeout)} ms`);
        return;
      }
      case 'UP':
        this.out.DO_NozzleDive = false;
        if (i.DI_NozzleBeamUp) f.phase = 'DONE';
        else if (t >= P.nozzleTimeoutMs) this.raise('ALM-006', `beam not up after ${P.nozzleTimeoutMs} ms`);
        return;
      case 'DONE':
        return;
    }
  }

  private doseVolume(h: Head): number {
    const recipe = this.batch!.recipe;
    return recipe.fillVolumeMl * (1 + this.setpoints.fillTrimPct / 100) * this.nozzles[h - 1]!.correction;
  }

  private setDoseOutputs(heads: Head[], on: boolean): void {
    for (const h of heads) {
      this.out[tagN('DO_PumpDose', h)] = on;
      this.out[tagN('AO_PumpVolume', h)] = r2(this.doseVolume(h));
    }
  }

  private runCap(i: InputImage): void {
    const c = this.cap;
    const recipe = this.batch?.recipe;
    const t = this.now - c.t0;
    switch (c.phase) {
      case 'IDLE': {
        const any = this.register[G.CAP]!.some((r) => r !== null);
        if (!any || !recipe) {
          c.phase = 'DONE';
          return;
        }
        this.cap = { phase: 'DOWN', t0: this.now };
        this.out.DO_CapperDown = true;
        return;
      }
      case 'DOWN':
        this.out.DO_CapperDown = true;
        if (i.DI_CapperDown) {
          c.phase = 'SPIN';
          c.t0 = this.now;
          this.out.DO_CapperSpin = true;
        } else if (t >= P.capperTimeoutMs) this.raise('ALM-007', `capper not down after ${P.capperTimeoutMs} ms`);
        return;
      case 'SPIN':
        this.out.DO_CapperDown = true;
        this.out.DO_CapperSpin = true;
        if (t >= P.capSpinMs + 60) {
          for (const h of HEAD_LIST) {
            const r = this.register[G.CAP]![h - 1];
            if (!r || !recipe) continue;
            const tq = i[tagN('AI_CapTorque', h)];
            r.capTorque = r2(tq);
            if (tq < recipe.torqueMinNcm || tq > recipe.torqueMaxNcm) {
              const first = r.reject === null;
              this.setReject(r, 'CAP_TORQUE');
              if (first) this.emit('REJECT', `Bottle ${r.id} (spindle ${h}) torque ${tq.toFixed(1)} N·cm outside ${recipe.torqueMinNcm}…${recipe.torqueMaxNcm}`, { bottle: r.id, reason: 'CAP_TORQUE' });
            }
          }
          this.out.DO_CapperSpin = false;
          c.phase = 'UP';
          c.t0 = this.now;
        }
        return;
      case 'UP':
        if (i.DI_CapperUp) c.phase = 'DONE';
        else if (t >= P.capperTimeoutMs) this.raise('ALM-007', `capper not up after ${P.capperTimeoutMs} ms`);
        return;
      case 'DONE':
        return;
    }
  }

  private runReject(i: InputImage): void {
    const j = this.rej;
    const t = this.now - j.t0;
    switch (j.phase) {
      case 'IDLE': {
        const grp = this.register[G.DISCHARGE]!;
        const heads = HEAD_LIST.filter((h) => grp[h - 1] && grp[h - 1]!.reject !== null);
        if (heads.length === 0) {
          j.phase = 'DONE';
          return;
        }
        for (const h of heads) {
          this.pendingReject.push({ rec: grp[h - 1]!, deadline: this.now + P.rejectConfirmWindowMs });
          grp[h - 1] = null;
        }
        this.rej = { phase: 'PUSH', t0: this.now, heads };
        for (const h of heads) this.out[tagN('DO_RejectPush', h)] = true;
        return;
      }
      case 'PUSH':
        for (const h of j.heads) this.out[tagN('DO_RejectPush', h)] = true;
        if (t >= 250) {
          j.phase = 'CONFIRM';
          j.t0 = this.now;
        }
        return;
      case 'CONFIRM':
        if (this.pendingReject.length === 0 && i.DI_RejectPushersHome) j.phase = 'DONE';
        return;
      case 'DONE':
        return;
    }
  }

  private runConfirmations(i: InputImage): void {
    if (this.rejectEdge.update(i.DI_RejectConfirm)) {
      const p = this.pendingReject.shift();
      if (p && p.rec.reject) {
        this.counters.rejected += 1;
        this.counters.rejectsByReason[p.rec.reject] += 1;
        this.emit('COUNT', `Reject confirmed: bottle ${p.rec.id} (${p.rec.reject})`, { bottle: p.rec.id, reason: p.rec.reject });
      } else this.emit('PLANT', 'Reject chute pulse with no rejected bottle expected');
    }
    if (this.outfeedEdge.update(i.DI_OutfeedCount)) {
      const p = this.pendingOutfeed.shift();
      if (p) {
        this.counters.good += 1;
        this.emit('COUNT', `Good bottle ${p.rec.id} confirmed at outfeed`, { bottle: p.rec.id });
      } else this.raise('ALM-009', 'outfeed pulse with no good bottle expected');
    }
    const r0 = this.pendingReject[0];
    if (r0 && this.now > r0.deadline) {
      r0.deadline = Number.POSITIVE_INFINITY;
      this.raise('ALM-008', `bottle ${r0.rec.id} (head ${r0.rec.head}) not seen in the reject chute`);
    }
    const o0 = this.pendingOutfeed[0];
    if (o0 && this.now > o0.deadline) {
      o0.deadline = Number.POSITIVE_INFINITY;
      this.raise('ALM-009', `bottle ${o0.rec.id} not counted at the outfeed`);
    }
  }

  // ------------------------------------------------------------------ jog
  private runJog(i: InputImage): void {
    const j = this.jog!;
    const t = this.now - j.t0;
    const done = (): void => {
      this.emit('COMMAND', `Jog ${j.kind} finished`);
      this.jog = null;
    };
    if (this.state !== 'STOPPED' && this.state !== 'IDLE') {
      this.jog = null;
      return;
    }
    switch (j.kind) {
      case 'INDEX':
        this.out.DO_IndexStart = true;
        if (!i.DI_IndexInPosition) j.sawMoving = true;
        if (j.sawMoving && i.DI_IndexInPosition) {
          this.out.DO_IndexStart = false;
          done();
        } else if (t >= P.indexTimeoutMs) {
          this.raise('ALM-004', 'jog index not in position');
          this.jog = null;
        }
        break;
      case 'NOZZLE':
      case 'CAPPER': {
        const down = j.kind === 'NOZZLE' ? i.DI_NozzleBeamDown : i.DI_CapperDown;
        const up = j.kind === 'NOZZLE' ? i.DI_NozzleBeamUp : i.DI_CapperUp;
        const limit = j.kind === 'NOZZLE' ? P.nozzleTimeoutMs : P.capperTimeoutMs;
        const alarm: AlarmId = j.kind === 'NOZZLE' ? 'ALM-006' : 'ALM-007';
        if (j.phase === 'OUT') {
          if (j.kind === 'NOZZLE') this.out.DO_NozzleDive = true;
          else this.out.DO_CapperDown = true;
          if (down) {
            j.phase = 'BACK';
            j.t0 = this.now;
          } else if (t >= limit) {
            this.raise(alarm, `jog ${j.kind.toLowerCase()} did not reach down`);
            this.jog = null;
          }
        } else if (up) done();
        else if (t >= limit) {
          this.raise(alarm, `jog ${j.kind.toLowerCase()} did not return`);
          this.jog = null;
        }
        break;
      }
      case 'REJECT':
        if (t < P.jogPusherMs) this.out[tagN('DO_RejectPush', j.head!)] = true;
        else if (i.DI_RejectPushersHome) done();
        else if (t >= P.jogPusherMs + 600) {
          this.raise('ALM-008', `pusher ${j.head} did not return home`);
          this.jog = null;
        }
        break;
    }
  }

  // -------------------------------------------------------------- outputs
  private finishOutputs(i: InputImage): void {
    const aborted = this.state === 'ABORTING' || this.state === 'ABORTED';
    if (aborted) this.out = safeOutputs();
    // Product tank inlet: hysteresis between 40 % and 80 %.
    if (!aborted) {
      if (i.AI_TankLevel < P.tankInletOpenPct) this.tankInlet = true;
      else if (i.AI_TankLevel > P.tankInletClosePct) this.tankInlet = false;
    } else this.tankInlet = false;
    this.out.DO_TankInletValve = this.tankInlet;
    this.out.DO_OutfeedRun = !aborted;
    const highAlarm = this.alarms.hasPresent(SEVERITY_RANK.HIGH);
    this.out.DO_LampRed = aborted || highAlarm;
    this.out.DO_LampGreen = this.state === 'EXECUTE' || this.state === 'COMPLETING';
    this.out.DO_LampAmber = ACTING_STATES.has(this.state) || this.state === 'HELD' || this.state === 'SUSPENDED' || this.state === 'COMPLETE';
    this.out.DO_Buzzer = this.alarms.hasUnacknowledged(SEVERITY_RANK.MEDIUM);

    const p = this.permissives;
    p.eStop = i.DI_EStopHealthy;
    p.doors = i.DI_DoorsClosed;
    p.air = i.DI_AirHealthy;
    p.indexServo = i.DI_IndexServoReady && !i.DI_IndexServoFault;
    p.pumps = i.DI_PumpReady;
    p.vision = i.DI_VisionReady;
    p.tank = !i.DI_TankLowLow;
    p.noAbortAlarm = !this.alarms.present('ABORT');
    p.noHoldAlarm = this.alarms.blockers('HOLD').length === 0;
    p.lineClear = !this.lineClearancePending;
    p.batchLoaded = this.batch !== null;
    p.hmiSession = this.hmiSessionActive;
    p.production = this.mode === 'PRODUCTION';
  }

  private tankInlet = false;
  private oeeIdealBpm = 0;

  private account(dtMs: number): void {
    if (!this.batch || !this.batchStarted || this.state === 'COMPLETE') return;
    const o = this.oeeMs;
    o.planned += dtMs;
    if (this.state === 'EXECUTE' || this.state === 'COMPLETING') o.run += dtMs;
    else if (this.state === 'HOLDING' || this.state === 'HELD' || this.state === 'UNHOLDING') o.held += dtMs;
    else if (this.state === 'SUSPENDED') o.suspended += dtMs;
    else o.down += dtMs;
  }

  oee(): OeeFigures {
    const o = this.oeeMs;
    const out = this.counters.good + this.counters.rejected;
    const idealMs = this.oeeIdealBpm > 0 ? 60_000 / this.oeeIdealBpm : 0;
    const availability = o.planned > 0 ? o.run / o.planned : 0;
    const performance = o.run > 0 ? Math.min(1, (out * idealMs) / o.run) : 0;
    const quality = out > 0 ? this.counters.good / out : 0;
    return {
      plannedMs: o.planned,
      runMs: o.run,
      heldMs: o.held,
      suspendedMs: o.suspended,
      downMs: o.down,
      availability,
      performance,
      quality,
      oee: availability * performance * quality,
    };
  }

  stationStatus(): StationStatus {
    const m = (p: string): StationStep => (p === 'IDLE' ? 'IDLE' : p === 'DONE' ? 'DONE' : 'BUSY');
    return { fill: m(this.fill.phase), cap: m(this.cap.phase), reject: m(this.rej.phase) };
  }

  get outputs(): OutputImage {
    return { ...this.out };
  }

  // --------------------------------------------------------------- events
  private emit(kind: TraceKind, message: string, data?: ControllerEvent['data']): void {
    this.events.push({ kind, message, ...(data ? { data } : {}) });
  }

  drainEvents(): ControllerEvent[] {
    const e = this.events;
    this.events = [];
    return e;
  }
}
