/**
 * Command schema. Three layers:
 *   machine  → routed to the virtual controller (after a role check)
 *   gmp      → handled by the SCADA-like GMP layer (login, batches, e-signatures)
 *   plant    → act on the simulated machine itself (fault injection, line clearance)
 * Validation is structural only and never throws; range checks belong to
 * the controller so out-of-range values raise ALM-020 and are audited.
 */
import { RECIPE_IDS, SETPOINT_KEYS, type RecipeId, type SetpointKey } from './config.ts';
import type { Head } from './layout.ts';

export type CommandOrigin = 'HMI' | 'FAT' | 'SCENARIO' | 'TEST' | 'REPLAY';

export const FAULT_KINDS = [
  'ESTOP',
  'DOOR_OPEN',
  'AIR_LOW',
  'INDEX_SERVO_FAULT',
  'INDEX_JAM',
  'NOZZLE_STUCK',
  'CAPPER_STUCK',
  'PUMP_FAULT',
  'LOADCELL_FAULT',
  'VISION_FAULT',
  'REJECT_PUSHER_STUCK',
  'NOZZLE_DRIFT',
  'BAD_TARE',
  'CAP_MISSING',
  'CAP_SLANT',
  'INFEED_STARVED',
  'OUTFEED_BLOCKED',
  'CAP_CHUTE_EMPTY',
  'TANK_SUPPLY_FAIL',
  'BOTTLE_DOWN',
] as const;
export type FaultKind = (typeof FAULT_KINDS)[number];

/** One-shot faults act on the next bottle and then clear themselves. */
export const ONE_SHOT_FAULTS: ReadonlySet<FaultKind> = new Set<FaultKind>(['BAD_TARE', 'CAP_MISSING', 'CAP_SLANT']);

export const FAULT_LABELS: Record<FaultKind, { label: string; detail: string; expect: string; group: 'Safety' | 'Machine' | 'Product' | 'Upstream / downstream' }> = {
  ESTOP: { label: 'E-stop', detail: 'E-stop feedback lost (status only, not a safety function).', expect: 'ALM-001 · abort', group: 'Safety' },
  DOOR_OPEN: { label: 'Guard door open', detail: 'A polycarbonate guard door opens.', expect: 'ALM-002 · abort', group: 'Safety' },
  AIR_LOW: { label: 'Low air', detail: 'Supply pressure drops below threshold.', expect: 'ALM-005 · abort', group: 'Machine' },
  INDEX_SERVO_FAULT: { label: 'Index servo fault', detail: 'Index drive trips.', expect: 'ALM-003 · abort', group: 'Machine' },
  INDEX_JAM: { label: 'Index jam', detail: 'The next index move stalls part-way.', expect: 'ALM-004 · abort', group: 'Machine' },
  NOZZLE_STUCK: { label: 'Nozzle beam stuck', detail: 'Beam never reaches dive depth.', expect: 'ALM-006 · abort', group: 'Machine' },
  CAPPER_STUCK: { label: 'Capper stuck', detail: 'Capping head never reaches the bottles.', expect: 'ALM-007 · abort', group: 'Machine' },
  PUMP_FAULT: { label: 'Pump fault', detail: 'Pump drives drop ready.', expect: 'ALM-021 · abort', group: 'Machine' },
  LOADCELL_FAULT: { label: 'Load cell fault', detail: 'Tare-out cell 2 reads out of range.', expect: 'ALM-017 · abort', group: 'Machine' },
  VISION_FAULT: { label: 'Vision fault', detail: 'Camera drops ready.', expect: 'ALM-019 · abort', group: 'Machine' },
  REJECT_PUSHER_STUCK: { label: 'Reject pusher stuck', detail: 'Pushers do not extend; rejects ride on.', expect: 'ALM-008 · abort', group: 'Machine' },
  NOZZLE_DRIFT: { label: 'Nozzle 3 drift', detail: 'Nozzle 3 under-doses by 4 %.', expect: 'Rejects, then weight control corrects', group: 'Product' },
  BAD_TARE: { label: 'Light bottle', detail: 'Next bottle is out of tare window (one shot).', expect: 'Reject TARE, not filled', group: 'Product' },
  CAP_MISSING: { label: 'Missing cap', detail: 'Next capping misses one cap (one shot).', expect: 'Reject CAP_TORQUE', group: 'Product' },
  CAP_SLANT: { label: 'Slanted cap', detail: 'Next cap goes on crooked (one shot).', expect: 'Reject CAP_VISION', group: 'Product' },
  INFEED_STARVED: { label: 'Infeed starved', detail: 'Upstream bottle supply stops.', expect: 'ALM-014 · suspend', group: 'Upstream / downstream' },
  OUTFEED_BLOCKED: { label: 'Outfeed blocked', detail: 'Downstream stops taking bottles.', expect: 'ALM-015 · suspend', group: 'Upstream / downstream' },
  CAP_CHUTE_EMPTY: { label: 'Cap chute empty', detail: 'Cap bowl stops feeding.', expect: 'ALM-016 · suspend', group: 'Upstream / downstream' },
  TANK_SUPPLY_FAIL: { label: 'Tank supply fail', detail: 'Product stops flowing into the buffer tank.', expect: 'ALM-012, then ALM-013 · suspend', group: 'Upstream / downstream' },
  BOTTLE_DOWN: { label: 'Bottle down', detail: 'A bottle topples in the infeed.', expect: 'ALM-018 · hold', group: 'Product' },
};

