/**
 * Virtual plant. It integrates physics from the controller's outputs and
 * produces the controller's input image from geometry. It never reads
 * controller internals. The only coupling is InputImage / OutputImage.
 */
import {
  LAYOUT,
  MECHANICS,
  TIMING,
  type FaultKind,
  type InputImage,
  type MachineConfig,
  type OutputImage,
  type PlantProduct,
  type PlantState,
  type ProductClass,
  type PushButton,
} from '@autoline/contracts';
import { Rng } from './rng.ts';

export interface PlantEvent {
  kind: 'PLANT' | 'FAULT';
  message: string;
  data?: Record<string, string | number | boolean | null>;
}

export interface ClassMix {
  A: number;
  B: number;
  UNKNOWN: number;
}

export const DEFAULT_CLASS_MIX: ClassMix = { A: 0.42, B: 0.38, UNKNOWN: 0.2 };

export type PlantCommandResult = { accepted: true; note?: string } | { accepted: false; reason: string };

const L = LAYOUT.productLength;
const W = LAYOUT.productWidth;
/** Plant-side fault kinds (BRIDGE_TIMEOUT lives in the link model). */
type PersistentFault = Exclude<FaultKind, 'LANE_A_FULL' | 'LANE_B_FULL' | 'AMBIGUOUS_NEXT'>;

export class Plant {
  private products: PlantProduct[] = [];
  private beltSpeed = 0;
  private encoderM = 0;
  private cylA = 0;
  private cylB = 0;
  private bins = { A: 0, B: 0, REJECT: 0 };
  private faults = new Set<PersistentFault>();
  private feederTimerMs: number;
  private nextSeq = 1;
  private pendingClasses: ProductClass[] = [];
  private manualFeeds: Array<ProductClass | null> = [];
  private wedgedId: string | null = null;
  private held: Record<PushButton, number> = { START: 0, STOP: 0, RESET: 0 };
  private rng: Rng;
  events: PlantEvent[] = [];

  constructor(
    seed: number,
    private config: () => MachineConfig,
    private mix: ClassMix = DEFAULT_CLASS_MIX,
  ) {
    this.rng = new Rng(seed);
    this.feederTimerMs = Number.POSITIVE_INFINITY;
  }

  // ------------------------------------------------------------------ sensing

  sense(): InputImage {
    const cfg = this.config();
    const main = this.products.filter((p) => p.lane === 'MAIN' && (p.status === 'ON_BELT' || p.status === 'WEDGED'));
    const under = (pos: number) => main.find((p) => p.x >= pos && p.x - L <= pos);
    const classified = under(LAYOUT.classifyX);
    const inLane = (lane: 'A' | 'B') =>
      this.products.some((p) => p.lane === lane && p.status === 'IN_LANE' && p.push >= 1 && p.laneS >= LAYOUT.laneExitSensorAt && p.laneS - W <= LAYOUT.laneExitSensorAt);
    let exitA = inLane('A');
    if (exitA && this.faults.has('EXIT_A_CHATTER')) {
      const p = this.products.find((q) => q.lane === 'A' && q.laneS >= LAYOUT.laneExitSensorAt && q.laneS - W <= LAYOUT.laneExitSensorAt);
      const d = p ? p.laneS - LAYOUT.laneExitSensorAt : 1;
      if ((d >= 0.012 && d < 0.028) || (d >= 0.042 && d < 0.058)) exitA = false;
    }
    const estop = !this.faults.has('ESTOP');
    const guard = !this.faults.has('GUARD_OPEN');
    const driveFault = this.faults.has('DRIVE_FAULT');
    return {
      DI_StartPB: this.held.START > 0,
      DI_StopPB: this.held.STOP > 0,
      DI_ResetPB: this.held.RESET > 0,
      DI_GuardHealthy: guard,
      DI_EStopHealthy: estop,
      DI_AirHealthy: !this.faults.has('LOW_AIR'),
      // Safe torque off is modelled as loss of drive ready when E-stop or guard opens.
      DI_DriveReady: !driveFault && estop && guard,
      DI_DriveFault: driveFault,
      DI_PE_Entry: this.faults.has('STUCK_ENTRY_SENSOR') || under(LAYOUT.peEntryX) !== undefined,
      DI_PE_Classify: classified !== undefined,
      DI_ClassA: classified !== undefined && (classified.cls === 'A' || classified.cls === 'AMBIGUOUS'),
      DI_ClassB: classified !== undefined && (classified.cls === 'B' || classified.cls === 'AMBIGUOUS'),
      DI_PE_ExitA: exitA,
      DI_PE_ExitB: inLane('B'),
      DI_PE_Reject: under(LAYOUT.peRejectX) !== undefined,
      DI_DivA_Home: this.cylA <= 0.05,
      DI_DivA_Extended: this.cylA >= 0.95,
      DI_DivB_Home: this.cylB <= 0.05,
      DI_DivB_Extended: this.cylB >= 0.95,
      DI_LaneA_Full: this.bins.A >= cfg.laneCapacityA,
      DI_LaneB_Full: this.bins.B >= cfg.laneCapacityB,
      AI_ActualSpeed: Math.round(this.beltSpeed * 1000) / 1000,
      AI_EncoderPulses: Math.floor(this.encoderM * TIMING.encoderPulsesPerMetre),
    };
  }

