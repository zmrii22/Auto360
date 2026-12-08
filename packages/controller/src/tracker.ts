/**
 * FB_ProductTracker + FB_Counter equivalent.
 *
 * The controller never sees product IDs. It only sees photoeye edges, class
 * bits and encoder pulses, and keeps its own FIFO of tracking slots
 * (spec §6.1, §7.3).
 */
import {
  CONTROL_PARAMS,
  LAYOUT,
  TIMING,
  type Counters,
  type Destination,
  type ProductClass,
  type TrackSlot,
} from '@autoline/contracts';

export interface TrackerInputs {
  nowMs: number;
  dtMs: number;
  encoderPulses: number;
  runCommanded: boolean;
  entryEdge: boolean;
  classifyEdge: boolean;
  classA: boolean;
  classB: boolean;
  exitAEdge: boolean;
  exitBEdge: boolean;
  rejectEdge: boolean;
  laneAFull: boolean;
  laneBFull: boolean;
  speedSetpoint: number;
  divAReady: boolean;
  divBReady: boolean;
}

export interface TrackerOutputs {
  fireA: boolean;
  fireB: boolean;
}

export type TrackerNotice =
  | { kind: 'ENTRY'; slotId: number }
  | { kind: 'CLASSIFIED'; slotId: number; cls: ProductClass; destination: Destination }
  | { kind: 'REROUTED'; slotId: number; lane: 'A' | 'B' }
  | { kind: 'UNCLASSIFIED'; slotId: number }
  | { kind: 'CLASSIFY_NO_SLOT' }
  | { kind: 'DIVERT'; slotId: number; lane: 'A' | 'B' }
  | { kind: 'MISSED_DIVERT'; slotId: number; lane: 'A' | 'B' }
  | { kind: 'CONFIRMED'; slotId: number; destination: Destination }
  | { kind: 'UNTRACKED_EXIT'; sensor: 'A' | 'B' | 'REJECT' }
  | { kind: 'AMBIGUOUS'; slotId: number }
  | { kind: 'MISSED_EXIT'; slotId: number; detail: string }
  | { kind: 'TRAVEL_TIMEOUT'; slotId: number; detail: string };

export function emptyCounters(): Counters {
  return {
    acceptedA: 0,
    acceptedB: 0,
    rejected: 0,
    entered: 0,
    rerouted: 0,
    ambiguous: 0,
    untrackedExits: 0,
    purged: 0,
    missedDiverts: 0,
  };
}

const PPM = TIMING.encoderPulsesPerMetre;
const HALF_LEN = LAYOUT.productLength / 2;

export class ProductTracker {
  slots: TrackSlot[] = [];
  counters: Counters = emptyCounters();
  notices: TrackerNotice[] = [];
  /** Latched integrity faults; cleared by purge(). */
  missedExit: string | null = null;
  travelTimeout: string | null = null;
  private nextSlotId = 1;

