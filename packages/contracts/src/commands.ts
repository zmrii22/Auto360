/**
 * Command schema (spec §12.2). Every command carries an ID, origin and
 * issue time; validation is explicit and never throws.
 */
import type { LaneFullRule } from './config.ts';

export type CommandOrigin = 'HMI' | 'FAT' | 'SCENARIO' | 'TEST' | 'REPLAY';

export type FaultKind =
  | 'JAM'
  | 'DRIVE_FAULT'
  | 'LOW_AIR'
  | 'GUARD_OPEN'
  | 'ESTOP'
  | 'STUCK_ENTRY_SENSOR'
  | 'DIVERTER_A_TIMEOUT'
  | 'DIVERTER_B_TIMEOUT'
  | 'LANE_A_FULL'
  | 'LANE_B_FULL'
  | 'BRIDGE_TIMEOUT'
  | 'EXIT_A_CHATTER'
  | 'AMBIGUOUS_NEXT';

export const FAULT_KINDS: readonly FaultKind[] = [
  'JAM',
  'DRIVE_FAULT',
  'LOW_AIR',
  'GUARD_OPEN',
  'ESTOP',
  'STUCK_ENTRY_SENSOR',
  'DIVERTER_A_TIMEOUT',
  'DIVERTER_B_TIMEOUT',
  'LANE_A_FULL',
  'LANE_B_FULL',
  'BRIDGE_TIMEOUT',
  'EXIT_A_CHATTER',
  'AMBIGUOUS_NEXT',
];

export const FAULT_LABELS: Record<FaultKind, { label: string; detail: string; expectAlarm: string }> = {
  JAM: { label: 'Conveyor jam', detail: 'Wedge the lead product; the belt stalls.', expectAlarm: 'ALM-005' },
  DRIVE_FAULT: { label: 'Drive fault', detail: 'VFD trips: fault TRUE, ready FALSE.', expectAlarm: 'ALM-003' },
  LOW_AIR: { label: 'Low air', detail: 'Supply pressure drops below threshold.', expectAlarm: 'ALM-004' },
  GUARD_OPEN: { label: 'Guard feedback lost', detail: 'Guard door opened or interlock feedback lost.', expectAlarm: 'ALM-002' },
  ESTOP: { label: 'E-stop feedback lost', detail: 'Simulated E-stop operated (not safety-rated).', expectAlarm: 'ALM-001' },
  STUCK_ENTRY_SENSOR: { label: 'Stuck entry sensor', detail: 'DI_PE_Entry stuck TRUE.', expectAlarm: 'ALM-006' },
  DIVERTER_A_TIMEOUT: { label: 'Diverter A feedback', detail: 'Cylinder A extended switch never makes.', expectAlarm: 'ALM-007' },
  DIVERTER_B_TIMEOUT: { label: 'Diverter B feedback', detail: 'Cylinder B extended switch never makes.', expectAlarm: 'ALM-007' },
  LANE_A_FULL: { label: 'Bin A full', detail: 'Fill bin A to capacity.', expectAlarm: 'ALM-008' },
  LANE_B_FULL: { label: 'Bin B full', detail: 'Fill bin B to capacity.', expectAlarm: 'ALM-008' },
  BRIDGE_TIMEOUT: { label: 'Bridge timeout', detail: 'Controller link heartbeat stops.', expectAlarm: 'ALM-009' },
  EXIT_A_CHATTER: { label: 'Exit A chatter', detail: 'Lane A exit sensor bounces per product.', expectAlarm: '— (dedupe)' },
  AMBIGUOUS_NEXT: { label: 'Ambiguous next item', detail: 'Next fed product reports both class bits.', expectAlarm: 'ALM-010' },
};

export type ProductClass = 'A' | 'B' | 'UNKNOWN' | 'AMBIGUOUS';
export type Lane = 'A' | 'B';
export type PushButton = 'START' | 'STOP' | 'RESET';

export type CommandBody =
  | { type: 'START' }
  | { type: 'STOP' }
  | { type: 'RESET' }
  | { type: 'ACKNOWLEDGE_ALARM'; alarmId?: string }
  | { type: 'SET_AUTO' }
  | { type: 'SET_MANUAL' }
  | { type: 'SET_SPEED'; value: number }
  | { type: 'SET_TARGET'; value: number }
  | { type: 'SET_FEED_INTERVAL'; value: number }
  | { type: 'SET_LANE_CAPACITY'; lane: Lane; value: number }
  | { type: 'SET_LANE_FULL_RULE'; rule: LaneFullRule }
  | { type: 'FEED_ONE_PRODUCT'; productClass?: ProductClass }
  | { type: 'INJECT_FAULT'; fault: FaultKind }
  | { type: 'CLEAR_FAULT'; fault: FaultKind }
  | { type: 'JOG_DIVERTER_A' }
  | { type: 'JOG_DIVERTER_B' }
  | { type: 'JOG_CONVEYOR'; durationMs: number }
  | { type: 'EMPTY_BIN'; lane: Lane | 'REJECT' }
  | { type: 'CLEAR_LINE' }
  | { type: 'HOLD_PUSHBUTTON'; button: PushButton; durationMs: number }
  | { type: 'RESET_COUNTERS' };

export type CommandType = CommandBody['type'];

export type Command = CommandBody & {
  id: string;
  origin: CommandOrigin;
  /** Simulation time at which the command was issued. */
  issuedAtMs: number;
};

