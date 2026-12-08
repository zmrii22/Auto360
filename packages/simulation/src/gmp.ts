/**
 * GMP layer: what a line SCADA / MES adds on top of the PLC.
 *
 *  - users, roles and sessions (role check before any machine command)
 *  - append-only audit trail, each entry SHA-256-chained to the previous one
 *  - batch lifecycle and electronic batch record (EBR)
 *  - electronic signatures with meaning, bound to a hash of the record
 *
 * Modelled on the intent of 21 CFR Part 11 and EU GMP Annex 11 for
 * demonstration. Not a validated system; demo passwords are published.
 */
import {
  ALARMS,
  PERMISSIONS,
  RECIPES,
  ROLE_LABEL,
  SETPOINTS,
  SIGN_RIGHTS,
  describeCommand,
  type AlarmId,
  type AuditEntry,
  type AuditOutcome,
  type BatchRecord,
  type Command,
  type CommandResult,
  type GmpSnapshot,
  type Role,
  type Session,
  type SetpointKey,
  type Signature,
  type TraceKind,
  type UserPublic,
} from '@autoline/contracts';
import type { VirtualController } from '@autoline/controller';
import { sha256 } from './hash.ts';

interface UserRec extends UserPublic {
  passwordHash: string;
}

export const DEMO_USERS: ReadonlyArray<{ username: string; password: string; fullName: string; role: Role }> = [
  { username: 'op1', password: 'op1234', fullName: 'Demo Operator', role: 'OPERATOR' },
  { username: 'sup1', password: 'sup1234', fullName: 'Demo Supervisor', role: 'SUPERVISOR' },
  { username: 'adm1', password: 'adm1234', fullName: 'Demo Administrator', role: 'ADMIN' },
];

export const MAX_FAILED_LOGINS = 3;
export const SESSION_TIMEOUT_MS = 15 * 60_000;
export const REASON_MIN = 5;
/** Display-only epoch for the simulated clock (2026-01-05 06:00 UTC). */
export const DISPLAY_EPOCH_MS = 1_767_592_800_000;
const GENESIS = '0'.repeat(64);

const pwHash = (user: string, pw: string): string => sha256(`olf4-demo:${user}:${pw}`);

type Emit = (kind: TraceKind, message: string, data?: Record<string, string | number | boolean | null>) => void;

export type AuthResult = { ok: true; user: string; role: Role | 'NONE' } | { ok: false; reason: string };

export class GmpLayer {
  session: Session | null = null;
  private users = new Map<string, UserRec>();
  private audit: AuditEntry[] = [];
  batch: BatchRecord | null = null;
  history: BatchRecord[] = [];
  private devSeq = 0;
  private lastState: string;

  constructor(
    private ctl: VirtualController,
    private emit: Emit,
  ) {
    for (const u of DEMO_USERS) this.users.set(u.username, { username: u.username, fullName: u.fullName, role: u.role, locked: false, failedAttempts: 0, passwordHash: pwHash(u.username, u.password) });
    this.lastState = ctl.state;
    this.log(0, 'SYSTEM', 'SYSTEM', 'SYSTEM_START', 'Audit trail started. Demonstration system, not validated.', 'OK');
  }

  // ------------------------------------------------------------ audit trail
  private log(
    tMs: number,
    user: string,
    role: AuditEntry['role'],
    action: string,
    detail: string,
    outcome: AuditOutcome,
    extra: { oldValue?: string; newValue?: string; reason?: string } = {},
  ): AuditEntry {
    const prevHash = this.audit.length ? this.audit[this.audit.length - 1]!.hash : GENESIS;
    const e: Omit<AuditEntry, 'hash'> = {
      seq: this.audit.length + 1,
      tMs,
      user,
      role,
      action,
      detail,
      ...extra,
      outcome,
      ...(this.batch ? { batchNo: this.batch.batchNo } : {}),
      prevHash,
    };
    const entry: AuditEntry = { ...e, hash: sha256(prevHash + '|' + canonical(e)) };
    this.audit.push(entry);
    return entry;
  }

  private verified = { upTo: 0, hash: GENESIS, brokenAt: null as number | null };

