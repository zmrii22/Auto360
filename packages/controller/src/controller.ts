/**
 * Virtual controller — the TypeScript counterpart of plc/PRG_Main.st.
 *
 * One call to scan() is one PLC scan: read the input image, evaluate edges,
 * timers and alarms, step the sequence, run the function blocks and write
 * the output image. It is deterministic. Time comes from the caller and
 * nothing reads a wall clock or Math.random.
 *
 * This is a simulator. It is NOT an IEC 61131-3 runtime and not a safety
 * controller.
 */
import {
  ALARMS,
  CONTROL_PARAMS,
  DEFAULT_CONFIG,
  LIMITS,
  SEVERITY_RANK,
  safeOutputs,
  type AlarmId,
  type Command,
  type CommandResult,
  type InputImage,
  type MachineConfig,
  type MachineMode,
  type MachineState,
  type OutputImage,
  type TraceKind,
} from '@autoline/contracts';
import { AlarmManager, type AlarmCondition } from './alarm-manager.ts';
import { Diverter } from './diverter.ts';
import { RTrig, Ton } from './primitives.ts';
import { ExitDebounce, ProductTracker } from './tracker.ts';

export interface ControllerEvent {
  kind: TraceKind;
  message: string;
  data?: Record<string, string | number | boolean | null>;
}

interface HmiTags {
  startPulse: boolean;
  stopPulse: boolean;
  resetPulse: boolean;
  jogA: boolean;
  jogB: boolean;
  jogConveyorMs: number;
}

export type StopReason = 'OPERATOR' | 'BATCH_COMPLETE' | 'LANE_FULL_PAUSE';

export class VirtualController {
  state: MachineState = 'IDLE';
  mode: MachineMode = 'AUTO';
  stateEnteredMs = 0;
  config: MachineConfig;
  outputs: OutputImage = safeOutputs();
  readonly alarms = new AlarmManager();
  readonly tracker = new ProductTracker();
  readonly divA = new Diverter('A');
  readonly divB = new Diverter('B');
  events: ControllerEvent[] = [];
  faultReason: string | null = null;
  stopReason: StopReason | null = null;
  lastHeartbeatMs = 0;
  connected = true;
  uptimeMs = 0;
  downtimeMs = 0;
  permissives: Record<string, boolean> = {};

  private nowMs = 0;
  private hmi: HmiTags = { startPulse: false, stopPulse: false, resetPulse: false, jogA: false, jogB: false, jogConveyorMs: 0 };
  private rStart = new RTrig();
  private rReset = new RTrig();
  private rEntry = new RTrig();
  private rClassify = new RTrig();
  private rExitA = new RTrig();
  private rExitB = new RTrig();
  private rReject = new RTrig();
  private dbExitA = new ExitDebounce();
  private dbExitB = new ExitDebounce();
  private dbReject = new ExitDebounce();
  private tonEntryDwell = new Ton(CONTROL_PARAMS.entryDwellLimitMs);
  private tonStall = new Ton(CONTROL_PARAMS.stallDetectMs);
  private tonPrecheckOk = new Ton(CONTROL_PARAMS.precheckMinMs);
  private precheckElapsedMs = 0;
  private runoutMs = 0;
  private precheckFailure: string | null = null;
  private stallLatched: string | null = null;
  private lastInputs: InputImage | null = null;

  constructor(config: MachineConfig = DEFAULT_CONFIG) {
    this.config = { ...config };
  }

  /** Mode A heartbeat from the in-process link. */
  heartbeat(nowMs: number): void {
    this.lastHeartbeatMs = nowMs;
  }

  // ---------------------------------------------------------------- commands

