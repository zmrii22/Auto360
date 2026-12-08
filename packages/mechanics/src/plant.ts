/**
 * Virtual plant: the OLF-4 oral liquid filling and capping monoblock.
 *
 * The plant only reacts to the controller's output image (actuate) and
 * produces the input image (sense). It knows nothing about the controller's
 * state machine or shift register. All randomness comes from the seeded RNG,
 * so a seed plus a command list always reproduces the same run.
 */
import {
  FAULT_KINDS,
  G,
  GROUPS,
  HEADS,
  HEAD_LIST,
  LAYOUT,
  MECHANICS as M,
  ONE_SHOT_FAULTS,
  defaultInputs,
  slotX,
  tagN,
  type FaultKind,
  type Head,
  type InputImage,
  type OutputImage,
  type PlantBottle,
  type PlantState,
  type PushButton,
  type Recipe,
  type TraceKind,
} from '@autoline/contracts';
import { Rng } from './rng.ts';

interface Bottle {
  id: number;
  tareG: number;
  fillMl: number;
  capped: boolean;
  capSlant: boolean;
  capMassG: number;
  torque: number;
}

interface Transit {
  bottle: Bottle;
  head: Head;
  /** Elapsed ms since leaving the line. */
  t: number;
  /** ms at which this bottle triggers its confirm photoeye. */
  at: number;
  kind: 'OUTFEED' | 'REJECT';
  pulsed: boolean;
}

export interface PlantEvent {
  kind: TraceKind;
  message: string;
  data?: Record<string, string | number | boolean | null>;
}

export type PlantResult = { accepted: true; note?: string } | { accepted: false; reason: string };

const R_EDGE = (now: boolean, prev: boolean): boolean => now && !prev;

export class Plant {
  private rng: Rng;
  /** line[group][head-1] */
  private line: Array<Array<Bottle | null>> = Array.from({ length: GROUPS }, () => Array<Bottle | null>(HEADS).fill(null));
  /** Bottles travelling into G0 during an index. */
  private incoming: Array<Bottle | null> = Array<Bottle | null>(HEADS).fill(null);
  private transit: Transit[] = [];
  private faults = new Set<FaultKind>();
  private events: PlantEvent[] = [];
  private nextId = 1;
  private bias: number[];
  private buttons: Record<PushButton, number> = { START: 0, STOP: 0, RESET: 0 };

  // mechanics state
  indexProgress = 1;
  indexMoving = false;
  private indexStartPrev = false;
  private msSinceMove = 10_000;
  nozzleBeam = 0;
  capper = 0;
  private spinMs = 0;
  private spinApplied = false;
  pushers = [0, 0, 0, 0];
  private pumpRemainingMl = [0, 0, 0, 0];
  private pumpDosePrev = [false, false, false, false];
  tankMl: number = (M.tankCapacityMl * M.tankStartPct) / 100;
  capChute: number = M.capChuteCapacity;
  infeedQueue: number = M.infeedCapacity;
  outfeedTable = 0;
  private outfeedFullLatch = false;
  rejectTray = 0;
  spilledMl = 0;
  private lastTorque = [0, 0, 0, 0];
  private pulse = { outfeed: 0, reject: 0 };
  private lastOutfeedPulseAt = -1e9;
  private lastRejectPulseAt = -1e9;
  private clockMs = 0;
  totals = { loaded: 0, toOutfeed: 0, toReject: 0, removed: 0 };

  constructor(
    seed: number,
    private recipe: () => Recipe,
  ) {
    this.rng = new Rng(seed ^ 0x5eed1234);
    this.bias = HEAD_LIST.map(() => 1 + ((this.rng.next() * 2 - 1) * M.nozzleBiasPct) / 100);
  }

  // ------------------------------------------------------------------ random
  private gauss(): number {
    const u = Math.max(this.rng.next(), 1e-12);
    const v = this.rng.next();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  }