  /**
   * Recompute the chain. Returns the first entry whose hash or link does not
   * match. `full` re-checks from the genesis entry; otherwise only entries
   * added since the last check are verified (cheap enough for every frame).
   */
  verifyChain(full = true): { ok: boolean; brokenAt: number | null } {
    if (full) this.verified = { upTo: 0, hash: GENESIS, brokenAt: null };
    if (this.verified.brokenAt !== null) return { ok: false, brokenAt: this.verified.brokenAt };
    let prev = this.verified.hash;
    for (let i = this.verified.upTo; i < this.audit.length; i++) {
      const a = this.audit[i]!;
      const { hash, ...rest } = a;
      if (a.prevHash !== prev || sha256(prev + '|' + canonical(rest)) !== hash) {
        this.verified.brokenAt = a.seq;
        return { ok: false, brokenAt: a.seq };
      }
      prev = hash;
      this.verified = { upTo: i + 1, hash: prev, brokenAt: null };
    }
    return { ok: true, brokenAt: null };
  }

  /** Test hook (FAT): edit an entry in place without re-hashing, as someone with database access would. */
  tamperForTest(seq: number, detail: string): boolean {
    const a = this.audit[seq - 1];
    if (!a) return false;
    a.detail = detail;
    return true;
  }

  get auditTrail(): readonly AuditEntry[] {
    return this.audit;
  }

  private actor(): { user: string; role: AuditEntry['role'] } {
    return this.session ? { user: this.session.username, role: this.session.role } : { user: '(no session)', role: 'NONE' };
  }

  // ----------------------------------------------------------- passwords
  checkPassword(username: string, password: string): boolean {
    const u = this.users.get(username);
    return !!u && u.passwordHash === pwHash(username, password);
  }

  // -------------------------------------------------------- authorisation
  authorize(cmd: Command): AuthResult {
    if (cmd.type === 'STOP') return { ok: true, ...this.actor() } as AuthResult;
    if (!this.session) return { ok: false, reason: 'log in first' };
    if (!PERMISSIONS[this.session.role].has(cmd.type)) return { ok: false, reason: `${ROLE_LABEL[this.session.role]} may not ${cmd.type}` };
    if (cmd.type === 'SET_PARAM' && cmd.reason.trim().length < REASON_MIN) return { ok: false, reason: `a reason of at least ${REASON_MIN} characters is required` };
    return { ok: true, user: this.session.username, role: this.session.role };
  }

  /** Audit a machine command (accepted, refused by the controller, or denied by role). */
  recordMachine(cmd: Command, result: CommandResult, denied: boolean, oldValue?: number): void {
    const a = this.actor();
    const outcome: AuditOutcome = denied ? 'DENIED' : result.accepted ? 'OK' : 'FAILED';
    const detail = `${describeCommand(cmd)}${result.accepted ? '' : ` refused: ${result.reason ?? ''}`}`;
    if (cmd.type === 'SET_PARAM') {
      const def = SETPOINTS[cmd.key];
      this.log(result.atMs, a.user, a.role, 'SETPOINT_CHANGE', `${def.label} (${def.unit})${result.accepted ? '' : ` refused: ${result.reason ?? ''}`}`, outcome, {
        oldValue: String(oldValue ?? ''),
        newValue: String(cmd.value),
        reason: cmd.reason,
      });
      if (result.accepted && this.batch && this.batch.status === 'IN_PROGRESS') {
        this.batch.setpointChanges.push({ tMs: result.atMs, user: a.user, key: cmd.key as SetpointKey, oldValue: oldValue ?? 0, newValue: cmd.value, reason: cmd.reason });
      }
      return;
    }
    if (cmd.type === 'ACKNOWLEDGE_ALARM') {
      this.log(result.atMs, a.user, a.role, 'ALARM_ACK', detail, outcome);
      return;
    }
    this.log(result.atMs, a.user, a.role, 'COMMAND', detail, outcome);
    if (result.accepted && cmd.type === 'CONFIRM_LINE_CLEARANCE' && this.batch) this.deviation(result.atMs, null, `Line clearance after abort: ${result.reason ?? ''}`);
  }

  recordPlant(cmd: Command, result: CommandResult): void {
    this.log(result.atMs, 'SIM-TEST', 'SYSTEM', 'SIMULATION', `${describeCommand(cmd)}${result.accepted ? '' : ` refused: ${result.reason ?? ''}`}`, result.accepted ? 'OK' : 'FAILED');
  }

  touch(nowMs: number): void {
    if (this.session) this.session.lastActivityMs = nowMs;
  }