  applyCommand(cmd: Command, nowMs: number): CommandResult {
    const ok = (reason?: string): CommandResult => ({ commandId: cmd.id, type: cmd.type, accepted: true, atMs: nowMs, ...(reason ? { reason } : {}) });
    const no = (reason: string): CommandResult => {
      this.emit('REJECTED', `${cmd.type} rejected: ${reason}`, { command: cmd.type, origin: cmd.origin });
      return { commandId: cmd.id, type: cmd.type, accepted: false, reason, atMs: nowMs };
    };

    switch (cmd.type) {
      case 'START': {
        if (this.state !== 'IDLE') return no(`machine is ${this.state}; START is only accepted from IDLE`);
        if (this.mode !== 'AUTO') return no('machine is in MANUAL mode');
        const missing = this.missingPermissives();
        if (missing.length) return no(`permissives not healthy: ${missing.join(', ')}`);
        this.hmi.startPulse = true;
        return ok();
      }
      case 'STOP':
        this.hmi.stopPulse = true;
        return ok(this.state === 'RUNNING' || this.state === 'PRECHECK' ? undefined : `no effect in ${this.state}`);
      case 'RESET': {
        if (this.state !== 'FAULT') {
          return ok('no latched fault; nothing to reset');
        }
        const blockers = this.resetBlockers();
        if (blockers.length) return no(blockers.join('; '));
        this.hmi.resetPulse = true;
        return ok();
      }
      case 'ACKNOWLEDGE_ALARM': {
        const n = this.alarms.acknowledge(cmd.alarmId);
        return n > 0 ? ok(`${n} alarm(s) acknowledged`) : ok('nothing to acknowledge');
      }
      case 'SET_AUTO':
      case 'SET_MANUAL': {
        const target: MachineMode = cmd.type === 'SET_AUTO' ? 'AUTO' : 'MANUAL';
        if (this.mode === target) return ok(`already ${target}`);
        if (this.state !== 'IDLE') return no(`mode change only permitted in IDLE (machine is ${this.state})`);
        if (this.hmi.jogConveyorMs > 0 || this.divA.step !== 'HOME' || this.divB.step !== 'HOME') return no('wait for manual motion to finish');
        this.mode = target;
        this.emit('MODE', `Mode changed to ${target}`, { mode: target });
        return ok();
      }
      case 'SET_SPEED':
        return this.setParam(cmd, 'speedSetpoint', cmd.value, LIMITS.speed.min, LIMITS.speed.max, 'm/s', false);
      case 'SET_TARGET':
        return this.setParam(cmd, 'targetCount', cmd.value, LIMITS.targetCount.min, LIMITS.targetCount.max, 'units', true);
      case 'SET_FEED_INTERVAL':
        return this.setParam(cmd, 'feedIntervalMs', cmd.value, LIMITS.feedIntervalMs.min, LIMITS.feedIntervalMs.max, 'ms', true);
      case 'SET_LANE_CAPACITY':
        return this.setParam(cmd, cmd.lane === 'A' ? 'laneCapacityA' : 'laneCapacityB', cmd.value, LIMITS.laneCapacity.min, LIMITS.laneCapacity.max, 'units', true);
      case 'SET_LANE_FULL_RULE':
        if (this.state === 'RUNNING' || this.state === 'PRECHECK') {
          this.alarms.raiseEvent('ALM-012', `Lane-full rule change not permitted while ${this.state}`, nowMs);
          return no(`rule change not permitted while ${this.state}`);
        }
        this.config.laneFullRule = cmd.rule;
        this.emit('CONFIG', `Lane-full rule set to ${cmd.rule}`, { rule: cmd.rule });
        return ok();
      case 'JOG_DIVERTER_A':
      case 'JOG_DIVERTER_B': {
        const reason = this.manualDenied();
        if (reason) return no(reason);
        const fb = cmd.type === 'JOG_DIVERTER_A' ? this.divA : this.divB;
        if (fb.step !== 'HOME') return no(`diverter ${fb.name} busy (${fb.step})`);
        if (cmd.type === 'JOG_DIVERTER_A') this.hmi.jogA = true;
        else this.hmi.jogB = true;
        return ok(`jog ${fb.name} for ${CONTROL_PARAMS.jogDiverterMs} ms`);
      }
      case 'JOG_CONVEYOR': {
        const reason = this.manualDenied();
        if (reason) return no(reason);
        const ms = Math.min(cmd.durationMs, CONTROL_PARAMS.jogConveyorMaxMs);
        this.hmi.jogConveyorMs = ms;
        return ok(`jog conveyor ${ms} ms at ${CONTROL_PARAMS.jogConveyorSpeed} m/s${ms < cmd.durationMs ? ' (time-bounded)' : ''}`);
      }
      case 'RESET_COUNTERS':
        if (this.state === 'RUNNING' || this.state === 'PRECHECK' || this.state === 'STOPPING') return no(`counters can only be reset when stopped (machine is ${this.state})`);
        this.tracker.resetCounters();
        this.uptimeMs = 0;
        this.downtimeMs = 0;
        this.emit('CONFIG', 'Production counters reset');
        return ok();
      default:
        return no('command is not handled by the controller');
    }
  }

