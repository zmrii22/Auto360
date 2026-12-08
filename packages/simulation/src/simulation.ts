/**
 * Single fixed-step pipeline:
 *
 *   commands (between ticks) → plant.sense() → controller.scan()
 *   → plant.actuate() → gmp.tick() → trace
 *
 * Commands are routed by layer: machine commands pass the GMP role check
 * and then go to the controller; GMP commands (login, batch, signature)
 * stay in the GMP layer; plant commands act on the simulated machine.
 * Every command is audited. Passwords never reach the trace: LOGIN and
 * SIGN_BATCH are recorded with the password redacted and the verification
 * result attached, and replay trusts that recorded result.
 */
import {
  DEFAULT_SETPOINTS,
  RECIPES,
  TIMING,
  commandLayer,
  describeCommand,
  safeOutputs,
  validateCommand,
  type Command,
  type CommandBody,
  type CommandOrigin,
  type CommandResult,
  type InputImage,
  type IoTag,
  type OutputImage,
  type Recipe,
  type Setpoints,
  type SimSnapshot,
  type TraceEvent,
  type TraceKind,
} from '@autoline/contracts';
import { VirtualController } from '@autoline/controller';
import { Plant } from '@autoline/mechanics';
import { GmpLayer } from './gmp.ts';
import { fnv1a } from './hash.ts';

export interface SimulationOptions {
  seed: number;
  setpoints?: Partial<Setpoints>;
  traceLimit?: number;
  /** Replay mode: trust the recorded verification result of LOGIN / SIGN_BATCH. */
  replay?: boolean;
}

export interface RecordedCommand {
  tick: number;
  command: Command;
  result: CommandResult;
}

export interface TraceFile {
  format: 'olf4-trace';
  version: 1;
  disclaimer: string;
  seed: number;
  setpoints: Setpoints;
  ticks: number;
  tickMs: number;
  commands: RecordedCommand[];
  events: TraceEvent[];
  logicalHash: string;
  finalCounters: SimSnapshot['counters'];
}

const LOGICAL_KINDS: ReadonlySet<TraceKind> = new Set<TraceKind>(['STATE', 'ALARM', 'COUNT', 'REJECT', 'WEIGHT', 'BATCH', 'REJECTED', 'MODE', 'CYCLE']);
const REDACTED = '***';

export class Simulation {
  readonly seed: number;
  readonly initialSetpoints: Setpoints;
  readonly controller: VirtualController;
  readonly plant: Plant;
  readonly gmp: GmpLayer;
  readonly replayMode: boolean;
  tick = 0;
  timeMs = 0;
  private events: TraceEvent[] = [];
  private seq = 0;
  private cmdSeq = 0;
  private commandLog: RecordedCommand[] = [];
  private lastInputs: InputImage;
  private lastOutputs: OutputImage = safeOutputs();
  private lastTransition: Partial<Record<IoTag, number>> = {};
  private traceLimit: number;
  private logicalAcc = 0x811c9dc5;
  private listeners = new Set<(e: TraceEvent) => void>();
  /** Product in the machine; the plant keeps the last recipe after a batch ends. */
  private productRecipe: Recipe = RECIPES['R-100'];

  constructor(opts: SimulationOptions) {
    this.seed = opts.seed >>> 0;
    this.replayMode = opts.replay ?? false;
    this.initialSetpoints = { ...DEFAULT_SETPOINTS, ...opts.setpoints };
    this.controller = new VirtualController(this.initialSetpoints);
    this.plant = new Plant(this.seed, () => {
      if (this.controller.batch) this.productRecipe = this.controller.batch.recipe;
      return this.productRecipe;
    });
    this.gmp = new GmpLayer(this.controller, (k, m, d) => this.record(k, m, d));
    this.traceLimit = opts.traceLimit ?? 200_000;
    this.lastInputs = this.plant.sense();
    this.record('STATE', `Simulation initialised (seed ${this.seed}). SIMULATED MACHINE: not connected to any equipment`, { seed: this.seed });
  }

  // ---------------------------------------------------------------- commands

  submit(body: CommandBody, origin: CommandOrigin = 'HMI'): CommandResult {
    const raw = { ...body, id: `${origin}-${++this.cmdSeq}`, origin, issuedAtMs: this.timeMs };
    return this.submitRaw(raw);
  }