  // ------------------------------------------------------------------- sense
  sense(): InputImage {
    const inp = defaultInputs();
    const f = (k: FaultKind): boolean => this.faults.has(k);
    const powered = !f('ESTOP') && !f('DOOR_OPEN');
    inp.DI_StartPB = this.buttons.START > 0;
    inp.DI_StopPB = this.buttons.STOP > 0;
    inp.DI_ResetPB = this.buttons.RESET > 0;
    inp.DI_EStopHealthy = !f('ESTOP');
    inp.DI_DoorsClosed = !f('DOOR_OPEN');
    inp.DI_AirHealthy = !f('AIR_LOW');
    inp.DI_IndexServoFault = f('INDEX_SERVO_FAULT');
    inp.DI_IndexServoReady = powered && !f('INDEX_SERVO_FAULT');
    inp.DI_IndexInPosition = !this.indexMoving && this.indexProgress >= 1;
    inp.DI_NozzleBeamUp = this.nozzleBeam <= 0.02;
    inp.DI_NozzleBeamDown = this.nozzleBeam >= 0.98;
    inp.DI_PumpReady = powered && !f('PUMP_FAULT');
    inp.DI_CapperUp = this.capper <= 0.02;
    inp.DI_CapperDown = this.capper >= 0.98;
    inp.DI_CapChuteOK = this.capChute >= M.capChuteMin;
    inp.DI_InfeedBottlesOK = this.infeedQueue >= HEADS;
    inp.DI_BottleDown = f('BOTTLE_DOWN');
    const pct = this.tankPct;
    inp.DI_TankLow = pct < M.tankLowPct;
    inp.DI_TankLowLow = pct < M.tankLowLowPct;
    inp.AI_TankLevel = Math.round(pct * 10) / 10;
    inp.DI_VisionReady = !f('VISION_FAULT');
    inp.DI_RejectPushersHome = this.pushers.every((p) => p <= 0.02);
    inp.DI_RejectConfirm = this.pulse.reject > 0;
    inp.DI_OutfeedCount = this.pulse.outfeed > 0;
    inp.DI_OutfeedFull = this.outfeedFullLatch;

    const settled = !this.indexMoving && this.msSinceMove >= M.loadCellSettleMs;
    const noise = (): number => this.gauss() * (settled ? M.loadCellNoiseG : M.unsettledNoiseG);
    const emptyNoise = (): number => this.gauss() * (settled ? M.loadCellNoiseG : 0.3);
    for (const h of HEAD_LIST) {
      const i = h - 1;
      const g0 = this.line[G.INFEED]![i];
      inp[tagN('DI_BottlePresent', h)] = !this.indexMoving && g0 !== null && g0 !== undefined;
      pumpBusy(inp, h, this.pumpRemainingMl[i]! > 0);
      const tin = this.line[G.TARE_IN]![i];
      inp[tagN('AI_TareIn', h)] = round2(tin ? tin.tareG + this.liquidG(tin) + noise() : emptyNoise());
      const tout = this.line[G.TARE_OUT]![i];
      let gross = tout ? tout.tareG + this.liquidG(tout) + (tout.capped ? tout.capMassG : 0) + noise() : emptyNoise();
      if (h === 2 && f('LOADCELL_FAULT')) gross = -50;
      inp[tagN('AI_Gross', h)] = round2(gross);
      inp[tagN('AI_CapTorque', h)] = round2(this.lastTorque[i]!);
      const vis = this.line[G.VISION]![i];
      inp[tagN('DI_VisCapOK', h)] = !f('VISION_FAULT') && !this.indexMoving && !!vis && vis.capped && !vis.capSlant;
    }
    return inp;
  }

  get tankPct(): number {
    return (this.tankMl / M.tankCapacityMl) * 100;
  }

  private liquidG(b: Bottle): number {
    return b.fillMl * this.recipe().densityGPerMl;
  }