  // -------------------------------------------------------- GMP commands
  handle(cmd: Command, nowMs: number, replay: boolean): CommandResult {
    const base = { commandId: cmd.id, type: cmd.type, atMs: nowMs };
    const ok = (reason?: string): CommandResult => ({ ...base, accepted: true, ...(reason ? { reason } : {}) });
    const no = (reason: string): CommandResult => ({ ...base, accepted: false, reason });
    const a = this.actor();

    switch (cmd.type) {
      case 'LOGIN': {
        const u = this.users.get(cmd.username);
        if (!u) {
          this.log(nowMs, cmd.username || '(blank)', 'NONE', 'LOGIN', 'Unknown user', 'FAILED');
          return no('unknown user or wrong password');
        }
        if (u.locked) {
          this.log(nowMs, u.username, u.role, 'LOGIN', 'Account locked', 'DENIED');
          return no('account locked: an administrator must unlock it');
        }
        const good = replay && cmd.verified !== undefined ? cmd.verified : this.checkPassword(cmd.username, cmd.password);
        if (!good) {
          u.failedAttempts += 1;
          const locked = u.failedAttempts >= MAX_FAILED_LOGINS;
          if (locked) u.locked = true;
          this.log(nowMs, u.username, u.role, 'LOGIN', `Wrong password (attempt ${u.failedAttempts})${locked ? '. Account locked' : ''}`, 'FAILED');
          return no(locked ? 'account locked after 3 failed attempts' : 'unknown user or wrong password');
        }
        if (this.session && this.session.username !== u.username) this.logout(nowMs, 'replaced by a new login');
        u.failedAttempts = 0;
        this.session = { username: u.username, fullName: u.fullName, role: u.role, sinceMs: nowMs, lastActivityMs: nowMs };
        this.ctl.hmiSessionActive = true;
        this.log(nowMs, u.username, u.role, 'LOGIN', `${ROLE_LABEL[u.role]} logged in`, 'OK');
        this.emit('GMP', `${u.username} (${ROLE_LABEL[u.role]}) logged in`);
        return ok();
      }
      case 'LOGOUT':
        if (!this.session) return no('nobody is logged in');
        this.logout(nowMs, 'user logout');
        return ok();
      case 'UNLOCK_USER': {
        if (!this.session || !PERMISSIONS[this.session.role].has('UNLOCK_USER')) {
          this.log(nowMs, a.user, a.role, 'USER_ADMIN', `UNLOCK_USER(${cmd.username})`, 'DENIED');
          return no('only an Administrator can unlock accounts');
        }
        const u = this.users.get(cmd.username);
        if (!u) return no('unknown user');
        if (!u.locked) return no(`${cmd.username} is not locked`);
        u.locked = false;
        u.failedAttempts = 0;
        this.log(nowMs, a.user, a.role, 'USER_ADMIN', `Unlocked ${cmd.username}`, 'OK');
        return ok();
      }
      case 'CREATE_BATCH': {
        const deny = this.deny(cmd, nowMs);
        if (deny) return deny;
        const fail = (reason: string): CommandResult => {
          this.log(nowMs, a.user, a.role, 'BATCH_CREATE', `${cmd.batchNo} refused: ${reason}`, 'FAILED');
          return no(reason);
        };
        if (this.batch && this.batch.status === 'IN_PROGRESS') return fail(`batch ${this.batch.batchNo} is still in progress`);
        if (!['STOPPED', 'IDLE', 'COMPLETE'].includes(this.ctl.state)) return fail(`machine must be STOPPED, IDLE or COMPLETE (now ${this.ctl.state})`);
        if (this.ctl.inMachine > 0) return fail('bottles from the previous batch are still in the machine');
        if (cmd.target < 0 || cmd.target > SETPOINTS.batchTarget.max || Math.round(cmd.target) !== cmd.target) return fail(`target must be a whole number 0…${SETPOINTS.batchTarget.max}`);
        if ([...this.history, ...(this.batch ? [this.batch] : [])].some((b) => b.batchNo === cmd.batchNo)) return fail(`batch number ${cmd.batchNo} already used`);
        if (this.batch) this.history.unshift(this.batch);
        const r = RECIPES[cmd.recipeId];
        this.ctl.loadBatch({ batchNo: cmd.batchNo, recipe: r, target: cmd.target }, nowMs);
        this.batch = {
          batchNo: cmd.batchNo,
          recipeId: r.id,
          product: r.product,
          presentation: r.presentation,
          target: cmd.target,
          status: 'IN_PROGRESS',
          createdBy: a.user,
          createdAtMs: nowMs,
          startedAtMs: null,
          completedAtMs: null,
          endReason: null,
          counters: structuredClone(this.ctl.counters),
          nozzles: structuredClone(this.ctl.nozzles),
          reconciliation: { loaded: 0, good: 0, rejected: 0, cleared: 0, inMachine: 0, unaccounted: 0, balanced: true },
          alarms: [],
          deviations: [],
          setpointChanges: [],
          signatures: [],
          oee: this.ctl.oee(),
        };
        this.devSeq = 0;
        this.log(nowMs, a.user, a.role, 'BATCH_CREATE', `${cmd.batchNo}: ${r.id} ${r.product} ${r.presentation}, target ${cmd.target || 'unlimited'}`, 'OK');
        this.emit('BATCH', `Batch ${cmd.batchNo} created by ${a.user}`, { batch: cmd.batchNo });
        return ok();
      }
      case 'END_BATCH': {
        const deny = this.deny(cmd, nowMs);
        if (deny) return deny;
        const b = this.batch;
        const fail = (reason: string): CommandResult => {
          this.log(nowMs, a.user, a.role, 'BATCH_END', `refused: ${reason}`, 'FAILED', { reason: cmd.reason });
          return no(reason);
        };
        if (!b || b.status !== 'IN_PROGRESS') return fail('no batch in progress');
        if (cmd.reason.trim().length < REASON_MIN) return fail(`a reason of at least ${REASON_MIN} characters is required`);
        if (!['STOPPED', 'IDLE', 'COMPLETE'].includes(this.ctl.state)) return fail(`machine must be STOPPED or IDLE (now ${this.ctl.state})`);
        if (this.ctl.inMachine > 0) return fail('bottles still in the machine: line clearance first');
        b.endReason = cmd.reason;
        this.deviation(nowMs, null, `Batch ended before completion: ${cmd.reason}`);
        this.complete(nowMs);
        this.log(nowMs, a.user, a.role, 'BATCH_END', `${b.batchNo} ended early`, 'OK', { reason: cmd.reason });
        return ok();
      }
      case 'SIGN_BATCH': {
        const deny = this.deny(cmd, nowMs);
        if (deny) return deny;
        const s = this.session!;
        const b = [this.batch, ...this.history].find((x) => x?.batchNo === cmd.batchNo) ?? null;
        const fail = (reason: string, outcome: AuditOutcome = 'FAILED'): CommandResult => {
          this.log(nowMs, s.username, s.role, 'E_SIGNATURE', `${cmd.meaning} on ${cmd.batchNo} refused: ${reason}`, outcome);
          return no(reason);
        };
        if (cmd.username !== s.username) return fail('the signer must be the logged-in user', 'DENIED');
        const good = replay && cmd.verified !== undefined ? cmd.verified : this.checkPassword(cmd.username, cmd.password);
        if (!good) {
          const u = this.users.get(s.username)!;
          u.failedAttempts += 1;
          if (u.failedAttempts >= MAX_FAILED_LOGINS) {
            u.locked = true;
            this.logout(nowMs, 'account locked after failed signatures');
          }
          return fail('password not verified');
        }
        this.users.get(s.username)!.failedAttempts = 0;
        if (!SIGN_RIGHTS[s.role].includes(cmd.meaning)) return fail(`${ROLE_LABEL[s.role]} cannot sign "${cmd.meaning}"`, 'DENIED');
        if (!b) return fail('unknown batch');
        if (cmd.meaning === 'PERFORMED') {
          if (b.status !== 'COMPLETE') return fail(`batch is ${b.status}; "Performed by" needs COMPLETE`);
        } else {
          if (b.status !== 'CLOSED') return fail(`batch is ${b.status}; release needs CLOSED`);
          if (b.signatures.some((x) => x.username === s.username)) return fail('the releasing signer must be a different person from the performer');
          if (!b.reconciliation.balanced) return fail(`reconciliation does not balance (${b.reconciliation.unaccounted} unaccounted)`);
        }
        const sig: Signature = {
          username: s.username,
          fullName: s.fullName,
          role: s.role,
          meaning: cmd.meaning,
          tMs: nowMs,
          ...(cmd.comment ? { comment: cmd.comment } : {}),
          recordHash: sha256(canonical({ ...b, signatures: b.signatures })),
        };
        b.signatures.push(sig);
        b.status = cmd.meaning === 'PERFORMED' ? 'CLOSED' : 'RELEASED';
        this.log(nowMs, s.username, s.role, 'E_SIGNATURE', `${cmd.meaning === 'PERFORMED' ? 'Performed by' : 'Reviewed and released by'} ${s.fullName} on ${b.batchNo} (record ${sig.recordHash.slice(0, 12)}…)`, 'OK', cmd.comment ? { reason: cmd.comment } : {});
        this.emit('BATCH', `Batch ${b.batchNo} ${b.status} (signed ${cmd.meaning} by ${s.username})`, { batch: b.batchNo, status: b.status });
        return ok();
      }
      default:
        return no('not a GMP command');
    }
  }