  // ---------------------------------------------------------------- actuation

  actuate(o: OutputImage, dtMs: number): void {
    const dt = dtMs / 1000;
    const cfg = this.config();
    for (const k of Object.keys(this.held) as PushButton[]) this.held[k] = Math.max(0, this.held[k] - dtMs);

    // Drive with VFD ramps; coast when not enabled; stall when jammed.
    const ready = !this.faults.has('DRIVE_FAULT') && !this.faults.has('ESTOP') && !this.faults.has('GUARD_OPEN');
    const enabled = o.DO_ConveyorRun && ready;
    if (enabled && !this.faults.has('JAM')) {
      const target = Math.max(0, o.AO_SpeedRef);
      if (this.beltSpeed < target) this.beltSpeed = Math.min(target, this.beltSpeed + MECHANICS.accel * dt);
      else this.beltSpeed = Math.max(target, this.beltSpeed - MECHANICS.decel * dt);
    } else {
      this.beltSpeed = Math.max(0, this.beltSpeed - MECHANICS.coastDecel * dt);
    }
    if (this.beltSpeed < 1e-4) this.beltSpeed = 0;
    const ds = this.beltSpeed * dt;
    this.encoderM += ds;

    // Products on the main belt, leading product first, no overlap.
    const onMain = this.products.filter((p) => p.lane === 'MAIN').sort((a, b) => b.x - a.x);
    let aheadTrail = Number.POSITIVE_INFINITY;
    for (const p of onMain) {
      if (p.status === 'ON_BELT') {
        p.x = Math.min(p.x + ds, aheadTrail - 0.004);
      }
      aheadTrail = p.x - L;
      if (p.status === 'ON_BELT' && p.x - L / 2 >= LAYOUT.conveyorEnd) {
        p.lane = 'REJECT';
        p.status = 'IN_LANE';
        p.laneS = 0;
        p.push = 1;
      }
    }

    // Cylinders (blocked when air is low or the actuator is stuck).
    const air = !this.faults.has('LOW_AIR');
    const rate = dtMs / MECHANICS.cylinderStrokeMs;
    if (air && !this.faults.has('DIVERTER_A_TIMEOUT')) this.cylA = moveToward(this.cylA, o.DO_DivA_Extend ? 1 : 0, rate);
    if (air && !this.faults.has('DIVERTER_B_TIMEOUT')) this.cylB = moveToward(this.cylB, o.DO_DivB_Extend ? 1 : 0, rate);
    this.capture('A', LAYOUT.diverterAX, this.cylA);
    this.capture('B', LAYOUT.diverterBX, this.cylB);

    // Side lanes (gravity rollers) and reject chute.
    for (const p of this.products) {
      if (p.status !== 'IN_LANE') continue;
      if (p.lane === 'A' || p.lane === 'B') {
        if (p.push < 1) {
          p.push = Math.min(1, p.push + dtMs / 200);
        } else {
          p.laneS += LAYOUT.laneSpeed * dt;
          if (p.laneS >= LAYOUT.laneLength) this.bin(p, p.lane);
        }
      } else if (p.lane === 'REJECT') {
        p.laneS += Math.max(0.5, this.beltSpeed) * dt;
        if (p.laneS >= 0.35) this.bin(p, 'REJECT');
      }
    }
    this.products = this.products.filter((p) => p.status !== 'BINNED');

    // Feeder: one product per interval while enabled, if the infeed is clear.
    if (o.DO_FeederEnable) {
      this.feederTimerMs += dtMs;
      if (this.feederTimerMs >= cfg.feedIntervalMs && this.infeedClear()) {
        this.spawn(this.pendingClasses.shift() ?? this.randomClass(), 'FEEDER');
        this.feederTimerMs = 0;
      }
    } else {
      this.feederTimerMs = Number.POSITIVE_INFINITY;
    }
    while (this.manualFeeds.length && this.infeedClear()) {
      const cls = this.manualFeeds.shift() ?? null;
      this.spawn(cls ?? this.pendingClasses.shift() ?? this.randomClass(), 'MANUAL');
    }
  }