  scan(i: TrackerInputs): TrackerOutputs {
    const out: TrackerOutputs = { fireA: false, fireB: false };

    // 1. Update encoder positions and watchdog ages.
    for (const s of this.slots) {
      if (s.phase === 'MAIN') s.positionM = LAYOUT.peEntryX + (i.encoderPulses - s.entryPulses) / PPM;
      if (i.runCommanded) s.ageRunMs += i.dtMs;
    }

    // 2. Entry: one slot per rising edge (FR-006).
    if (i.entryEdge) {
      const pathM = LAYOUT.conveyorEnd - LAYOUT.peEntryX + LAYOUT.laneLength;
      const slot: TrackSlot = {
        slotId: this.nextSlotId++,
        entryPulses: i.encoderPulses,
        entryMs: i.nowMs,
        positionM: LAYOUT.peEntryX,
        cls: 'PENDING',
        destination: null,
        phase: 'MAIN',
        laneEnteredMs: null,
        ageRunMs: 0,
        maxTravelMs: Math.round((pathM / Math.max(i.speedSetpoint, 0.1)) * 1000 * CONTROL_PARAMS.travelWatchdogFactor + CONTROL_PARAMS.travelWatchdogMarginMs),
      };
      this.slots.push(slot);
      this.counters.entered += 1;
      this.notices.push({ kind: 'ENTRY', slotId: slot.slotId });
    }

    // 3. Classification: earliest unclassified slot inside the sensor window.
    if (i.classifyEdge) {
      const slot = this.slots.find(
        (s) => s.phase === 'MAIN' && s.cls === 'PENDING' && Math.abs(s.positionM - LAYOUT.classifyX) <= CONTROL_PARAMS.classifyWindowM,
      );
      if (!slot) {
        this.notices.push({ kind: 'CLASSIFY_NO_SLOT' });
      } else {
        const cls: ProductClass = i.classA && i.classB ? 'AMBIGUOUS' : i.classA ? 'A' : i.classB ? 'B' : 'UNKNOWN';
        this.assign(slot, cls);
      }
    }
    for (const s of this.slots) {
      if (s.phase === 'MAIN' && s.cls === 'PENDING' && s.positionM > LAYOUT.classifyX + CONTROL_PARAMS.classifyWindowM) {
        s.cls = 'UNKNOWN';
        s.destination = 'REJECT';
        this.notices.push({ kind: 'UNCLASSIFIED', slotId: s.slotId });
      }
    }

    // 4. Diverter decisions by encoder position (FR-008).
    for (const s of this.slots) {
      if (s.phase !== 'MAIN' || (s.destination !== 'A' && s.destination !== 'B')) continue;
      const lane = s.destination;
      const divX = lane === 'A' ? LAYOUT.diverterAX : LAYOUT.diverterBX;
      const centre = s.positionM - HALF_LEN;
      if (centre < divX - CONTROL_PARAMS.diverterLeadM) continue;
      // Lane-full is decided at the diverter, with the latest bin level.
      if (lane === 'A' ? i.laneAFull : i.laneBFull) {
        s.destination = 'REJECT';
        this.counters.rerouted += 1;
        this.notices.push({ kind: 'REROUTED', slotId: s.slotId, lane });
        continue;
      }
      const ready = lane === 'A' ? i.divAReady : i.divBReady;
      const alreadyFiring = lane === 'A' ? out.fireA : out.fireB;
      if (ready && !alreadyFiring) {
        if (lane === 'A') out.fireA = true;
        else out.fireB = true;
        s.phase = lane === 'A' ? 'LANE_A' : 'LANE_B';
        s.laneEnteredMs = i.nowMs;
        this.notices.push({ kind: 'DIVERT', slotId: s.slotId, lane });
      } else {
        s.destination = 'REJECT';
        this.counters.missedDiverts += 1;
        this.notices.push({ kind: 'MISSED_DIVERT', slotId: s.slotId, lane });
      }
    }

    // 5. Exit confirmations: one count per confirmed slot (FR-009).
    if (i.exitAEdge) this.confirmLane('A');
    if (i.exitBEdge) this.confirmLane('B');
    if (i.rejectEdge) {
      const idx = this.slots.findIndex(
        (s) => s.phase === 'MAIN' && s.destination === 'REJECT' && Math.abs(s.positionM - LAYOUT.peRejectX) <= CONTROL_PARAMS.rejectWindowM,
      );
      if (idx >= 0) {
        const [s] = this.slots.splice(idx, 1);
        this.counters.rejected += 1;
        this.notices.push({ kind: 'CONFIRMED', slotId: s!.slotId, destination: 'REJECT' });
      } else {
        this.counters.untrackedExits += 1;
        this.notices.push({ kind: 'UNTRACKED_EXIT', sensor: 'REJECT' });
      }
    }

    // 6. Supervision: missed confirmations and travel watchdog.
    for (const s of this.slots) {
      if ((s.phase === 'LANE_A' || s.phase === 'LANE_B') && s.laneEnteredMs !== null && i.nowMs - s.laneEnteredMs > CONTROL_PARAMS.laneExitTimeoutMs) {
        if (!this.missedExit) {
          this.missedExit = `Slot #${s.slotId} diverted to lane ${s.phase === 'LANE_A' ? 'A' : 'B'} not confirmed within ${CONTROL_PARAMS.laneExitTimeoutMs} ms`;
          this.notices.push({ kind: 'MISSED_EXIT', slotId: s.slotId, detail: this.missedExit });
        }
      } else if (s.phase === 'MAIN' && s.positionM > LAYOUT.peRejectX + CONTROL_PARAMS.rejectWindowM) {
        if (!this.missedExit) {
          this.missedExit = `Slot #${s.slotId} passed reject sensor window (x=${s.positionM.toFixed(2)} m) without confirmation`;
          this.notices.push({ kind: 'MISSED_EXIT', slotId: s.slotId, detail: this.missedExit });
        }
      }
      if (s.ageRunMs > s.maxTravelMs && !this.travelTimeout) {
        this.travelTimeout = `Slot #${s.slotId} exceeded expected travel time (${s.ageRunMs} ms > ${s.maxTravelMs} ms)`;
        this.notices.push({ kind: 'TRAVEL_TIMEOUT', slotId: s.slotId, detail: this.travelTimeout });
      }
    }

    return out;
  }

  /** Discard all tracking after a tracking-integrity fault. */
  purge(): number {
    const n = this.slots.length;
    this.counters.purged += n;
    this.slots = [];
    this.missedExit = null;
    this.travelTimeout = null;
    return n;
  }

  clearLatches(): void {
    this.missedExit = null;
    this.travelTimeout = null;
  }

  resetCounters(): void {
    this.counters = emptyCounters();
  }

  drainNotices(): TrackerNotice[] {
    const n = this.notices;
    this.notices = [];
    return n;
  }

  private assign(slot: TrackSlot, cls: ProductClass): void {
    slot.cls = cls;
    const destination: Destination = cls === 'A' ? 'A' : cls === 'B' ? 'B' : 'REJECT';
    if (cls === 'AMBIGUOUS') {
      this.counters.ambiguous += 1;
      this.notices.push({ kind: 'AMBIGUOUS', slotId: slot.slotId });
    }
    slot.destination = destination;
    this.notices.push({ kind: 'CLASSIFIED', slotId: slot.slotId, cls, destination });
  }

  private confirmLane(lane: 'A' | 'B'): void {
    const phase = lane === 'A' ? 'LANE_A' : 'LANE_B';
    const idx = this.slots.findIndex((s) => s.phase === phase);
    if (idx < 0) {
      this.counters.untrackedExits += 1;
      this.notices.push({ kind: 'UNTRACKED_EXIT', sensor: lane });
      return;
    }
    const [s] = this.slots.splice(idx, 1);
    if (lane === 'A') this.counters.acceptedA += 1;
    else this.counters.acceptedB += 1;
    this.notices.push({ kind: 'CONFIRMED', slotId: s!.slotId, destination: lane });
  }
}

/**
 * Exit sensor deduplication (FB_Counter): accept a rising edge only if
 * the lock-out time since the last accepted edge on that sensor has elapsed.
 */
export class ExitDebounce {
  private lastAcceptedMs = -Infinity;
  suppressed = 0;
  accept(edge: boolean, nowMs: number): boolean {
    if (!edge) return false;
    if (nowMs - this.lastAcceptedMs < CONTROL_PARAMS.exitLockoutMs) {
      this.suppressed += 1;
      return false;
    }
    this.lastAcceptedMs = nowMs;
    return true;
  }
}