export type PushButton = 'START' | 'STOP' | 'RESET';
export type MachineMode = 'PRODUCTION' | 'MAINTENANCE';
export type SignMeaning = 'PERFORMED' | 'RELEASED';

export type MachineCommandBody =
  | { type: 'START' }
  | { type: 'STOP' }
  | { type: 'HOLD' }
  | { type: 'UNHOLD' }
  | { type: 'RESET' }
  | { type: 'CLEAR' }
  | { type: 'ACKNOWLEDGE_ALARM'; alarmId?: string }
  | { type: 'SET_MODE'; mode: MachineMode }
  | { type: 'SET_PARAM'; key: SetpointKey; value: number; reason: string }
  | { type: 'JOG_INDEX' }
  | { type: 'JOG_NOZZLE' }
  | { type: 'JOG_CAPPER' }
  | { type: 'TEST_REJECT'; head: Head }
  | { type: 'CONFIRM_LINE_CLEARANCE' };

export type GmpCommandBody =
  | { type: 'LOGIN'; username: string; password: string; verified?: boolean }
  | { type: 'LOGOUT' }
  | { type: 'CREATE_BATCH'; batchNo: string; recipeId: RecipeId; target: number }
  | { type: 'END_BATCH'; reason: string }
  | { type: 'SIGN_BATCH'; batchNo: string; meaning: SignMeaning; username: string; password: string; comment?: string; verified?: boolean }
  | { type: 'UNLOCK_USER'; username: string };

export type PlantCommandBody =
  | { type: 'INJECT_FAULT'; fault: FaultKind }
  | { type: 'CLEAR_FAULT'; fault: FaultKind }
  | { type: 'HOLD_PUSHBUTTON'; button: PushButton; durationMs: number }
  | { type: 'REMOVE_BOTTLES' };

export type CommandBody = MachineCommandBody | GmpCommandBody | PlantCommandBody;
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

export const MACHINE_COMMANDS = [
  'START',
  'STOP',
  'HOLD',
  'UNHOLD',
  'RESET',
  'CLEAR',
  'ACKNOWLEDGE_ALARM',
  'SET_MODE',
  'SET_PARAM',
  'JOG_INDEX',
  'JOG_NOZZLE',
  'JOG_CAPPER',
  'TEST_REJECT',
  'CONFIRM_LINE_CLEARANCE',
] as const satisfies readonly MachineCommandBody['type'][];
export const GMP_COMMANDS = ['LOGIN', 'LOGOUT', 'CREATE_BATCH', 'END_BATCH', 'SIGN_BATCH', 'UNLOCK_USER'] as const satisfies readonly GmpCommandBody['type'][];
export const PLANT_COMMANDS = ['INJECT_FAULT', 'CLEAR_FAULT', 'HOLD_PUSHBUTTON', 'REMOVE_BOTTLES'] as const satisfies readonly PlantCommandBody['type'][];