  // --------------------------------------------------------------- commands

  inject(fault: FaultKind): PlantCommandResult {
    const cfg = this.config();
    switch (fault) {
      case 'LANE_A_FULL':
        this.bins.A = Math.max(this.bins.A, cfg.laneCapacityA);
        break;
      case 'LANE_B_FULL':
        this.bins.B = Math.max(this.bins.B, cfg.laneCapacityB);
        break;
      case 'AMBIGUOUS_NEXT':
        this.pendingClasses.unshift('AMBIGUOUS');
        break;
      case 'BRIDGE_TIMEOUT':
        return { accepted: false, reason: 'BRIDGE_TIMEOUT is handled by the link model' };
      case 'JAM': {
        if (this.faults.has('JAM')) return { accepted: false, reason: 'jam already active' };
        const lead = this.products
          .filter((p) => p.lane === 'MAIN' && p.status === 'ON_BELT' && p.x > LAYOUT.peEntryX + 0.3)
          .sort((a, b) => b.x - a.x)[0];
        if (lead) {
          lead.status = 'WEDGED';
          this.wedgedId = lead.id;
        }
        this.faults.add('JAM');
        break;
      }
      default:
        if (this.faults.has(fault)) return { accepted: false, reason: `${fault} already active` };
        this.faults.add(fault);
    }
    this.emitEvent('FAULT', `Injected ${fault}`, { fault });
    return { accepted: true };
  }

  clear(fault: FaultKind): PlantCommandResult {
    switch (fault) {
      case 'LANE_A_FULL':
        this.bins.A = 0;
        break;
      case 'LANE_B_FULL':
        this.bins.B = 0;
        break;
      case 'AMBIGUOUS_NEXT':
        this.pendingClasses = this.pendingClasses.filter((c) => c !== 'AMBIGUOUS');
        break;
      case 'BRIDGE_TIMEOUT':
        return { accepted: false, reason: 'BRIDGE_TIMEOUT is handled by the link model' };
      case 'JAM':
        if (!this.faults.has('JAM')) return { accepted: false, reason: 'no jam active' };
        if (this.beltSpeed > 0.01) return { accepted: false, reason: 'belt still moving; wait for standstill before reaching in' };
        this.faults.delete('JAM');
        if (this.wedgedId) {
          this.products = this.products.filter((p) => p.id !== this.wedgedId);
          this.emitEvent('PLANT', `Operator removed wedged product ${this.wedgedId}`, { product: this.wedgedId });
          this.wedgedId = null;
        }
        break;
      default:
        if (!this.faults.has(fault)) return { accepted: false, reason: `${fault} is not active` };
        this.faults.delete(fault);
    }
    this.emitEvent('FAULT', `Cleared ${fault}`, { fault });
    return { accepted: true };
  }

  feedOne(cls?: ProductClass): PlantCommandResult {
    if (this.manualFeeds.length >= 3) return { accepted: false, reason: 'manual feed queue full' };
    this.manualFeeds.push(cls ?? null);
    return { accepted: true, note: this.infeedClear() ? undefined : 'queued until infeed clear' };
  }