  // -------------------------------------------------------------------- scan

  scan(inp: InputImage, dtMs: number, nowMs: number): OutputImage {
    this.nowMs = nowMs;
    this.lastInputs = inp;

    // 1. Edge detection. HMI pulses are consumed as one-scan events.
    const startEdge = this.rStart.update(this.hmi.startPulse || inp.DI_StartPB);
    const stopReq = this.hmi.stopPulse || inp.DI_StopPB;
    const resetEdge = this.rReset.update(this.hmi.resetPulse || inp.DI_ResetPB);
    const jogA = this.hmi.jogA;
    const jogB = this.hmi.jogB;
    this.hmi.startPulse = false;
    this.hmi.stopPulse = false;
    this.hmi.resetPulse = false;
    this.hmi.jogA = false;
    this.hmi.jogB = false;

    const entryEdge = this.rEntry.update(inp.DI_PE_Entry);
    const classifyEdge = this.rClassify.update(inp.DI_PE_Classify);
    const exitAEdge = this.dbExitA.accept(this.rExitA.update(inp.DI_PE_ExitA), nowMs);
    const exitBEdge = this.dbExitB.accept(this.rExitB.update(inp.DI_PE_ExitB), nowMs);
    const rejectEdge = this.dbReject.accept(this.rReject.update(inp.DI_PE_Reject), nowMs);

    // 2. Link supervision.
    this.connected = nowMs - this.lastHeartbeatMs <= CONTROL_PARAMS.heartbeatTimeoutMs;

    // 3. Timers / supervision feeding alarms.
    const runCmdPrev = this.outputs.DO_ConveyorRun;
    const belMoving = inp.AI_ActualSpeed > CONTROL_PARAMS.standstillSpeed;
    this.tonEntryDwell.update(inp.DI_PE_Entry && belMoving, dtMs);
    const stallCond =
      this.state === 'RUNNING' && runCmdPrev && this.outputs.AO_SpeedRef > 0 && inp.AI_ActualSpeed < this.outputs.AO_SpeedRef * CONTROL_PARAMS.stallSpeedRatio;
    if (this.tonStall.update(stallCond, dtMs) && !this.stallLatched) {
      this.stallLatched = `Belt stalled: speed ${inp.AI_ActualSpeed.toFixed(2)} m/s vs reference ${this.outputs.AO_SpeedRef.toFixed(2)} m/s for ${CONTROL_PARAMS.stallDetectMs} ms`;
      this.alarms.raiseEvent('ALM-005', this.stallLatched, nowMs);
    }

    // 4. Product tracking (runs in every state so in-flight products are still confirmed).
    const trackOut = this.tracker.scan({
      nowMs,
      dtMs,
      encoderPulses: inp.AI_EncoderPulses,
      runCommanded: runCmdPrev && this.state === 'RUNNING',
      entryEdge,
      classifyEdge,
      classA: inp.DI_ClassA,
      classB: inp.DI_ClassB,
      exitAEdge,
      exitBEdge,
      rejectEdge,
      laneAFull: inp.DI_LaneA_Full,
      laneBFull: inp.DI_LaneB_Full,
      speedSetpoint: this.config.speedSetpoint,
      divAReady: this.divA.ready && inp.DI_DivA_Home && inp.DI_AirHealthy && this.isAutoMotion(),
      divBReady: this.divB.ready && inp.DI_DivB_Home && inp.DI_AirHealthy && this.isAutoMotion(),
    });
    this.handleTrackerNotices();

    // 5. Diverters.
    const prevErrA = this.divA.step === 'ERROR';
    const prevErrB = this.divB.step === 'ERROR';
    const divEnable = this.state !== 'FAULT' && inp.DI_AirHealthy;
    this.divA.update({ fire: trackOut.fireA || jogA, enable: divEnable, homeFb: inp.DI_DivA_Home, extendedFb: inp.DI_DivA_Extended, airOk: inp.DI_AirHealthy, dtMs, holdMs: jogA ? CONTROL_PARAMS.jogDiverterMs : CONTROL_PARAMS.diverterHoldMs });
    this.divB.update({ fire: trackOut.fireB || jogB, enable: divEnable, homeFb: inp.DI_DivB_Home, extendedFb: inp.DI_DivB_Extended, airOk: inp.DI_AirHealthy, dtMs, holdMs: jogB ? CONTROL_PARAMS.jogDiverterMs : CONTROL_PARAMS.diverterHoldMs });
    if (!prevErrA && this.divA.errorDetail) this.alarms.raiseEvent('ALM-007', this.divA.errorDetail, nowMs);
    if (!prevErrB && this.divB.errorDetail) this.alarms.raiseEvent('ALM-007', this.divB.errorDetail, nowMs);

    // 6. Alarm evaluation (level conditions). Detection-latched faults
    //    (ALM-005/007/011/013) are raised as latched events at detection.
    const running = this.state === 'RUNNING' || this.state === 'STOPPING' || this.state === 'PRECHECK';
    const cond: Partial<Record<AlarmId, AlarmCondition>> = {
      'ALM-001': { active: !inp.DI_EStopHealthy, detail: 'DI_EStopHealthy = FALSE' },
      'ALM-002': { active: !inp.DI_GuardHealthy, detail: 'DI_GuardHealthy = FALSE' },
      'ALM-003': {
        active: inp.DI_DriveFault || (running && this.state !== 'PRECHECK' && !inp.DI_DriveReady && inp.DI_EStopHealthy && inp.DI_GuardHealthy),
        detail: inp.DI_DriveFault ? 'DI_DriveFault = TRUE' : 'DI_DriveReady lost while running',
      },
      'ALM-004': { active: !inp.DI_AirHealthy, detail: 'DI_AirHealthy = FALSE — diverters inhibited' },
      'ALM-006': { active: this.tonEntryDwell.Q, detail: `DI_PE_Entry TRUE > ${CONTROL_PARAMS.entryDwellLimitMs} ms with belt moving` },
      'ALM-008': {
        active: inp.DI_LaneA_Full || inp.DI_LaneB_Full,
        detail: `${[inp.DI_LaneA_Full ? 'Lane A' : '', inp.DI_LaneB_Full ? 'Lane B' : ''].filter(Boolean).join(' + ')} bin full — rule ${this.config.laneFullRule}`,
      },
      'ALM-009': { active: !this.connected, detail: `No heartbeat for ${nowMs - this.lastHeartbeatMs} ms (limit ${CONTROL_PARAMS.heartbeatTimeoutMs} ms)` },
    };
    this.alarms.evaluate(cond, nowMs);
    this.permissives = this.computePermissives(inp);

    // 7. Fault trip: any tripping alarm present forces FAULT from any state.
    if (this.state !== 'FAULT' && this.alarms.hasTrippingAlarm()) {
      const first = this.alarms.list().find((a) => ALARMS[a.id].tripsMachine);
      this.enterFault(first ? `${first.id} ${ALARMS[first.id].title}` : 'Tripping alarm');
    }

    // 8. Sequence (FB_MachineSequence).
    this.sequence(inp, dtMs, startEdge, stopReq, resetEdge);

    // 9. Outputs.
    this.writeOutputs(inp, dtMs);
    this.drainAlarmTransitions();
    return this.outputs;
  }

