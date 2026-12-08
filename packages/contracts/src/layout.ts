/**
 * Geometry and mechanical timing of the simulated OLF-4 oral liquid
 * filling and capping monoblock. Plausible demonstration values, not a
 * drawing of any real machine.
 *
 * The machine is linear and intermittent: every index moves the bottle
 * train HEADS pitches, so each group of HEADS slots advances exactly one
 * station. Slot n of a group is always served by head/nozzle n.
 */

export const HEADS = 4 as const;
export type Head = 1 | 2 | 3 | 4;
export const HEAD_LIST: readonly Head[] = [1, 2, 3, 4];

export const STATIONS = ['INFEED', 'TARE_IN', 'FILL', 'CAP', 'TARE_OUT', 'VISION', 'DISCHARGE'] as const;
export type Station = (typeof STATIONS)[number];
export const GROUPS = STATIONS.length;
export const G = {
  INFEED: 0,
  TARE_IN: 1,
  FILL: 2,
  CAP: 3,
  TARE_OUT: 4,
  VISION: 5,
  DISCHARGE: 6,
} as const satisfies Record<Station, number>;

export const STATION_LABEL: Record<Station, string> = {
  INFEED: 'Infeed',
  TARE_IN: 'Tare-in weigh',
  FILL: 'Fill',
  CAP: 'Cap',
  TARE_OUT: 'Tare-out weigh',
  VISION: 'Vision',
  DISCHARGE: 'Reject / discharge',
};

export const LAYOUT = {
  /** Bottle pitch on the indexing conveyor, metres. */
  pitch: 0.09,
  /** x of slot 0 (first infeed slot). */
  x0: 0,
  /** Infeed accumulation (before the machine) and outfeed table (after). */
  infeedLength: 0.9,
  outfeedLength: 1.1,
  beltWidth: 0.14,
  bottleRadius: 0.028,
  bottleHeight: 0.13,
} as const;

/** Centre x of slot (group g, head h). */
export function slotX(g: number, h: Head): number {
  return LAYOUT.x0 + (g * HEADS + (h - 1)) * LAYOUT.pitch;
}

/** Centre x of a station group. */
export function stationX(g: number): number {
  return LAYOUT.x0 + (g * HEADS + (HEADS - 1) / 2) * LAYOUT.pitch;
}

export const LINE_END_X = LAYOUT.x0 + GROUPS * HEADS * LAYOUT.pitch;

export const TIMING = {
  /** Fixed control tick (NFR-002). */
  tickMs: 20,
} as const;

export const MECHANICS = {
  indexMoveMs: 420,
  nozzleStrokeMs: 160,
  capperStrokeMs: 160,
  capSpinMs: 420,
  rejectStrokeMs: 120,
  /** Rejected bottle travels down the chute to the confirm photoeye. */
  rejectChuteMs: 260,
  /** Good bottle leaves the discharge group and passes the outfeed photoeye. */
  outfeedTravelMs: 320,
  pulseMs: 40,
  outfeedPulseSpacingMs: 80,
  rejectPulseSpacingMs: 100,
  /** Servo rotary-piston pump flow, mL/s. */
  pumpFlowMlPerS: 160,
  /** Product buffer tank. */
  tankCapacityMl: 40_000,
  tankStartPct: 75,
  tankLowPct: 20,
  tankLowLowPct: 5,
  tankInletMlPerS: 260,
  /** Bottles the infeed accumulation can hold, and supply rate when not starved. */
  infeedCapacity: 48,
  infeedSupplyPerS: 4.2,
  infeedGapProbability: 0.01,
  /** Caps in the chute, and bowl feeder replenish rate. */
  capChuteCapacity: 40,
  capChuteMin: 4,
  capFeedPerS: 4.5,
  /** Outfeed table capacity and take-away rate. */
  outfeedCapacity: 24,
  outfeedTakeawayPerS: 3.6,
  /** Nominal cap torque produced by a healthy spindle, N·cm. */
  capTorqueNominal: 120,
  capTorqueSd: 5,
  doseNoisePct: 0.25,
  nozzleBiasPct: 0.3,
  nozzleDriftPct: -4,
  loadCellNoiseG: 0.05,
  loadCellSettleMs: 150,
  unsettledNoiseG: 3,
  badTareFactor: 0.8,
} as const;