/** Read-only snapshot and trace contracts (spec §12.1). */
import type { AlarmId } from './alarms.ts';
import type { FaultKind, ProductClass } from './commands.ts';
import type { MachineConfig } from './config.ts';
import type { InputImage, IoTag, OutputImage } from './io.ts';

export type MachineState = 'IDLE' | 'PRECHECK' | 'RUNNING' | 'STOPPING' | 'FAULT';
export type MachineMode = 'AUTO' | 'MANUAL';
export type Destination = 'A' | 'B' | 'REJECT';

export const MACHINE_STATES: readonly MachineState[] = ['IDLE', 'PRECHECK', 'RUNNING', 'STOPPING', 'FAULT'];

export interface AlarmInstance {
  id: AlarmId;
  /** Trigger condition currently true. */
  active: boolean;
  acknowledged: boolean;
  raisedAtMs: number;
  clearedAtMs: number | null;
  detail: string;
  occurrences: number;
}

export interface Counters {
  acceptedA: number;
  acceptedB: number;
  rejected: number;
  /** Products registered at the entry photoeye. */
  entered: number;
  /** A/B products sent to reject because their lane was full. */
  rerouted: number;
  ambiguous: number;
  untrackedExits: number;
  /** Tracking slots discarded on reset after a tracking-integrity fault. */
  purged: number;
  missedDiverts: number;
}

export interface TrackSlot {
  slotId: number;
  entryPulses: number;
  entryMs: number;
  /** Leading-edge position on the main belt from the encoder, metres. */
  positionM: number;
  cls: ProductClass | 'PENDING';
  destination: Destination | null;
  phase: 'MAIN' | 'LANE_A' | 'LANE_B';
  laneEnteredMs: number | null;
  /** Accumulated run-commanded time, for the travel watchdog. */
  ageRunMs: number;
  maxTravelMs: number;
}

export type PlantLane = 'MAIN' | 'A' | 'B' | 'REJECT';

export interface PlantProduct {
  id: string;
  cls: ProductClass;
  /** Leading-edge x on the main belt (m). */
  x: number;
  lane: PlantLane;
  /** Distance travelled along a side lane / reject chute (m). */
  laneS: number;
  status: 'ON_BELT' | 'IN_LANE' | 'BINNED' | 'WEDGED';
  /** Lateral push progress 0..1 while being transferred into a lane. */
  push: number;
}

export interface PlantState {
  beltSpeed: number;
  encoderM: number;
  beltPhase: number;
  cylA: number;
  cylB: number;
  products: PlantProduct[];
  bins: { A: number; B: number; REJECT: number };
  activeFaults: FaultKind[];
  guardClosed: boolean;
  nextProductSeq: number;
}

export type TraceKind =
  | 'STATE'
  | 'MODE'
  | 'ALARM'
  | 'ACK'
  | 'COMMAND'
  | 'REJECTED'
  | 'TRACK'
  | 'COUNT'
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

export interface ConnectionStatus {
  connected: boolean;
  lastHeartbeatMs: number | null;
  link: 'IN_PROCESS' | 'PLC_BRIDGE';
}

export interface SimSnapshot {
  source: 'TS_SIMULATOR' | 'PLC_BRIDGE';
  seed: number;
  tick: number;
  simulationTimeMs: number;
  machineState: MachineState;
  stateEnteredMs: number;
  mode: MachineMode;
  inputs: InputImage;
  outputs: OutputImage;
  counters: Counters;
  activeAlarmIds: AlarmId[];
  alarms: AlarmInstance[];
  connection: ConnectionStatus;
  productPositions: Array<{ id: string; x: number; lane: PlantLane }>;
  tracking: TrackSlot[];
  plant: PlantState;
  config: MachineConfig;
  permissives: Record<string, boolean>;
  lastTransitionMs: Partial<Record<IoTag, number>>;
  lastEventSequence: number;
  uptimeMs: number;
  downtimeMs: number;
  faultReason: string | null;
}