  // ---------------------------------------------------------------- sequence

  private sequence(inp: InputImage, dtMs: number, startEdge: boolean, stopReq: boolean, resetEdge: boolean): void {
    switch (this.state) {
      case 'IDLE':
        if (startEdge) {
          const missing = this.missingPermissives();
          if (this.mode !== 'AUTO') this.emit('REJECTED', 'START edge ignored: MANUAL mode');
          else if (missing.length) this.emit('REJECTED', `START edge ignored: ${missing.join(', ')}`);
          else this.transition('PRECHECK', 'Start edge with permissives healthy');
        }
        break;

      case 'PRECHECK': {
        this.precheckElapsedMs += dtMs;
        const failing = this.precheckFailures(inp);
        this.tonPrecheckOk.update(failing.length === 0, dtMs);
        if (stopReq) {
          this.transition('IDLE', 'Stop during pre-start');
        } else if (this.tonPrecheckOk.Q) {
          this.transition('RUNNING', 'Pre-start checks passed');
        } else if (this.precheckElapsedMs >= CONTROL_PARAMS.precheckTimeoutMs) {
          this.precheckFailure = `Pre-start timeout: ${failing.join(', ') || 'checks not stable'}`;
          this.alarms.raiseEvent('ALM-013', this.precheckFailure, this.nowMs);
          this.enterFault(`ALM-013 ${ALARMS['ALM-013'].title}`);
        }
        break;
      }

      case 'RUNNING': {
        const counted = this.tracker.counters.acceptedA + this.tracker.counters.acceptedB + this.tracker.counters.rejected;
        const pauseForLane = this.config.laneFullRule === 'PAUSE' && (inp.DI_LaneA_Full || inp.DI_LaneB_Full);
        if (stopReq) {
          this.stopReason = 'OPERATOR';
          this.transition('STOPPING', 'Operator STOP');
        } else if (this.config.targetCount > 0 && counted >= this.config.targetCount) {
          this.runoutMs += dtMs;
          if (this.runoutMs >= CONTROL_PARAMS.batchRunoutMs) {
            this.stopReason = 'BATCH_COMPLETE';
            this.transition('STOPPING', `Batch target ${this.config.targetCount} reached`);
          }
        } else if (pauseForLane) {
          this.stopReason = 'LANE_FULL_PAUSE';
          this.transition('STOPPING', 'Lane bin full (rule PAUSE)');
        }
        this.uptimeMs += dtMs;
        break;
      }

      case 'STOPPING':
        if (inp.AI_ActualSpeed <= CONTROL_PARAMS.standstillSpeed && this.outputs.AO_SpeedRef === 0) {
          this.transition('IDLE', 'Belt at standstill');
        }
        break;

      case 'FAULT':
        this.downtimeMs += dtMs;
        if (resetEdge) {
          const blockers = this.resetBlockers();
          if (blockers.length) {
            this.emit('REJECTED', `RESET refused: ${blockers.join('; ')}`);
          } else {
            const removed = this.alarms.reset();
            const purge = removed.some((id) => ALARMS[id].invalidatesTracking);
            this.divA.reset(inp.DI_DivA_Home);
            this.divB.reset(inp.DI_DivB_Home);
            this.stallLatched = null;
            this.tonStall.reset();
            this.precheckFailure = null;
            if (purge) {
              const n = this.tracker.purge();
              this.emit('TRACK', `Tracking purged after integrity fault (${n} slot(s) discarded)`, { purged: n });
            } else {
              this.tracker.clearLatches();
            }
            this.faultReason = null;
            this.transition('IDLE', 'RESET accepted. Machine stays stopped until a fresh START');
            // Swallow any START held through the reset: a fresh edge is required (FAT-15).
            this.rStart.reset(true);
          }
        }
        break;
    }
  }