  /** Accepts untrusted input (e.g. from a loaded file); validates before routing. */
  submitRaw(raw: unknown): CommandResult {
    const v = validateCommand(raw);
    if (!v.ok) {
      const id = typeof raw === 'object' && raw && 'id' in raw ? String((raw as { id: unknown }).id) : 'invalid';
      this.record('REJECTED', `Invalid command: ${v.error}`);
      return { commandId: id, type: 'INVALID', accepted: false, reason: v.error, atMs: this.timeMs };
    }
    const cmd = v.command;
    const layer = commandLayer(cmd.type);
    let result: CommandResult;
    let stored: Command = cmd;

    if (layer === 'gmp') {
      if (cmd.type === 'LOGIN' || cmd.type === 'SIGN_BATCH') {
        const verified = this.replayMode && cmd.verified !== undefined ? cmd.verified : this.gmp.checkPassword(cmd.username, cmd.password);
        result = this.gmp.handle(cmd, this.timeMs, this.replayMode);
        stored = { ...cmd, password: REDACTED, verified };
      } else result = this.gmp.handle(cmd, this.timeMs, this.replayMode);
      if (result.accepted) this.gmp.touch(this.timeMs);
    } else if (layer === 'machine') {
      const auth = this.gmp.authorize(cmd);
      if (!auth.ok) {
        result = { commandId: cmd.id, type: cmd.type, accepted: false, reason: auth.reason, atMs: this.timeMs };
        this.record('REJECTED', `${describeCommand(cmd)} denied: ${auth.reason}`);
        this.gmp.recordMachine(cmd, result, true);
      } else {
        const old = cmd.type === 'SET_PARAM' ? this.controller.setpoints[cmd.key] : undefined;
        result = this.controller.applyCommand(cmd, this.timeMs);
        this.gmp.recordMachine(cmd, result, false, old);
        this.gmp.touch(this.timeMs);
      }
    } else {
      result = this.applyPlantCommand(cmd);
      this.gmp.recordPlant(cmd, result);
    }

    this.commandLog.push({ tick: this.tick, command: stored, result });
    this.record('COMMAND', `${cmd.origin} ${describeCommand(cmd)} → ${result.accepted ? 'accepted' : 'REJECTED'}${result.reason ? `: ${result.reason}` : ''}`, {
      command: cmd.type,
      accepted: result.accepted,
    });
    this.flushSubEvents();
    return result;
  }

  private applyPlantCommand(cmd: Command): CommandResult {
    const base = { commandId: cmd.id, type: cmd.type, atMs: this.timeMs };
    let r: { accepted: true; note?: string } | { accepted: false; reason: string };
    switch (cmd.type) {
      case 'INJECT_FAULT':
        r = this.plant.inject(cmd.fault);
        break;
      case 'CLEAR_FAULT':
        r = this.plant.clear(cmd.fault);
        break;
      case 'HOLD_PUSHBUTTON':
        r = this.plant.holdButton(cmd.button, cmd.durationMs);
        break;
      case 'REMOVE_BOTTLES': {
        const st = this.controller.state;
        r = st === 'STOPPED' || st === 'ABORTED' || st === 'IDLE' || st === 'COMPLETE' || st === 'HELD' ? this.plant.removeBottles() : { accepted: false, reason: `machine must be at rest (now ${st})` };
        break;
      }
      default:
        r = { accepted: false, reason: 'not a plant command' };
    }
    return r.accepted ? { ...base, accepted: true, ...(r.note ? { reason: r.note } : {}) } : { ...base, accepted: false, reason: r.reason };
  }

  // -------------------------------------------------------------------- step

  step(): void {
    const dt = TIMING.tickMs;
    const inputs = this.plant.sense();
    const outputs = this.controller.scan(inputs, dt, this.timeMs);
    this.plant.actuate(outputs, dt);
    this.trackTransitions(inputs, outputs);
    this.flushSubEvents();
    this.gmp.tick(this.timeMs);
    this.tick += 1;
    this.timeMs += dt;
  }

  runFor(ms: number): void {
    const n = Math.round(ms / TIMING.tickMs);
    for (let i = 0; i < n; i++) this.step();
  }

  /** Steps until predicate is true. Returns true if satisfied within timeout. */
  runUntil(pred: (s: Simulation) => boolean, timeoutMs: number): boolean {
    const end = this.timeMs + timeoutMs;
    while (this.timeMs < end) {
      if (pred(this)) return true;
      this.step();
    }
    return pred(this);
  }

  // ---------------------------------------------------------------- snapshot

