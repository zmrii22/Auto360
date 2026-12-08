/**
 * Single fixed-step update pipeline (spec Step 4):
 *
 *   commands (applied between ticks) → plant.sense() → controller.scan()
 *   → link (heartbeat / fail-safe) → plant.actuate() → trace
 *
 * There is exactly one writer per state variable and one order of
 * evaluation, so there are no circular updates and no render-rate effects.
 */
import {
  DEFAULT_CONFIG,
  FAULT_KINDS,
  SIMULATION_ONLY_COMMANDS,
  TIMING,
  safeOutputs,
  validateCommand,
  type Command,
  type CommandBody,
  type CommandOrigin,
  type CommandResult,
  type FaultKind,
  type InputImage,
  type IoTag,
  type MachineConfig,
  type OutputImage,
  type SimSnapshot,
  type TraceEvent,
  type TraceKind,
} from '@autoline/contracts';
import { VirtualController } from '@autoline/controller';
import { DEFAULT_CLASS_MIX, Plant, type ClassMix } from '@autoline/mechanics';
import { fnv1a } from './hash.ts';

export interface SimulationOptions {
  seed: number;
  config?: Partial<MachineConfig>;
  classMix?: ClassMix;
  traceLimit?: number;
}

export interface RecordedCommand {
  tick: number;
  command: Command;
  result: CommandResult;
}

export interface TraceFile {
  format: 'autoline360-trace';
  version: 1;
  disclaimer: string;
  seed: number;
  config: MachineConfig;
  classMix: ClassMix;
  ticks: number;
  tickMs: number;
  commands: RecordedCommand[];
  events: TraceEvent[];
  logicalHash: string;
  finalCounters: SimSnapshot['counters'];
}

const LOGICAL_KINDS: ReadonlySet<TraceKind> = new Set(['STATE', 'ALARM', 'COUNT', 'TRACK', 'REJECTED', 'MODE']);

export class Simulation {
  readonly seed: number;
  readonly classMix: ClassMix;
  readonly initialConfig: MachineConfig;
  readonly controller: VirtualController;
  readonly plant: Plant;
  tick = 0;
  timeMs = 0;
  linkDown = false;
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

  constructor(opts: SimulationOptions) {
    this.seed = opts.seed >>> 0;
    this.classMix = opts.classMix ?? DEFAULT_CLASS_MIX;
    this.initialConfig = { ...DEFAULT_CONFIG, ...opts.config };
    this.controller = new VirtualController(this.initialConfig);
    this.plant = new Plant(this.seed, () => this.controller.config, this.classMix);
    this.traceLimit = opts.traceLimit ?? 200_000;
    this.lastInputs = this.plant.sense();
    this.record('STATE', `Simulation initialised (seed ${this.seed}). SIMULATED MACHINE: not connected to industrial hardware`, { seed: this.seed });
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
    const result = SIMULATION_ONLY_COMMANDS.has(cmd.type) ? this.applyPlantCommand(cmd) : this.controller.applyCommand(cmd, this.timeMs);
    this.commandLog.push({ tick: this.tick, command: cmd, result });
    this.record('COMMAND', `${cmd.origin} ${describe(cmd)} → ${result.accepted ? 'accepted' : 'REJECTED'}${result.reason ? `: ${result.reason}` : ''}`, {
      command: cmd.type,
      accepted: result.accepted,
    });
    this.flushSubEvents();
    return result;
  }

  private applyPlantCommand(cmd: Command): CommandResult {
    const base = { commandId: cmd.id, type: cmd.type, atMs: this.timeMs };
    let r: { accepted: true; note?: string | undefined } | { accepted: false; reason: string };
    switch (cmd.type) {
      case 'INJECT_FAULT':
        if (cmd.fault === 'BRIDGE_TIMEOUT') {
          r = this.linkDown ? { accepted: false, reason: 'link already down' } : { accepted: true };
          this.linkDown = true;
        } else r = this.plant.inject(cmd.fault);
        break;
      case 'CLEAR_FAULT':
        if (cmd.fault === 'BRIDGE_TIMEOUT') {
          r = this.linkDown ? { accepted: true } : { accepted: false, reason: 'link is healthy' };
          this.linkDown = false;
        } else r = this.plant.clear(cmd.fault);
        break;
      case 'FEED_ONE_PRODUCT':
        r = this.plant.feedOne(cmd.productClass);
        break;
      case 'EMPTY_BIN':
        r = this.plant.emptyBin(cmd.lane);
        break;
      case 'CLEAR_LINE':
        r = this.plant.clearLine();
        break;
      case 'HOLD_PUSHBUTTON':
        r = this.plant.holdButton(cmd.button, cmd.durationMs);
        break;
      default:
        r = { accepted: false, reason: 'not a simulation command' };
    }
    return r.accepted ? { ...base, accepted: true, ...(r.note ? { reason: r.note } : {}) } : { ...base, accepted: false, reason: r.reason };
  }