  // ----------------------------------------------------------------- actuate
  actuate(out: OutputImage, dtMs: number): void {
    this.clockMs += dtMs;
    const dt = dtMs / 1000;
    const f = (k: FaultKind): boolean => this.faults.has(k);
    const powered = !f('ESTOP') && !f('DOOR_OPEN');
    const air = !f('AIR_LOW') && powered;

    for (const k of Object.keys(this.buttons) as PushButton[]) this.buttons[k] = Math.max(0, this.buttons[k] - dtMs);
    this.pulse.outfeed = Math.max(0, this.pulse.outfeed - dtMs);
    this.pulse.reject = Math.max(0, this.pulse.reject - dtMs);

    // Index servo -----------------------------------------------------------
    const servoOk = powered && !f('INDEX_SERVO_FAULT');
    if (R_EDGE(out.DO_IndexStart, this.indexStartPrev) && servoOk && !this.indexMoving) {
      if (this.indexProgress >= 1) {
        this.indexProgress = 0;
        this.loadIncoming(out.DO_InfeedEnable);
      }
      this.indexMoving = true;
    }
    this.indexStartPrev = out.DO_IndexStart;
    if (this.indexMoving) {
      if (!out.DO_IndexStart || !servoOk) {
        this.indexMoving = false; // quick stop part-way
        this.events.push({ kind: 'PLANT', message: `Index servo stopped at ${(this.indexProgress * 100).toFixed(0)} % of the move` });
      } else if (f('INDEX_JAM') && this.indexProgress >= 0.4) {
        this.indexProgress = 0.4; // stalls against the jam
      } else {
        this.indexProgress = Math.min(1, this.indexProgress + dtMs / M.indexMoveMs);
        if (this.indexProgress >= 1) {
          this.indexMoving = false;
          this.completeIndex();
        }
      }
      this.msSinceMove = 0;
    } else {
      this.msSinceMove += dtMs;
    }

    // Pneumatics (hold position without air) ---------------------------------
    if (air) {
      const beamMax = f('NOZZLE_STUCK') ? 0.5 : 1;
      this.nozzleBeam = approach(this.nozzleBeam, out.DO_NozzleDive ? beamMax : 0, dtMs / M.nozzleStrokeMs);
      const capMax = f('CAPPER_STUCK') ? 0.5 : 1;
      this.capper = approach(this.capper, out.DO_CapperDown ? capMax : 0, dtMs / M.capperStrokeMs);
      for (const h of HEAD_LIST) {
        const i = h - 1;
        const cmd = out[tagN('DO_RejectPush', h)] && !f('REJECT_PUSHER_STUCK');
        this.pushers[i] = approach(this.pushers[i]!, cmd ? 1 : 0, dtMs / M.rejectStrokeMs);
        if (this.pushers[i]! >= 1) this.pushOff(h);
      }
    }

    // Pumps ------------------------------------------------------------------
    const pumpsOk = powered && !f('PUMP_FAULT');
    for (const h of HEAD_LIST) {
      const i = h - 1;
      const cmd = out[tagN('DO_PumpDose', h)];
      if (R_EDGE(cmd, this.pumpDosePrev[i]!) && pumpsOk && this.pumpRemainingMl[i] === 0) {
        let vol = out[tagN('AO_PumpVolume', h)] * this.bias[i]! * (1 + (this.gauss() * M.doseNoisePct) / 100);
        if (h === 3 && f('NOZZLE_DRIFT')) vol *= 1 + M.nozzleDriftPct / 100;
        this.pumpRemainingMl[i] = Math.max(0, vol);
      }
      this.pumpDosePrev[i] = cmd;
      if (!pumpsOk) this.pumpRemainingMl[i] = 0;
      const rem = this.pumpRemainingMl[i]!;
      if (rem > 0) {
        const step = Math.min(rem, M.pumpFlowMlPerS * dt, this.tankMl);
        this.pumpRemainingMl[i] = this.tankMl <= 0 ? 0 : rem - step;
        if (this.pumpRemainingMl[i]! < 1e-9) this.pumpRemainingMl[i] = 0;
        this.tankMl -= step;
        const target = this.line[G.FILL]![i];
        if (target && this.nozzleBeam >= 0.98 && !this.indexMoving) target.fillMl += step;
        else this.spilledMl += step;
      }
    }

    // Capper ---------------------------------------------------------------
    if (out.DO_CapperSpin && this.capper >= 0.98 && powered) {
      this.spinMs += dtMs;
      if (this.spinMs >= M.capSpinMs && !this.spinApplied) {
        this.spinApplied = true;
        this.applyCaps();
      }
    } else if (!out.DO_CapperSpin) {
      this.spinMs = 0;
      this.spinApplied = false;
    }

    // Tank -------------------------------------------------------------------
    if (out.DO_TankInletValve && !f('TANK_SUPPLY_FAIL')) this.tankMl = Math.min(M.tankCapacityMl, this.tankMl + M.tankInletMlPerS * dt);

    // Feeders ----------------------------------------------------------------
    if (!f('INFEED_STARVED')) this.infeedQueue = Math.min(M.infeedCapacity, this.infeedQueue + M.infeedSupplyPerS * dt);
    if (!f('CAP_CHUTE_EMPTY')) this.capChute = Math.min(M.capChuteCapacity, this.capChute + M.capFeedPerS * dt);
    if (!f('OUTFEED_BLOCKED') && out.DO_OutfeedRun) this.outfeedTable = Math.max(0, this.outfeedTable - M.outfeedTakeawayPerS * dt);
    if (this.outfeedTable >= M.outfeedCapacity) this.outfeedFullLatch = true;
    else if (this.outfeedTable <= M.outfeedCapacity - 4) this.outfeedFullLatch = false;

    // Transit to outfeed photoeye / reject chute sensor ---------------------
    for (const tr of this.transit) {
      tr.t += dtMs;
      if (!tr.pulsed && tr.t >= tr.at) {
        tr.pulsed = true;
        if (tr.kind === 'OUTFEED') {
          this.pulse.outfeed = M.pulseMs;
          this.lastOutfeedPulseAt = this.clockMs;
          this.totals.toOutfeed += 1;
          this.outfeedTable += 1;
        } else {
          this.pulse.reject = M.pulseMs;
          this.lastRejectPulseAt = this.clockMs;
          this.totals.toReject += 1;
          this.rejectTray += 1;
        }
      }
    }
    this.transit = this.transit.filter((t) => !t.pulsed || t.t < t.at + 400);
  }