  private deny(cmd: Command, nowMs: number): CommandResult | null {
    const auth = this.authorize(cmd);
    if (auth.ok) return null;
    const a = this.actor();
    this.log(nowMs, a.user, a.role, 'COMMAND', `${describeCommand(cmd)} denied: ${auth.reason}`, 'DENIED');
    return { commandId: cmd.id, type: cmd.type, atMs: nowMs, accepted: false, reason: auth.reason };
  }

  private logout(nowMs: number, why: string): void {
    if (!this.session) return;
    const s = this.session;
    this.session = null;
    this.ctl.hmiSessionActive = false;
    this.log(nowMs, s.username, s.role, 'LOGOUT', why, 'OK');
    this.emit('GMP', `${s.username} logged out (${why})`);
  }

  private deviation(tMs: number, alarm: AlarmId | null, description: string): void {
    if (!this.batch || this.batch.status !== 'IN_PROGRESS') return;
    this.devSeq += 1;
    this.batch.deviations.push({ id: `DEV-${this.batch.batchNo}-${String(this.devSeq).padStart(2, '0')}`, tMs, alarmId: alarm, description });
  }

  private complete(nowMs: number): void {
    const b = this.batch;
    if (!b || b.status !== 'IN_PROGRESS') return;
    this.refresh();
    b.status = 'COMPLETE';
    b.completedAtMs = nowMs;
    this.ctl.endBatch();
    this.log(nowMs, 'SYSTEM', 'SYSTEM', 'BATCH_COMPLETE', `${b.batchNo}: ${b.counters.good} good, ${b.counters.rejected} rejected, ${b.counters.cleared} cleared${b.reconciliation.balanced ? '' : `, ${b.reconciliation.unaccounted} UNACCOUNTED`}`, 'OK');
    this.emit('BATCH', `Batch ${b.batchNo} COMPLETE`, { batch: b.batchNo });
  }