export const COMMAND_TYPES: readonly CommandType[] = [...MACHINE_COMMANDS, ...GMP_COMMANDS, ...PLANT_COMMANDS];

const MACHINE_SET: ReadonlySet<string> = new Set(MACHINE_COMMANDS);
const GMP_SET: ReadonlySet<string> = new Set(GMP_COMMANDS);
const PLANT_SET: ReadonlySet<string> = new Set(PLANT_COMMANDS);

export function commandLayer(type: CommandType): 'machine' | 'gmp' | 'plant' {
  if (MACHINE_SET.has(type)) return 'machine';
  if (GMP_SET.has(type)) return 'gmp';
  return 'plant';
}

export function isPlantCommand(c: { type: CommandType }): c is PlantCommandBody {
  return PLANT_SET.has(c.type);
}

export type ValidationResult = { ok: true; command: Command } | { ok: false; error: string };

const ORIGINS: readonly CommandOrigin[] = ['HMI', 'FAT', 'SCENARIO', 'TEST', 'REPLAY'];

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}
function finite(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}
function str(v: unknown, max: number): v is string {
  return typeof v === 'string' && v.length <= max;
}

export function validateCommand(raw: unknown): ValidationResult {
  if (!isRecord(raw)) return { ok: false, error: 'Command must be an object' };
  const { id, type, origin, issuedAtMs } = raw;
  if (typeof id !== 'string' || id.length === 0 || id.length > 64) return { ok: false, error: 'Command id must be a non-empty string (≤64 chars)' };
  if (typeof type !== 'string' || !(COMMAND_TYPES as readonly string[]).includes(type)) return { ok: false, error: `Unknown command type: ${String(type)}` };
  if (typeof origin !== 'string' || !(ORIGINS as readonly string[]).includes(origin)) return { ok: false, error: `Invalid origin: ${String(origin)}` };
  if (!finite(issuedAtMs) || issuedAtMs < 0) return { ok: false, error: 'issuedAtMs must be a non-negative finite number' };

  const t = type as CommandType;
  switch (t) {
    case 'ACKNOWLEDGE_ALARM':
      if (raw.alarmId !== undefined && typeof raw.alarmId !== 'string') return { ok: false, error: 'ACKNOWLEDGE_ALARM: alarmId must be a string' };
      break;
    case 'SET_MODE':
      if (raw.mode !== 'PRODUCTION' && raw.mode !== 'MAINTENANCE') return { ok: false, error: 'SET_MODE: mode must be PRODUCTION or MAINTENANCE' };
      break;
    case 'SET_PARAM':
      if (typeof raw.key !== 'string' || !(SETPOINT_KEYS as readonly string[]).includes(raw.key)) return { ok: false, error: 'SET_PARAM: unknown setpoint' };
      if (!finite(raw.value)) return { ok: false, error: 'SET_PARAM: value must be a finite number' };
      if (!str(raw.reason, 200)) return { ok: false, error: 'SET_PARAM: reason must be a string (≤200 chars)' };
      break;
    case 'TEST_REJECT':
      if (raw.head !== 1 && raw.head !== 2 && raw.head !== 3 && raw.head !== 4) return { ok: false, error: 'TEST_REJECT: head must be 1-4' };
      break;
    case 'LOGIN':
      if (!str(raw.username, 32) || !str(raw.password, 64)) return { ok: false, error: 'LOGIN: username and password must be strings' };
      if (raw.verified !== undefined && typeof raw.verified !== 'boolean') return { ok: false, error: 'LOGIN: verified must be boolean' };
      break;
    case 'CREATE_BATCH':
      if (!str(raw.batchNo, 24) || !/^[A-Z0-9-]{3,24}$/.test(raw.batchNo)) return { ok: false, error: 'CREATE_BATCH: batch number must be 3-24 chars of A-Z, 0-9 or -' };
      if (typeof raw.recipeId !== 'string' || !(RECIPE_IDS as readonly string[]).includes(raw.recipeId)) return { ok: false, error: 'CREATE_BATCH: unknown recipe' };
      if (!finite(raw.target)) return { ok: false, error: 'CREATE_BATCH: target must be a finite number' };
      break;
    case 'END_BATCH':
      if (!str(raw.reason, 200)) return { ok: false, error: 'END_BATCH: reason must be a string' };
      break;
    case 'SIGN_BATCH':
      if (!str(raw.batchNo, 24)) return { ok: false, error: 'SIGN_BATCH: batchNo must be a string' };
      if (raw.meaning !== 'PERFORMED' && raw.meaning !== 'RELEASED') return { ok: false, error: 'SIGN_BATCH: meaning must be PERFORMED or RELEASED' };
      if (!str(raw.username, 32) || !str(raw.password, 64)) return { ok: false, error: 'SIGN_BATCH: username and password must be strings' };
      if (raw.comment !== undefined && !str(raw.comment, 200)) return { ok: false, error: 'SIGN_BATCH: comment must be a string' };
      if (raw.verified !== undefined && typeof raw.verified !== 'boolean') return { ok: false, error: 'SIGN_BATCH: verified must be boolean' };
      break;
    case 'UNLOCK_USER':
      if (!str(raw.username, 32)) return { ok: false, error: 'UNLOCK_USER: username must be a string' };
      break;
    case 'INJECT_FAULT':
    case 'CLEAR_FAULT':
      if (typeof raw.fault !== 'string' || !(FAULT_KINDS as readonly string[]).includes(raw.fault)) return { ok: false, error: `${t}: unknown fault kind` };
      break;
    case 'HOLD_PUSHBUTTON':
      if (raw.button !== 'START' && raw.button !== 'STOP' && raw.button !== 'RESET') return { ok: false, error: 'HOLD_PUSHBUTTON: invalid button' };
      if (!finite(raw.durationMs) || raw.durationMs <= 0 || raw.durationMs > 60_000) return { ok: false, error: 'HOLD_PUSHBUTTON: durationMs must be in (0, 60000]' };
      break;
    default:
      break;
  }
  return { ok: true, command: raw as unknown as Command };
}

