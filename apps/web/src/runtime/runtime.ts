/**
 * Browser runtime around the deterministic Simulation.
 *
 * - Fixed 20 ms control ticks driven by an accumulator, independent of the
 *   render frame rate. Time scale and pause only change how many
 *   ticks run per frame, never the tick length, so behaviour is identical.
 * - The HMI reads a throttled snapshot (~12 Hz); the 3D scene reads the
 *   latest snapshot every frame. Both come from the same Simulation.
 * - Nothing here talks to a network or to hardware.
 */
import { TIMING, type CommandBody, type CommandResult, type SimSnapshot, type TraceEvent } from '@autoline/contracts';
import { SCENARIOS, Simulation, findScenario, type Scenario, type TraceFile } from '@autoline/simulation';
import { Store } from './store.ts';

export interface HistorySample {
  t: number;
  good: number;
  rej: number;
  state: string;
}

export interface UiState {
  snap: SimSnapshot;
  events: TraceEvent[];
  scenario: Scenario;
  paused: boolean;
  timeScale: number;
  lastResult: CommandResult | null;
  replayOf: string | null;
  version: number;
}

const UI_INTERVAL_MS = 80;
const MAX_TICKS_PER_FRAME = 60;
const EVENT_WINDOW = 400;

export class SimRuntime {
  sim: Simulation;
  readonly ui: Store<UiState>;
  private raf = 0;
  private lastFrame = 0;
  private acc = 0;
  private lastUi = 0;
  private scriptIdx = 0;
  private frameSnap: SimSnapshot;

  constructor(scenarioId = 'free-run') {
    const scenario = findScenario(scenarioId) ?? SCENARIOS[0]!;
    this.sim = SimRuntime.build(scenario);
    this.frameSnap = this.sim.snapshot();
    this.ui = new Store<UiState>({
      snap: this.frameSnap,
      events: this.sim.trace.slice(-EVENT_WINDOW),
      scenario,
      paused: false,
      timeScale: 1,
      lastResult: null,
      replayOf: null,
      version: 0,
    });
  }

  private static build(s: Scenario): Simulation {
    return new Simulation({ seed: s.seed, ...(s.setpoints ? { setpoints: s.setpoints } : {}) });
  }

  // ------------------------------------------------------------------ loop

  start(): void {
    if (this.raf) return;
    const loop = (t: number) => {
      this.raf = requestAnimationFrame(loop);
      this.frame(t);
    };
    this.lastFrame = performance.now();
    this.raf = requestAnimationFrame(loop);
  }

  stop(): void {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  private frame(t: number): void {
    const elapsed = Math.min(250, t - this.lastFrame);
    this.lastFrame = t;
    const st = this.ui.get();
    if (!st.paused) {
      this.acc += elapsed * st.timeScale;
      let n = 0;
      while (this.acc >= TIMING.tickMs && n < MAX_TICKS_PER_FRAME) {
        this.tick();
        this.acc -= TIMING.tickMs;
        n++;
      }
      if (n === MAX_TICKS_PER_FRAME) this.acc = 0;
    }
    this.frameSnap = this.sim.snapshot();
    if (t - this.lastUi >= UI_INTERVAL_MS) {
      this.lastUi = t;
      this.publish();
    }
  }

  private tick(): void {
    const script = this.ui.get().scenario.script;
    while (this.scriptIdx < script.length && script[this.scriptIdx]!.atMs <= this.sim.timeMs) {
      const step = script[this.scriptIdx++]!;
      this.sim.submit(step.command, 'SCENARIO');
    }
    this.sim.step();
    if (this.sim.timeMs % 1000 === 0) this.sample();
  }

  /** 1 Hz production history (sim time) for the trend chart. */
  history: HistorySample[] = [];

  private sample(): void {
    const c = this.sim.controller;
    this.history.push({ t: this.sim.timeMs, good: c.counters.good, rej: c.counters.rejected, state: c.state });
    if (this.history.length > 3600) this.history.shift();
  }

  private publish(extra: Partial<UiState> = {}): void {
    const prev = this.ui.get();
    this.ui.set({
      ...prev,
      ...extra,
      snap: this.sim.snapshot(),
      events: this.sim.trace.slice(-EVENT_WINDOW),
      version: prev.version + 1,
    });
  }

  /** Latest snapshot for the renderer (updated each animation frame). */
  latest(): SimSnapshot {
    return this.frameSnap;
  }

  // -------------------------------------------------------------- commands

  send(body: CommandBody): CommandResult {
    const r = this.sim.submit(body, 'HMI');
    this.frameSnap = this.sim.snapshot();
    this.publish({ lastResult: r });
    return r;
  }

  stepOnce(): void {
    this.tick();
    this.frameSnap = this.sim.snapshot();
    this.publish();
  }

  setPaused(paused: boolean): void {
    this.acc = 0;
    this.publish({ paused });
  }

  setTimeScale(timeScale: number): void {
    this.publish({ timeScale });
  }

  clearResult(): void {
    this.publish({ lastResult: null });
  }

  loadScenario(id: string): void {
    const scenario = findScenario(id);
    if (!scenario) return;
    this.sim = SimRuntime.build(scenario);
    this.scriptIdx = 0;
    this.acc = 0;
    this.history = [];
    this.frameSnap = this.sim.snapshot();
    this.publish({ scenario, replayOf: null, lastResult: null, paused: false });
  }

  /** Full audit trail (the snapshot carries only the newest entries). */
  auditTrail() {
    return this.sim.gmp.auditTrail;
  }

  /** Full re-verification of the audit hash chain from the first entry. */
  verifyAudit() {
    return this.sim.gmp.verifyChain(true);
  }

  exportTrace(): TraceFile {
    return this.sim.exportTrace();
  }

  /** Rebuild the simulation from a trace file; continues live from its end. */
  loadTrace(raw: unknown, name: string): { ok: true } | { ok: false; error: string } {
    try {
      const file = raw as TraceFile;
      if (!file || file.format !== 'olf4-trace' || file.version !== 1 || !Array.isArray(file.commands)) {
        return { ok: false, error: 'Not an OLF-4 trace file (format olf4-trace v1).' };
      }
      if (file.ticks > 2_000_000) return { ok: false, error: 'Trace too long to replay in the browser.' };
      const sim = Simulation.replay(file);
      const match = sim.logicalHash === file.logicalHash;
      this.sim = sim;
      this.history = [];
      this.scriptIdx = Number.POSITIVE_INFINITY;
      this.acc = 0;
      this.frameSnap = sim.snapshot();
      this.publish({
        replayOf: `${name} · hash ${sim.logicalHash} ${match ? '= recorded' : `≠ recorded ${file.logicalHash}`}`,
        paused: true,
        lastResult: null,
        scenario: { id: 'replay', name: `Replay: ${name}`, description: 'Replayed from trace file', seed: file.seed, script: [] },
      });
      return { ok: true };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  }
}

export const runtime = new SimRuntime();