  private loadIncoming(enabled: boolean): void {
    this.incoming = Array<Bottle | null>(HEADS).fill(null);
    if (!enabled || this.faults.has('BOTTLE_DOWN')) return;
    const r = this.recipe();
    for (let i = 0; i < HEADS; i++) {
      if (this.infeedQueue < 1) break;
      if (this.rng.next() < M.infeedGapProbability) continue;
      this.infeedQueue -= 1;
      let tare = r.bottleNominalTareG + this.gauss() * 0.25;
      if (this.faults.has('BAD_TARE')) {
        tare *= M.badTareFactor;
        this.consume('BAD_TARE');
      }
      this.incoming[i] = { id: this.nextId++, tareG: round2(tare), fillMl: 0, capped: false, capSlant: false, capMassG: 0, torque: 0 };
      this.totals.loaded += 1;
    }
  }

  private completeIndex(): void {
    const last = this.line[GROUPS - 1]!;
    let k = 0;
    const startAt = Math.max(M.outfeedTravelMs, this.lastOutfeedPulseAt - this.clockMs + M.outfeedPulseSpacingMs);
    for (const h of HEAD_LIST) {
      const b = last[h - 1];
      if (b) {
        this.transit.push({ bottle: b, head: h, t: 0, at: startAt + k * M.outfeedPulseSpacingMs, kind: 'OUTFEED', pulsed: false });
        k += 1;
      }
    }
    for (let g = GROUPS - 1; g > 0; g--) this.line[g] = this.line[g - 1]!;
    this.line[0] = this.incoming;
    this.incoming = Array<Bottle | null>(HEADS).fill(null);
    this.lastTorque = [0, 0, 0, 0];
  }