/** One-line description for traces and the audit trail. Never includes passwords. */
export function describeCommand(cmd: CommandBody): string {
  switch (cmd.type) {
    case 'SET_PARAM':
      return `SET_PARAM(${cmd.key} = ${cmd.value})`;
    case 'SET_MODE':
      return `SET_MODE(${cmd.mode})`;
    case 'TEST_REJECT':
      return `TEST_REJECT(head ${cmd.head})`;
    case 'ACKNOWLEDGE_ALARM':
      return `ACKNOWLEDGE_ALARM(${cmd.alarmId ?? 'all'})`;
    case 'LOGIN':
      return `LOGIN(${cmd.username})`;
    case 'CREATE_BATCH':
      return `CREATE_BATCH(${cmd.batchNo}, ${cmd.recipeId}, ${cmd.target})`;
    case 'SIGN_BATCH':
      return `SIGN_BATCH(${cmd.batchNo}, ${cmd.meaning}, ${cmd.username})`;
    case 'UNLOCK_USER':
      return `UNLOCK_USER(${cmd.username})`;
    case 'INJECT_FAULT':
    case 'CLEAR_FAULT':
      return `${cmd.type}(${cmd.fault})`;
    case 'HOLD_PUSHBUTTON':
      return `HOLD_PUSHBUTTON(${cmd.button}, ${cmd.durationMs} ms)`;
    default:
      return cmd.type;
  }
}