  snapshot(): SimSnapshot {
    const c = this.controller;
    const alarms = c.alarms.list();
    return {
      source: 'TS_SIMULATOR',
      seed: this.seed,
      tick: this.tick,
      simulationTimeMs: this.timeMs,
      state: c.state,
      stateEnteredMs: c.stateEnteredMs,
      mode: c.mode,
      step: c.step,
      stepEnteredMs: c.stepEnteredMs,
      stations: c.stationStatus(),
      lastCycleMs: c.lastCycleMs,
      inputs: { ...this.lastInputs },
      outputs: { ...this.lastOutputs },
      register: c.register.map((g) => g.map((r) => (r ? { ...r } : null))),
      counters: structuredClone(c.counters),
      pendingGood: c.pendingGood,
      nozzles: structuredClone(c.nozzles),
      weightLog: [...c.weightLog],
      batch: c.batch ? { ...c.batch } : null,
      setpoints: { ...c.setpoints },
      activeAlarmIds: alarms.map((a) => a.id),
      alarms,
      permissives: { ...c.permissives },
      lineClearancePending: c.lineClearancePending,
      hmiSessionActive: c.hmiSessionActive,
      oee: c.oee(),
      plant: this.plant.snapshot(),
      gmp: this.gmp.snapshot(),
      lastTransitionMs: { ...this.lastTransition },
      lastEventSequence: this.seq,
    };
  }

  // ------------------------------------------------------------------- trace

  get trace(): readonly TraceEvent[] {
    return this.events;
  }

  get commands(): readonly RecordedCommand[] {
    return this.commandLog;
  }

  /** Fingerprint of the logical event stream (states, alarms, counts, rejects, weights). */
  get logicalHash(): string {
    return (this.logicalAcc >>> 0).toString(16).padStart(8, '0');
  }

  onEvent(fn: (e: TraceEvent) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  exportTrace(): TraceFile {
    return {
      format: 'olf4-trace',
      version: 1,
      disclaimer: 'Virtual simulation trace. Not evidence of PLC runtime or live-equipment behaviour. Passwords are redacted.',
      seed: this.seed,
      setpoints: { ...this.initialSetpoints },
      ticks: this.tick,
      tickMs: TIMING.tickMs,
      commands: this.commandLog.map((c) => ({ ...c })),
      events: [...this.events],
      logicalHash: this.logicalHash,
      finalCounters: structuredClone(this.controller.counters),
    };
  }

  /** Deterministic replay of a trace file. */
  static replay(file: TraceFile, untilTick = file.ticks): Simulation {
    if (file.format !== 'olf4-trace' || file.version !== 1) throw new Error('Unsupported trace format');
    const sim = new Simulation({ seed: file.seed, setpoints: file.setpoints, replay: true });
    const byTick = new Map<number, Command[]>();
    for (const rc of file.commands) {
      const list = byTick.get(rc.tick) ?? [];
      list.push(rc.command);
      byTick.set(rc.tick, list);
    }
    while (sim.tick < untilTick) {
      for (const cmd of byTick.get(sim.tick) ?? []) sim.submitRaw(cmd);
      sim.step();
    }
    for (const cmd of byTick.get(sim.tick) ?? []) sim.submitRaw(cmd);
    return sim;
  }

  // ----------------------------------------------------------------- private

  private trackTransitions(inputs: InputImage, outputs: OutputImage): void {
    for (const k of Object.keys(inputs) as Array<keyof InputImage>) {
      if (inputs[k] !== this.lastInputs[k]) this.lastTransition[k] = this.timeMs;
    }
    for (const k of Object.keys(outputs) as Array<keyof OutputImage>) {
      if (outputs[k] !== this.lastOutputs[k]) this.lastTransition[k] = this.timeMs;
    }
    this.lastInputs = inputs;
    this.lastOutputs = { ...outputs };
  }

  private flushSubEvents(): void {
    for (const e of this.plant.drainEvents()) this.record(e.kind, e.message, e.data);
    for (const e of this.controller.drainEvents()) {
      this.record(e.kind, e.message, e.data);
      this.gmp.onEvent(e.kind, e.data, this.timeMs, e.message);
    }
  }

  private record(kind: TraceKind, message: string, data?: TraceEvent['data']): void {
    const ev: TraceEvent = { seq: ++this.seq, tick: this.tick, tMs: this.timeMs, kind, message, ...(data ? { data } : {}) };
    if (this.events.length >= this.traceLimit) this.events.shift();
    this.events.push(ev);
    if (LOGICAL_KINDS.has(kind)) {
      const h = fnv1a(`${ev.tick}|${kind}|${message}`);
      this.logicalAcc = Math.imul(this.logicalAcc ^ parseInt(h, 16), 0x01000193);
    }
    for (const fn of this.listeners) fn(ev);
  }
}