  private transition(to: MachineState, why: string): void {
    const from = this.state;
    this.state = to;
    this.stateEnteredMs = this.nowMs;
    if (to === 'PRECHECK') {
      this.precheckElapsedMs = 0;
      this.tonPrecheckOk.reset();
    }
    if (to === 'RUNNING') {
      this.stopReason = null;
      this.runoutMs = 0;
    }
    this.emit('STATE', `${from} → ${to}: ${why}`, { from, to });
  }

  private enterFault(reason: string): void {
    this.faultReason = reason;
    this.transition('FAULT', reason);
    this.hmi.jogConveyorMs = 0;
  }

  // ----------------------------------------------------------------- outputs

  private writeOutputs(inp: InputImage, dtMs: number): void {
    const o = safeOutputs();
    switch (this.state) {
      case 'RUNNING': {
        o.DO_ConveyorRun = true;
        o.AO_SpeedRef = this.config.speedSetpoint;
        const c = this.tracker.counters;
        const targetFed = this.config.targetCount > 0 && c.entered >= this.config.targetCount;
        o.DO_FeederEnable = !targetFed;
        break;
      }
      case 'STOPPING':
        // Controlled stop: keep the drive enabled with a zero reference until standstill.
        o.DO_ConveyorRun = inp.AI_ActualSpeed > CONTROL_PARAMS.standstillSpeed;
        o.AO_SpeedRef = 0;
        break;
      case 'IDLE':
        if (this.mode === 'MANUAL' && this.hmi.jogConveyorMs > 0) {
          if (this.manualDenied() === null && inp.DI_DriveReady && !inp.DI_DriveFault) {
            o.DO_ConveyorRun = true;
            o.AO_SpeedRef = CONTROL_PARAMS.jogConveyorSpeed;
            this.hmi.jogConveyorMs = Math.max(0, this.hmi.jogConveyorMs - dtMs);
          } else {
            this.hmi.jogConveyorMs = 0;
          }
        }
        break;
      default:
        break;
    }
    if (this.state !== 'FAULT') {
      o.DO_DivA_Extend = this.divA.cmdExtend;
      o.DO_DivB_Extend = this.divB.cmdExtend;
    }
    o.DO_LampGreen = this.state === 'RUNNING';
    o.DO_LampAmber =
      this.state === 'PRECHECK' || this.state === 'STOPPING' || (this.state === 'IDLE' && (this.mode === 'MANUAL' || this.missingPermissives().length === 0));
    o.DO_LampRed = this.state === 'FAULT' || this.alarms.hasPresent(SEVERITY_RANK.HIGH);
    o.DO_Buzzer = this.alarms.hasUnacknowledged(SEVERITY_RANK.MEDIUM);
    this.outputs = o;
  }