  emptyBin(lane: 'A' | 'B' | 'REJECT'): PlantCommandResult {
    const n = this.bins[lane];
    this.bins[lane] = 0;
    this.emitEvent('PLANT', `Bin ${lane} emptied (${n} item(s) removed)`, { lane, items: n });
    return { accepted: true };
  }

  clearLine(): PlantCommandResult {
    if (this.beltSpeed > 0.01) return { accepted: false, reason: 'belt moving; line can only be cleared at standstill' };
    const n = this.products.length;
    this.products = [];
    this.wedgedId = null;
    if (this.faults.has('JAM')) this.faults.delete('JAM');
    this.emitEvent('PLANT', `Line cleared by operator (${n} product(s) removed)`, { removed: n });
    return { accepted: true };
  }

  holdButton(button: PushButton, durationMs: number): PlantCommandResult {
    this.held[button] = durationMs;
    return { accepted: true };
  }

  hasFault(f: FaultKind): boolean {
    if (f === 'LANE_A_FULL') return this.bins.A >= this.config().laneCapacityA;
    if (f === 'LANE_B_FULL') return this.bins.B >= this.config().laneCapacityB;
    if (f === 'AMBIGUOUS_NEXT') return this.pendingClasses.includes('AMBIGUOUS');
    return this.faults.has(f as PersistentFault);
  }

  // ------------------------------------------------------------------ state

  snapshot(activeFaults: FaultKind[]): PlantState {
    return {
      beltSpeed: this.beltSpeed,
      encoderM: this.encoderM,
      beltPhase: this.encoderM % 1,
      cylA: this.cylA,
      cylB: this.cylB,
      products: this.products.map((p) => ({ ...p })),
      bins: { ...this.bins },
      activeFaults,
      guardClosed: !this.faults.has('GUARD_OPEN'),
      nextProductSeq: this.nextSeq,
    };
  }

  drainEvents(): PlantEvent[] {
    const e = this.events;
    this.events = [];
    return e;
  }

  // ---------------------------------------------------------------- helpers

  private capture(lane: 'A' | 'B', divX: number, plate: number): void {
    if (plate < MECHANICS.pushThreshold) return;
    for (const p of this.products) {
      if (p.lane !== 'MAIN' || p.status !== 'ON_BELT') continue;
      const centre = p.x - L / 2;
      if (Math.abs(centre - divX) <= MECHANICS.pushCaptureHalfWidth) {
        p.lane = lane;
        p.status = 'IN_LANE';
        p.laneS = 0;
        p.push = 0;
        p.x = divX + L / 2;
      }
    }
  }

  private bin(p: PlantProduct, lane: 'A' | 'B' | 'REJECT'): void {
    p.status = 'BINNED';
    this.bins[lane] += 1;
  }

  private infeedClear(): boolean {
    return this.products.every((p) => p.lane !== 'MAIN' || p.x - L >= LAYOUT.feederSpawnX + 0.12);
  }

  private randomClass(): ProductClass {
    const r = this.rng.next();
    if (r < this.mix.A) return 'A';
    if (r < this.mix.A + this.mix.B) return 'B';
    return 'UNKNOWN';
  }

  private spawn(cls: ProductClass, source: 'FEEDER' | 'MANUAL'): void {
    const id = `P-${String(this.nextSeq++).padStart(4, '0')}`;
    this.products.push({ id, cls, x: LAYOUT.feederSpawnX, lane: 'MAIN', laneS: 0, status: 'ON_BELT', push: 0 });
    this.emitEvent('PLANT', `${source === 'FEEDER' ? 'Feeder' : 'Manual feed'} released ${id} (true class ${cls})`, { product: id, cls });
  }

  private emitEvent(kind: PlantEvent['kind'], message: string, data?: PlantEvent['data']): void {
    this.events.push(data ? { kind, message, data } : { kind, message });
  }
}

function moveToward(v: number, target: number, step: number): number {
  if (v < target) return Math.min(target, v + step);
  if (v > target) return Math.max(target, v - step);
  return v;
}