export interface CommandResult {
  commandId: string;
  type: CommandType | 'INVALID';
  accepted: boolean;
  reason?: string;
  atMs: number;
}

export const COMMAND_TYPES: readonly CommandType[] = [
  'START',
  'STOP',
  'RESET',
  'ACKNOWLEDGE_ALARM',
  'SET_AUTO',
  'SET_MANUAL',
  'SET_SPEED',
  'SET_TARGET',
  'SET_FEED_INTERVAL',
  'SET_LANE_CAPACITY',
  'SET_LANE_FULL_RULE',
  'FEED_ONE_PRODUCT',
  'INJECT_FAULT',
  'CLEAR_FAULT',
  'JOG_DIVERTER_A',
  'JOG_DIVERTER_B',
  'JOG_CONVEYOR',
  'EMPTY_BIN',
  'CLEAR_LINE',
  'HOLD_PUSHBUTTON',
  'RESET_COUNTERS',
];

/** Commands that act on the virtual plant rather than the controller. Mode A / test only. */
export const SIMULATION_ONLY_COMMANDS: ReadonlySet<CommandType> = new Set<CommandType>([
  'INJECT_FAULT',
  'CLEAR_FAULT',
  'FEED_ONE_PRODUCT',
  'EMPTY_BIN',
  'CLEAR_LINE',
  'HOLD_PUSHBUTTON',
]);

export type ValidationResult = { ok: true; command: Command } | { ok: false; error: string };

const ORIGINS: readonly CommandOrigin[] = ['HMI', 'FAT', 'SCENARIO', 'TEST', 'REPLAY'];
const CLASSES: readonly ProductClass[] = ['A', 'B', 'UNKNOWN', 'AMBIGUOUS'];

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function finite(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

/**
 * Structural validation only. Range checks on setpoints are deliberately
 * performed by the controller so that out-of-range values raise ALM-012
 * and are logged (FAT-18), rather than silently dropped here.
 */
export function validateCommand(raw: unknown): ValidationResult {
  if (!isRecord(raw)) return { ok: false, error: 'Command must be an object' };
  const { id, type, origin, issuedAtMs } = raw;
  if (typeof id !== 'string' || id.length === 0 || id.length > 64) return { ok: false, error: 'Command id must be a non-empty string (≤64 chars)' };
  if (typeof type !== 'string' || !(COMMAND_TYPES as readonly string[]).includes(type)) return { ok: false, error: `Unknown command type: ${String(type)}` };
  if (typeof origin !== 'string' || !(ORIGINS as readonly string[]).includes(origin)) return { ok: false, error: `Invalid origin: ${String(origin)}` };
  if (!finite(issuedAtMs) || issuedAtMs < 0) return { ok: false, error: 'issuedAtMs must be a non-negative finite number' };

  const t = type as CommandType;
  switch (t) {
    case 'SET_SPEED':
    case 'SET_TARGET':
    case 'SET_FEED_INTERVAL':
      if (!finite(raw.value)) return { ok: false, error: `${t}: value must be a finite number` };
      break;
    case 'SET_LANE_CAPACITY':
      if (raw.lane !== 'A' && raw.lane !== 'B') return { ok: false, error: 'SET_LANE_CAPACITY: lane must be A or B' };
      if (!finite(raw.value)) return { ok: false, error: 'SET_LANE_CAPACITY: value must be a finite number' };
      break;
    case 'SET_LANE_FULL_RULE':
      if (raw.rule !== 'REROUTE_TO_REJECT' && raw.rule !== 'PAUSE') return { ok: false, error: 'SET_LANE_FULL_RULE: rule must be REROUTE_TO_REJECT or PAUSE' };
      break;
    case 'FEED_ONE_PRODUCT':
      if (raw.productClass !== undefined && !(CLASSES as readonly unknown[]).includes(raw.productClass)) return { ok: false, error: 'FEED_ONE_PRODUCT: invalid productClass' };
      break;
    case 'INJECT_FAULT':
    case 'CLEAR_FAULT':
      if (typeof raw.fault !== 'string' || !(FAULT_KINDS as readonly string[]).includes(raw.fault)) return { ok: false, error: `${t}: unknown fault kind` };
      break;
    case 'JOG_CONVEYOR':
      if (!finite(raw.durationMs) || raw.durationMs <= 0) return { ok: false, error: 'JOG_CONVEYOR: durationMs must be > 0' };
      break;
    case 'EMPTY_BIN':
      if (raw.lane !== 'A' && raw.lane !== 'B' && raw.lane !== 'REJECT') return { ok: false, error: 'EMPTY_BIN: lane must be A, B or REJECT' };
      break;
    case 'HOLD_PUSHBUTTON':
      if (raw.button !== 'START' && raw.button !== 'STOP' && raw.button !== 'RESET') return { ok: false, error: 'HOLD_PUSHBUTTON: invalid button' };
      if (!finite(raw.durationMs) || raw.durationMs <= 0 || raw.durationMs > 60_000) return { ok: false, error: 'HOLD_PUSHBUTTON: durationMs must be in (0, 60000]' };
      break;
    case 'ACKNOWLEDGE_ALARM':
      if (raw.alarmId !== undefined && typeof raw.alarmId !== 'string') return { ok: false, error: 'ACKNOWLEDGE_ALARM: alarmId must be a string' };
      break;
    default:
      break;
  }
  return { ok: true, command: raw as unknown as Command };
}