  /** Copy live controller data into the in-progress record. */
  private refresh(): void {
    const b = this.batch;
    if (!b || b.status !== 'IN_PROGRESS') return;
    b.counters = structuredClone(this.ctl.counters);
    b.nozzles = structuredClone(this.ctl.nozzles);
    b.oee = this.ctl.oee();
    const c = b.counters;
    const inMachine = this.ctl.inMachine;
    const unaccounted = c.loaded - (c.good + c.rejected + c.cleared + inMachine);
    b.reconciliation = { loaded: c.loaded, good: c.good, rejected: c.rejected, cleared: c.cleared, inMachine, unaccounted, balanced: unaccounted === 0 };
  }

  /** Called once per tick after the controller scan. */
  tick(nowMs: number): void {
    if (this.session && nowMs - this.session.lastActivityMs > SESSION_TIMEOUT_MS) this.logout(nowMs, 'inactivity timeout');
    const st = this.ctl.state;
    if (st !== this.lastState) {
      if (this.batch && this.batch.status === 'IN_PROGRESS') {
        if (st === 'EXECUTE' && this.batch.startedAtMs === null) this.batch.startedAtMs = nowMs;
        if (st === 'COMPLETE') this.complete(nowMs);
      }
      this.lastState = st;
    }
  }

  /** Controller trace events: alarms raised during a batch go into its record. */
  onEvent(kind: TraceKind, data: Record<string, string | number | boolean | null> | undefined, tMs: number, message: string): void {
    if (kind !== 'ALARM' || !data || data.transition !== 'RAISED') return;
    const b = this.batch;
    if (!b || b.status !== 'IN_PROGRESS') return;
    const id = data.alarm as AlarmId;
    b.alarms.push({ id, tMs, detail: message });
    const action = ALARMS[id].action;
    if (action === 'ABORT' || action === 'HOLD') this.deviation(tMs, id, `${ALARMS[id].title} (${action.toLowerCase()})`);
  }

  snapshot(auditTail = 300): GmpSnapshot {
    this.refresh();
    return {
      session: this.session ? { ...this.session } : null,
      users: [...this.users.values()].map(({ passwordHash: _h, ...u }) => u),
      batch: this.batch ? structuredClone(this.batch) : null,
      history: this.history.map((b) => structuredClone(b)),
      audit: this.audit.slice(-auditTail),
      auditCount: this.audit.length,
      chain: this.verifyChain(false),
    };
  }
}

/** Stable JSON: keys sorted, so the same content always hashes the same. */
export function canonical(v: unknown): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v ?? null);
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o)
    .filter((k) => o[k] !== undefined)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${canonical(o[k])}`)
    .join(',')}}`;
}