  // -------------------------------------------------------------- permissives

  private computePermissives(inp: InputImage): Record<string, boolean> {
    return {
      'E-stop healthy': inp.DI_EStopHealthy,
      'Guard closed': inp.DI_GuardHealthy,
      'Air pressure': inp.DI_AirHealthy,
      'Drive ready': inp.DI_DriveReady && !inp.DI_DriveFault,
      'Diverters home': inp.DI_DivA_Home && inp.DI_DivB_Home,
      'Controller link': this.connected,
      'No latched fault': !this.alarms.hasTrippingAlarm(),
      'Lanes available': !(this.config.laneFullRule === 'PAUSE' && (inp.DI_LaneA_Full || inp.DI_LaneB_Full)),
    };
  }

  missingPermissives(): string[] {
    if (!this.lastInputs) return [];
    const p = this.computePermissives(this.lastInputs);
    return Object.entries(p)
      .filter(([, v]) => !v)
      .map(([k]) => k);
  }

  private precheckFailures(inp: InputImage): string[] {
    const f: string[] = [];
    if (!inp.DI_DriveReady) f.push('drive not ready');
    if (inp.DI_DriveFault) f.push('drive fault');
    if (!inp.DI_AirHealthy) f.push('air pressure low');
    if (!inp.DI_DivA_Home) f.push('diverter A not home');
    if (!inp.DI_DivB_Home) f.push('diverter B not home');
    if (!inp.DI_GuardHealthy) f.push('guard open');
    if (!inp.DI_EStopHealthy) f.push('E-stop');
    return f;
  }

  private resetBlockers(): string[] {
    const out: string[] = [];
    for (const a of this.alarms.resetBlockers()) {
      out.push(`${a.id} ${a.active ? 'condition still active' : 'not acknowledged'}`);
    }
    const inp = this.lastInputs;
    if (inp && this.divA.step === 'ERROR' && !inp.DI_DivA_Home) out.push('diverter A not at home position');
    if (inp && this.divB.step === 'ERROR' && !inp.DI_DivB_Home) out.push('diverter B not at home position');
    return out;
  }

  private manualDenied(): string | null {
    if (this.mode !== 'MANUAL') return `manual jog requires MANUAL mode (mode is ${this.mode})`;
    if (this.state !== 'IDLE') return `manual jog requires IDLE (machine is ${this.state})`;
    const inp = this.lastInputs;
    if (inp && !inp.DI_EStopHealthy) return 'E-stop not healthy';
    if (inp && !inp.DI_GuardHealthy) return 'guard not closed';
    if (inp && !inp.DI_AirHealthy) return 'air pressure low';
    return null;
  }

  private isAutoMotion(): boolean {
    return this.state === 'RUNNING' || this.state === 'STOPPING';
  }

