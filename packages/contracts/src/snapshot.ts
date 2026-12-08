/** Read-only snapshot and trace contracts. */
import type { AlarmId } from './alarms.ts';
import type { FaultKind, MachineMode } from './commands.ts';
import type { Recipe, Setpoints } from './config.ts';
import type { GmpSnapshot, OeeFigures } from './gmp.ts';
import type { InputImage, IoTag, OutputImage } from './io.ts';
import type { Head } from './layout.ts';

/** PackML (ISA-TR88.00.02) states used by the line. */
export type PackMLState =
  | 'STOPPED'
  | 'RESETTING'
  | 'IDLE'
  | 'STARTING'
  | 'EXECUTE'
  | 'HOLDING'
  | 'HELD'
  | 'UNHOLDING'
  | 'SUSPENDED'
  | 'COMPLETING'
  | 'COMPLETE'
  | 'STOPPING'
  | 'ABORTING'
  | 'ABORTED'
  | 'CLEARING';

export const PACKML_STATES: readonly PackMLState[] = [
  'STOPPED',
  'RESETTING',
  'IDLE',
  'STARTING',
  'EXECUTE',
  'HOLDING',
  'HELD',
  'UNHOLDING',
  'SUSPENDED',
  'COMPLETING',
  'COMPLETE',
  'STOPPING',
  'ABORTING',
  'ABORTED',
  'CLEARING',
];

/** Acting (transient) states finish by themselves; wait states need a command or condition. */
export const ACTING_STATES: ReadonlySet<PackMLState> = new Set<PackMLState>(['RESETTING', 'STARTING', 'HOLDING', 'UNHOLDING', 'COMPLETING', 'STOPPING', 'ABORTING', 'CLEARING']);

/** Machine cycle step inside EXECUTE / COMPLETING. */
export type CycleStep = 'WAIT' | 'INDEX' | 'SETTLE' | 'WORK';

export type StationStep = 'IDLE' | 'BUSY' | 'DONE';

export interface StationStatus {
  fill: StationStep;
  cap: StationStep;
  reject: StationStep;
}

export type RejectReason = 'TARE' | 'UNDERFILL' | 'OVERFILL' | 'CAP_TORQUE' | 'CAP_VISION';
export const REJECT_REASONS: readonly RejectReason[] = ['TARE', 'UNDERFILL', 'OVERFILL', 'CAP_TORQUE', 'CAP_VISION'];
export const REJECT_REASON_LABEL: Record<RejectReason, string> = {
  TARE: 'Tare out of window',
  UNDERFILL: 'Underfill',
  OVERFILL: 'Overfill',
  CAP_TORQUE: 'Cap torque',
  CAP_VISION: 'Cap vision',
};

/** One shift-register cell: what the controller believes about the bottle in that slot. */
export interface BottleRecord {
  id: number;
  head: Head;
  tareG: number | null;
  filled: boolean;
  doseMl: number | null;
  /** Correction generation of the nozzle when this bottle was filled. */
  corrGen: number;
  grossG: number | null;
  netG: number | null;
  capTorque: number | null;
  visionOk: boolean | null;
  reject: RejectReason | null;
}

/** register[group][head-1]; null = empty slot. */
export type ShiftRegister = Array<Array<BottleRecord | null>>;

export interface BatchCounters {
  /** Bottles taken into the machine. */
  loaded: number;
  /** Good bottles confirmed by the outfeed photoeye. */
  good: number;
  /** Rejected bottles confirmed by the reject chute sensor. */
  rejected: number;
  rejectsByReason: Record<RejectReason, number>;
  /** Bottles removed by line clearance after an abort. */
  cleared: number;
  /** Indexes performed in production. */
  cycles: number;
  /** Doses skipped because no bottle was present (no-bottle-no-fill). */
  skippedDoses: number;
}

export interface WeightStats {
  n: number;
  mean: number;
  /** Welford running sum of squares. */
  m2: number;
  min: number;
  max: number;
}

export interface NozzleStatus {
  head: Head;
  /** Multiplicative dose correction from weight control (1 = none). */
  correction: number;
  generation: number;
  consecutiveRejects: number;
  lastNetG: number | null;
  stats: WeightStats;
}

export interface WeightSample {
  seq: number;
  tMs: number;
  head: Head;
  netG: number;
  ok: boolean;
}

export interface PlantBottle {
  id: number;
  /** Position along the line, m. */
  x: number;
  /** Lateral offset (reject chute / pusher), m. */
  z: number;
  fillMl: number;
  capped: boolean;
  capSlant: boolean;
  where: 'LINE' | 'OUTFEED' | 'REJECT' | 'DOWN';
}

export interface PlantState {
  indexProgress: number;
  indexMoving: boolean;
  nozzleBeam: number;
  capper: number;
  capSpin: boolean;
  pushers: number[];
  pumpBusy: boolean[];
  tankMl: number;
  tankPct: number;
  capChute: number;
  infeedQueue: number;
  outfeedCount: number;
  rejectTray: number;
  spilledMl: number;
  bottles: PlantBottle[];
  activeFaults: FaultKind[];
  /** Bottles physically inside the machine (ground truth, for reconciliation tests). */
  bottlesInMachine: number;
  totals: { loaded: number; toOutfeed: number; toReject: number; removed: number };
}

export interface AlarmInstance {
  id: AlarmId;
  active: boolean;
  acknowledged: boolean;
  raisedAtMs: number;
  clearedAtMs: number | null;
  detail: string;
  occurrences: number;
}

export type TraceKind =
  | 'STATE'
  | 'MODE'
  | 'ALARM'
  | 'ACK'
  | 'COMMAND'
  | 'REJECTED'
  | 'CYCLE'
  | 'REJECT'
  | 'COUNT'
  | 'WEIGHT'
  | 'BATCH'
  | 'GMP'
  | 'FAULT'
  | 'PLANT'
  | 'CONFIG';

export interface TraceEvent {
  seq: number;
  tick: number;
  tMs: number;
  kind: TraceKind;
  message: string;
  data?: Record<string, string | number | boolean | null>;
}

export interface ControllerBatch {
  batchNo: string;
  recipe: Recipe;
  target: number;
}

export interface SimSnapshot {
  source: 'TS_SIMULATOR';
  seed: number;
  tick: number;
  simulationTimeMs: number;
  state: PackMLState;
  stateEnteredMs: number;
  mode: MachineMode;
  step: CycleStep;
  stepEnteredMs: number;
  stations: StationStatus;
  lastCycleMs: number | null;
  inputs: InputImage;
  outputs: OutputImage;
  register: ShiftRegister;
  counters: BatchCounters;
  pendingGood: number;
  nozzles: NozzleStatus[];
  weightLog: WeightSample[];
  batch: ControllerBatch | null;
  setpoints: Setpoints;
  activeAlarmIds: AlarmId[];
  alarms: AlarmInstance[];
  permissives: Record<string, boolean>;
  lineClearancePending: boolean;
  hmiSessionActive: boolean;
  oee: OeeFigures;
  plant: PlantState;
  gmp: GmpSnapshot;
  lastTransitionMs: Partial<Record<IoTag, number>>;
  lastEventSequence: number;
}