  // -------------------------------------------------------------------- step

  step(): void {
    const dt = TIMING.tickMs;
    const inputs = this.plant.sense();
    if (!this.linkDown) this.controller.heartbeat(this.timeMs);
    const outputs = this.controller.scan(inputs, dt, this.timeMs);
    // Link loss: the I/O never receives the new image, so it falls back to safe defaults.
    this.plant.actuate(this.linkDown ? safeOutputs() : outputs, dt);
    this.trackTransitions(inputs, outputs);
    this.flushSubEvents();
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
    const plant = this.plant.snapshot(this.activeFaults());
    const alarms = c.alarms.list();
    return {
      source: 'TS_SIMULATOR',
      seed: this.seed,
      tick: this.tick,
      simulationTimeMs: this.timeMs,
      machineState: c.state,
      stateEnteredMs: c.stateEnteredMs,
      mode: c.mode,
      inputs: { ...this.lastInputs },
      outputs: { ...this.lastOutputs },
      counters: { ...c.tracker.counters },
      activeAlarmIds: alarms.map((a) => a.id),
      alarms,
      connection: { connected: c.connected, lastHeartbeatMs: c.lastHeartbeatMs, link: 'IN_PROCESS' },
      productPositions: plant.products.map((p) => ({ id: p.id, x: p.x, lane: p.lane })),
      tracking: c.tracker.slots.map((s) => ({ ...s })),
      plant,
      config: { ...c.config },
      permissives: { ...c.permissives },
      lastTransitionMs: { ...this.lastTransition },
      lastEventSequence: this.seq,
      uptimeMs: c.uptimeMs,
      downtimeMs: c.downtimeMs,
      faultReason: c.faultReason,
    };
  }

  activeFaults(): FaultKind[] {
    return FAULT_KINDS.filter((f) => (f === 'BRIDGE_TIMEOUT' ? this.linkDown : this.plant.hasFault(f)));
  }

  // ------------------------------------------------------------------- trace

  get trace(): readonly TraceEvent[] {
    return this.events;
  }

  get commands(): readonly RecordedCommand[] {
    return this.commandLog;
  }

  /** Fingerprint of the logical event stream (states, alarms, tracking, counts). */
  get logicalHash(): string {
    return (this.logicalAcc >>> 0).toString(16).padStart(8, '0');
  }

  onEvent(fn: (e: TraceEvent) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  exportTrace(): TraceFile {
    return {
      format: 'autoline360-trace',
      version: 1,
      disclaimer: 'Virtual simulation trace. Not evidence of PLC runtime or live-equipment behaviour.',
      seed: this.seed,
      config: { ...this.initialConfig },
      classMix: { ...this.classMix },
      ticks: this.tick,
      tickMs: TIMING.tickMs,
      commands: this.commandLog.map((c) => ({ ...c })),
      events: [...this.events],
      logicalHash: this.logicalHash,
      finalCounters: { ...this.controller.tracker.counters },
    };
  }

  /** Deterministic replay of a trace file (FR-016, FAT-16). */
  static replay(file: TraceFile, untilTick = file.ticks): Simulation {
    if (file.format !== 'autoline360-trace' || file.version !== 1) throw new Error('Unsupported trace format');
    const sim = new Simulation({ seed: file.seed, config: file.config, classMix: file.classMix });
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
    for (const e of this.controller.drainEvents()) this.record(e.kind, e.message, e.data);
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

function describe(cmd: Command): string {
  switch (cmd.type) {
    case 'SET_SPEED':
    case 'SET_TARGET':
    case 'SET_FEED_INTERVAL':
      return `${cmd.type}(${cmd.value})`;
    case 'SET_LANE_CAPACITY':
      return `${cmd.type}(${cmd.lane}, ${cmd.value})`;
    case 'SET_LANE_FULL_RULE':
      return `${cmd.type}(${cmd.rule})`;
    case 'INJECT_FAULT':
    case 'CLEAR_FAULT':
      return `${cmd.type}(${cmd.fault})`;
    case 'FEED_ONE_PRODUCT':
      return `${cmd.type}(${cmd.productClass ?? 'random'})`;
    case 'EMPTY_BIN':
      return `${cmd.type}(${cmd.lane})`;
    case 'HOLD_PUSHBUTTON':
      return `${cmd.type}(${cmd.button}, ${cmd.durationMs} ms)`;
    case 'JOG_CONVEYOR':
      return `${cmd.type}(${cmd.durationMs} ms)`;
    case 'ACKNOWLEDGE_ALARM':
      return `${cmd.type}(${cmd.alarmId ?? 'all'})`;
    default:
      return cmd.type;
  }
}