  private applyCaps(): void {
    const r = this.recipe();
    for (const h of HEAD_LIST) {
      const b = this.line[G.CAP]![h - 1];
      if (!b || b.capped) {
        this.lastTorque[h - 1] = 0;
        continue;
      }
      if (this.capChute < 1 || this.faults.has('CAP_MISSING')) {
        if (this.faults.has('CAP_MISSING')) this.consume('CAP_MISSING');
        this.lastTorque[h - 1] = Math.max(0, this.gauss() * 1.5 + 2);
        continue;
      }
      this.capChute -= 1;
      b.capped = true;
      b.capMassG = r.capMassG + this.gauss() * 0.02;
      if (this.faults.has('CAP_SLANT')) {
        b.capSlant = true;
        this.consume('CAP_SLANT');
        b.torque = 104 + this.gauss() * 4;
      } else {
        b.torque = M.capTorqueNominal + this.gauss() * M.capTorqueSd;
      }
      this.lastTorque[h - 1] = b.torque;
    }
  }

  private pushOff(h: Head): void {
    const b = this.line[G.DISCHARGE]![h - 1];
    if (!b || this.indexMoving) return;
    this.line[G.DISCHARGE]![h - 1] = null;
    const at = Math.max(M.rejectChuteMs, this.lastRejectPulseAt - this.clockMs + M.rejectPulseSpacingMs, ...this.transit.filter((t) => t.kind === 'REJECT' && !t.pulsed).map((t) => t.at - t.t + M.rejectPulseSpacingMs));
    this.transit.push({ bottle: b, head: h, t: 0, at, kind: 'REJECT', pulsed: false });
  }

  private consume(f: FaultKind): void {
    this.faults.delete(f);
    this.events.push({ kind: 'FAULT', message: `One-shot fault ${f} applied`, data: { fault: f } });
  }

  // --------------------------------------------------------------- commands
  inject(f: FaultKind): PlantResult {
    if (this.faults.has(f)) return { accepted: false, reason: `${f} already active` };
    this.faults.add(f);
    if (f === 'BOTTLE_DOWN') this.infeedQueue = Math.max(0, this.infeedQueue - 1);
    this.events.push({ kind: 'FAULT', message: `Fault injected: ${f}${ONE_SHOT_FAULTS.has(f) ? ' (acts on the next bottle)' : ''}`, data: { fault: f } });
    return { accepted: true };
  }

  clear(f: FaultKind): PlantResult {
    if (!this.faults.has(f)) return { accepted: false, reason: `${f} is not active` };
    this.faults.delete(f);
    if (f === 'CAP_CHUTE_EMPTY') this.capChute = Math.max(this.capChute, M.capChuteCapacity / 2);
    if (f === 'OUTFEED_BLOCKED') this.outfeedTable = 0;
    if (f === 'INFEED_STARVED') this.infeedQueue = Math.max(this.infeedQueue, M.infeedCapacity / 2);
    this.events.push({ kind: 'FAULT', message: `Fault cleared: ${f}`, data: { fault: f } });
    return { accepted: true };
  }

  hasFault(f: FaultKind): boolean {
    return this.faults.has(f);
  }

  activeFaults(): FaultKind[] {
    return FAULT_KINDS.filter((f) => this.faults.has(f));
  }

  holdButton(b: PushButton, ms: number): PlantResult {
    this.buttons[b] = ms;
    return { accepted: true };
  }