  private setParam(
    cmd: Command,
    key: 'speedSetpoint' | 'targetCount' | 'feedIntervalMs' | 'laneCapacityA' | 'laneCapacityB',
    value: number,
    min: number,
    max: number,
    unit: string,
    integer: boolean,
  ): CommandResult {
    const bad = !Number.isFinite(value) || value < min || value > max || (integer && !Number.isInteger(value));
    if (bad) {
      const reason = `${key} = ${value} ${unit} rejected: permitted range ${min}–${max} ${unit}${integer ? ' (integer)' : ''}. Value preserved at ${this.config[key]} ${unit}`;
      this.alarms.raiseEvent('ALM-012', reason, this.nowMs);
      this.drainAlarmTransitions();
      this.emit('REJECTED', reason, { command: cmd.type, origin: cmd.origin });
      return { commandId: cmd.id, type: cmd.type, accepted: false, reason, atMs: this.nowMs };
    }
    const prev = this.config[key];
    this.config[key] = value;
    this.emit('CONFIG', `${key}: ${prev} → ${value} ${unit}`, { key, from: prev, to: value });
    return { commandId: cmd.id, type: cmd.type, accepted: true, atMs: this.nowMs };
  }

  // ------------------------------------------------------------------ events

  private handleTrackerNotices(): void {
    for (const n of this.tracker.drainNotices()) {
      switch (n.kind) {
        case 'ENTRY':
          this.emit('TRACK', `Slot #${n.slotId} registered at entry photoeye`, { slot: n.slotId });
          break;
        case 'CLASSIFIED':
          this.emit('TRACK', `Slot #${n.slotId} classified ${n.cls} → ${n.destination}`, {
            slot: n.slotId,
            cls: n.cls,
            dest: n.destination,
          });
          break;
        case 'REROUTED':
          this.emit('TRACK', `Slot #${n.slotId}: lane ${n.lane} bin full → rerouted to REJECT`, { slot: n.slotId, lane: n.lane });
          break;
        case 'UNCLASSIFIED':
          this.emit('TRACK', `Slot #${n.slotId} passed classifier without result → REJECT`, { slot: n.slotId });
          break;
        case 'CLASSIFY_NO_SLOT':
          this.emit('TRACK', 'Classifier edge with no tracked product in window (ignored)');
          break;
        case 'DIVERT':
          this.emit('TRACK', `Diverter ${n.lane} fired for slot #${n.slotId}`, { slot: n.slotId, lane: n.lane });
          break;
        case 'MISSED_DIVERT':
          this.emit('TRACK', `Diverter ${n.lane} not ready for slot #${n.slotId} → REJECT`, { slot: n.slotId, lane: n.lane });
          break;
        case 'CONFIRMED':
          this.emit('COUNT', `Slot #${n.slotId} confirmed at ${n.destination === 'REJECT' ? 'reject' : `lane ${n.destination}`} exit`, {
            slot: n.slotId,
            dest: n.destination,
          });
          break;
        case 'UNTRACKED_EXIT':
          this.alarms.raiseEvent('ALM-014', `Exit sensor ${n.sensor} edge with no matching tracked product. Not counted`, this.nowMs);
          break;
        case 'AMBIGUOUS':
          this.alarms.raiseEvent('ALM-010', `Slot #${n.slotId}: both class bits TRUE → REJECT`, this.nowMs);
          break;
        case 'MISSED_EXIT':
          this.alarms.raiseEvent('ALM-011', n.detail, this.nowMs);
          break;
        case 'TRAVEL_TIMEOUT':
          this.alarms.raiseEvent('ALM-005', n.detail, this.nowMs);
          break;
      }
    }
  }

  private drainAlarmTransitions(): void {
    for (const t of this.alarms.drainTransitions()) {
      this.emit(t.kind === 'ACKNOWLEDGED' ? 'ACK' : 'ALARM', `${t.id} ${ALARMS[t.id].title}: ${t.kind}${t.detail ? ` (${t.detail})` : ''}`, {
        alarm: t.id,
        transition: t.kind,
      });
    }
  }

  private emit(kind: TraceKind, message: string, data?: ControllerEvent['data']): void {
    this.events.push(data ? { kind, message, data } : { kind, message });
  }

  drainEvents(): ControllerEvent[] {
    this.drainAlarmTransitions();
    const e = this.events;
    this.events = [];
    return e;
  }
}
