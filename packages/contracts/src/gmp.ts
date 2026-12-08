/**
 * GMP data model: users and roles, audit trail, batches, electronic batch
 * record (EBR) and electronic signatures. Modelled on the intent of
 * 21 CFR Part 11 / EU GMP Annex 11 for demonstration. It is NOT a
 * validated computerised system and the demo accounts are not security.
 */
import type { AlarmId } from './alarms.ts';
import type { CommandType, SignMeaning } from './commands.ts';
import type { RecipeId, Setpoints } from './config.ts';
import type { BatchCounters, NozzleStatus } from './snapshot.ts';

export type Role = 'OPERATOR' | 'SUPERVISOR' | 'ADMIN';

export const ROLE_LABEL: Record<Role, string> = { OPERATOR: 'Operator', SUPERVISOR: 'Supervisor', ADMIN: 'Administrator' };

/** Command permissions by role. STOP is always allowed, with or without a session. */
export const PERMISSIONS: Record<Role, ReadonlySet<CommandType>> = {
  OPERATOR: new Set<CommandType>(['START', 'STOP', 'HOLD', 'UNHOLD', 'RESET', 'CLEAR', 'ACKNOWLEDGE_ALARM', 'CREATE_BATCH', 'END_BATCH', 'CONFIRM_LINE_CLEARANCE', 'SIGN_BATCH', 'LOGOUT']),
  SUPERVISOR: new Set<CommandType>([
    'START',
    'STOP',
    'HOLD',
    'UNHOLD',
    'RESET',
    'CLEAR',
    'ACKNOWLEDGE_ALARM',
    'CREATE_BATCH',
    'END_BATCH',
    'CONFIRM_LINE_CLEARANCE',
    'SIGN_BATCH',
    'SET_PARAM',
    'SET_MODE',
    'JOG_INDEX',
    'JOG_NOZZLE',
    'JOG_CAPPER',
    'TEST_REJECT',
    'LOGOUT',
  ]),
  ADMIN: new Set<CommandType>(['STOP', 'UNLOCK_USER', 'LOGOUT']),
};

/** Signature meanings each role may apply. */
export const SIGN_RIGHTS: Record<Role, readonly SignMeaning[]> = {
  OPERATOR: ['PERFORMED'],
  SUPERVISOR: ['PERFORMED', 'RELEASED'],
  ADMIN: [],
};

export interface UserPublic {
  username: string;
  fullName: string;
  role: Role;
  locked: boolean;
  failedAttempts: number;
}

export interface Session {
  username: string;
  fullName: string;
  role: Role;
  sinceMs: number;
  lastActivityMs: number;
}

export type AuditOutcome = 'OK' | 'DENIED' | 'FAILED';

export interface AuditEntry {
  seq: number;
  tMs: number;
  /** Username, or SYSTEM / SIM-TEST / (no session). */
  user: string;
  role: Role | 'SYSTEM' | 'NONE';
  action: string;
  detail: string;
  oldValue?: string;
  newValue?: string;
  reason?: string;
  outcome: AuditOutcome;
  batchNo?: string;
  prevHash: string;
  hash: string;
}

export type BatchStatus = 'IN_PROGRESS' | 'COMPLETE' | 'CLOSED' | 'RELEASED';

export interface Signature {
  username: string;
  fullName: string;
  role: Role;
  meaning: SignMeaning;
  tMs: number;
  comment?: string;
  /** Hash of the batch record content at the moment of signing. */
  recordHash: string;
}

export interface Deviation {
  id: string;
  tMs: number;
  alarmId: AlarmId | null;
  description: string;
}

export interface SetpointChange {
  tMs: number;
  user: string;
  key: keyof Setpoints;
  oldValue: number;
  newValue: number;
  reason: string;
}

export interface Reconciliation {
  loaded: number;
  good: number;
  rejected: number;
  cleared: number;
  inMachine: number;
  /** loaded − (good + rejected + cleared + inMachine). Must be 0. */
  unaccounted: number;
  balanced: boolean;
}

export interface BatchRecord {
  batchNo: string;
  recipeId: RecipeId;
  product: string;
  presentation: string;
  target: number;
  status: BatchStatus;
  createdBy: string;
  createdAtMs: number;
  startedAtMs: number | null;
  completedAtMs: number | null;
  endReason: string | null;
  counters: BatchCounters;
  nozzles: NozzleStatus[];
  reconciliation: Reconciliation;
  alarms: Array<{ id: AlarmId; tMs: number; detail: string }>;
  deviations: Deviation[];
  setpointChanges: SetpointChange[];
  signatures: Signature[];
  oee: OeeFigures;
}

export interface OeeFigures {
  plannedMs: number;
  runMs: number;
  heldMs: number;
  suspendedMs: number;
  downMs: number;
  availability: number;
  performance: number;
  quality: number;
  oee: number;
}

export interface GmpSnapshot {
  session: Session | null;
  users: UserPublic[];
  batch: BatchRecord | null;
  history: BatchRecord[];
  audit: AuditEntry[];
  auditCount: number;
  chain: { ok: boolean; brokenAt: number | null };
}

export const DEMO_DISCLAIMER = 'Demonstration accounts. Passwords are published on purpose; this is not access control.';