  /** Line clearance: the operator takes every bottle out of the machine. Only at standstill. */
  removeBottles(): PlantResult {
    if (this.indexMoving) return { accepted: false, reason: 'index is moving' };
    let n = 0;
    for (const grp of this.line) {
      for (let i = 0; i < HEADS; i++) {
        if (grp[i]) {
          grp[i] = null;
          n += 1;
        }
      }
    }
    for (let i = 0; i < HEADS; i++) {
      if (this.incoming[i]) {
        this.incoming[i] = null;
        n += 1;
      }
    }
    this.totals.removed += n;
    this.events.push({ kind: 'PLANT', message: `Line clearance: ${n} bottle(s) removed from the machine`, data: { removed: n } });
    return { accepted: true, note: `${n} bottle(s) removed` };
  }

  /** Test hook: set the tank level directly (FAT harness only). */
  setTankPct(pct: number): void {
    this.tankMl = (M.tankCapacityMl * Math.max(0, Math.min(100, pct))) / 100;
  }

  drainEvents(): PlantEvent[] {
    const e = this.events;
    this.events = [];
    return e;
  }

  get bottlesInMachine(): number {
    let n = 0;
    for (const grp of this.line) for (const b of grp) if (b) n += 1;
    for (const b of this.incoming) if (b) n += 1;
    return n + this.transit.filter((t) => !t.pulsed).length;
  }

  // ---------------------------------------------------------------- snapshot
  snapshot(): PlantState {
    const bottles: PlantBottle[] = [];
    const shift = this.indexProgress < 1 ? this.indexProgress * HEADS * LAYOUT.pitch : 0;
    const view = (b: Bottle, x: number, z: number, where: PlantBottle['where']): PlantBottle => ({ id: b.id, x, z, fillMl: b.fillMl, capped: b.capped, capSlant: b.capSlant, where });
    for (let g = 0; g < GROUPS; g++) {
      for (const h of HEAD_LIST) {
        const b = this.line[g]![h - 1];
        if (!b) continue;
        const z = g === G.DISCHARGE ? this.pushers[h - 1]! * 0.12 : 0;
        bottles.push(view(b, slotX(g, h) + shift, z, 'LINE'));
      }
    }
    for (const h of HEAD_LIST) {
      const b = this.incoming[h - 1];
      if (b) bottles.push(view(b, slotX(-1, h) + shift, 0, 'LINE'));
    }
    for (const t of this.transit) {
      if (t.kind === 'OUTFEED') {
        const x = slotX(GROUPS, t.head) + Math.min(1, t.t / (t.at + 400)) * 0.5;
        bottles.push(view(t.bottle, x, 0, 'OUTFEED'));
      } else {
        bottles.push(view(t.bottle, slotX(G.DISCHARGE, t.head), 0.12 + Math.min(1, t.t / t.at) * 0.22, 'REJECT'));
      }
    }
    return {
      indexProgress: this.indexProgress,
      indexMoving: this.indexMoving,
      nozzleBeam: this.nozzleBeam,
      capper: this.capper,
      capSpin: this.spinMs > 0 && !this.spinApplied,
      pushers: [...this.pushers],
      pumpBusy: this.pumpRemainingMl.map((v) => v > 0),
      tankMl: this.tankMl,
      tankPct: this.tankPct,
      capChute: this.capChute,
      infeedQueue: this.infeedQueue,
      outfeedCount: this.outfeedTable,
      rejectTray: this.rejectTray,
      spilledMl: this.spilledMl,
      bottles,
      activeFaults: this.activeFaults(),
      bottlesInMachine: this.bottlesInMachine,
      totals: { ...this.totals },
    };
  }
}

function pumpBusy(inp: InputImage, h: Head, v: boolean): void {
  inp[tagN('DI_PumpBusy', h)] = v;
}

function approach(v: number, target: number, step: number): number {
  if (v < target) return Math.min(target, v + step);
  if (v > target) return Math.max(target, v - step);
  return v;
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

