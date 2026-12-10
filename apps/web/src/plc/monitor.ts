/**
 * Online-monitoring resolver for the PLC Online page.
 *
 * Maps Structured Text variable names (as written in plc/codesys/*.st) to
 * values in the TypeScript controller's snapshot. The ST code itself is not
 * executing anywhere: every value shown comes from the TS controller, and a
 * name is only resolved when the TS controller has the same quantity.
 *
 *   io       the I/O image (same tag names in GVL_IO and the TS contract)
 *   ctrl     a controller variable exposed in the snapshot
 *   derived  computed for display from snapshot values, using the same
 *            expression as the ST line that defines it
 */
import { ALARMS, IO_DICTIONARY, SEVERITY_RANK, type IoTag, type SimSnapshot } from '@autoline/contracts';

export type MonSource = 'io' | 'ctrl' | 'derived';

export interface MonValue {
  text: string;
  /** Boolean value, for TRUE/FALSE styling; null for non-BOOL. */
  bool: boolean | null;
  source: MonSource;
  type: string;
}

type Raw = boolean | number | string;
type Getter = (s: SimSnapshot) => Raw;

const IO_TYPE = new Map<string, string>(IO_DICTIONARY.map((p) => [p.tag, p.iecType]));

const producing = (s: SimSnapshot) => s.state === 'EXECUTE' || s.state === 'COMPLETING';
const aborted = (s: SimSnapshot) => s.state === 'ABORTING' || s.state === 'ABORTED';
const infeedWanted = (s: SimSnapshot) => {
  const t = s.batch?.target ?? 0;
  return t === 0 || s.counters.good + s.pendingGood < t;
};

/** Controller variables exposed in the snapshot. Key = fully qualified ST name. */
const CTRL: Record<string, [Getter, string]> = {
  'fbState.eState': [(s) => s.state, 'E_PackMLState'],
  'GVL_HMI.eState': [(s) => s.state, 'E_PackMLState'],
  eStep: [(s) => s.step, 'E_CycleStep'],
  'GVL_HMI.eStep': [(s) => s.step, 'E_CycleStep'],
  'GVL_HMI.eMode': [(s) => s.mode, 'E_MachineMode'],
  'GVL_HMI.xSessionActive': [(s) => s.hmiSessionActive, 'BOOL'],
  'GVL_HMI.xLineClearancePending': [(s) => s.lineClearancePending, 'BOOL'],
  'GVL_HMI.xBatchLoaded': [(s) => s.batch !== null, 'BOOL'],
  'GVL_HMI.sBatchNo': [(s) => (s.batch ? `'${s.batch.batchNo}'` : "''"), 'STRING'],
  'GVL_HMI.udiBatchTarget': [(s) => s.batch?.target ?? 0, 'UDINT'],
  'GVL_HMI.uiPendingGood': [(s) => s.pendingGood, 'UINT'],
  uiPendingGood: [(s) => s.pendingGood, 'UINT'],
  'GVL_HMI.udiLastCycleMs': [(s) => s.lastCycleMs ?? 0, 'UDINT'],
  'GVL_HMI.stCounters.udiLoaded': [(s) => s.counters.loaded, 'UDINT'],
  'GVL_HMI.stCounters.udiGood': [(s) => s.counters.good, 'UDINT'],
  'GVL_HMI.stCounters.udiRejected': [(s) => s.counters.rejected, 'UDINT'],
  'GVL_HMI.stCounters.udiCleared': [(s) => s.counters.cleared, 'UDINT'],
  'GVL_HMI.stCounters.udiCycles': [(s) => s.counters.cycles, 'UDINT'],
  'GVL_HMI.stCounters.udiSkippedDoses': [(s) => s.counters.skippedDoses, 'UDINT'],
  'GVL_Setpoints.uiCycleRateLimit': [(s) => s.setpoints.cycleRateLimit, 'UINT'],
  'GVL_Setpoints.rFillTrimPct': [(s) => s.setpoints.fillTrimPct, 'REAL'],
  'GVL_Setpoints.xWeightControl': [(s) => s.setpoints.weightControl === 1, 'BOOL'],
};

/** Derived for display. Each mirrors the ST expression that defines the variable. */
const DERIVED: Record<string, [Getter, string]> = {
  xBasicOk: [(s) => ['eStop', 'doors', 'air', 'indexServo', 'pumps', 'vision'].every((k) => s.permissives[k] !== false), 'BOOL'],
  xHomed: [(s) => s.inputs.DI_IndexInPosition && s.inputs.DI_NozzleBeamUp && s.inputs.DI_CapperUp && s.inputs.DI_RejectPushersHome, 'BOOL'],
  xProducing: [producing, 'BOOL'],
  xAborted: [aborted, 'BOOL'],
  xCycleState: [(s) => producing(s) || s.state === 'HOLDING' || s.state === 'STOPPING', 'BOOL'],
  xInfeedWanted: [infeedWanted, 'BOOL'],
  xSuspend: [(s) => s.inputs.DI_TankLowLow || !s.inputs.DI_CapChuteOK || s.inputs.DI_OutfeedFull || (infeedWanted(s) && !s.inputs.DI_InfeedBottlesOK), 'BOOL'],
  xTankInlet: [(s) => s.outputs.DO_TankInletValve, 'BOOL'],
  'fbAlarm.xHighPresent': [(s) => s.alarms.some((a) => SEVERITY_RANK[ALARMS[a.id].severity] <= SEVERITY_RANK.HIGH), 'BOOL'],
  'fbAlarm.xUnackedMedium': [(s) => s.alarms.some((a) => !a.acknowledged && SEVERITY_RANK[ALARMS[a.id].severity] <= SEVERITY_RANK.MEDIUM), 'BOOL'],
  'fbAlarm.xAbortPresent': [(s) => s.alarms.some((a) => ALARMS[a.id].action === 'ABORT'), 'BOOL'],
};

const NOZZLE = /^GVL_HMI\.astNozzle\[([1-4])\]\.(rCorrection|udiGeneration|uiConsecutiveRejects)$/;

/** Qualify a name as it is written inside `file` (GVL-local and FB-local names). */
export function qualify(name: string, file: string): string {
  if (file.startsWith('GVL_') && !name.includes('.')) return `${file}.${name}`;
  if (file === 'FB_PackMLState' && name === 'eState') return 'fbState.eState';
  return name;
}

function fmt(v: Raw, type: string): string {
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
  if (typeof v === 'string') return v;
  if (type === 'REAL' || type === 'LREAL') return v.toFixed(Math.abs(v) >= 100 ? 1 : 3);
  return String(Math.round(v));
}

function make(v: Raw, type: string, source: MonSource): MonValue {
  return { text: fmt(v, type), bool: typeof v === 'boolean' ? v : null, source, type };
}

export function resolve(name: string, file: string, s: SimSnapshot): MonValue | null {
  const q = qualify(name, file);
  const tag = q.startsWith('GVL_IO.') ? q.slice(7) : q;
  const ioType = IO_TYPE.get(tag);
  if (ioType) {
    const v = tag in s.inputs ? s.inputs[tag as IoTag & keyof SimSnapshot['inputs']] : s.outputs[tag as IoTag & keyof SimSnapshot['outputs']];
    return make(v, ioType, 'io');
  }
  const c = CTRL[q];
  if (c) return make(c[0](s), c[1], 'ctrl');
  const d = DERIVED[q];
  if (d) return make(d[0](s), d[1], 'derived');
  const m = NOZZLE.exec(q);
  if (m) {
    const n = s.nozzles[Number(m[1]) - 1];
    if (!n) return null;
    if (m[2] === 'rCorrection') return make(n.correction, 'REAL', 'ctrl');
    if (m[2] === 'udiGeneration') return make(n.generation, 'UDINT', 'ctrl');
    return make(n.consecutiveRejects, 'UINT', 'ctrl');
  }
  return null;
}

/** Every name the resolver knows, for the watch-list picker. */
export function knownNames(): string[] {
  const nozzle = [1, 2, 3, 4].flatMap((h) => [`GVL_HMI.astNozzle[${h}].rCorrection`, `GVL_HMI.astNozzle[${h}].uiConsecutiveRejects`]);
  return [...IO_DICTIONARY.map((p) => `GVL_IO.${p.tag}`), ...Object.keys(CTRL), ...Object.keys(DERIVED), ...nozzle];
}

export const SOURCE_LABEL: Record<MonSource, string> = {
  io: 'I/O image',
  ctrl: 'controller variable',
  derived: 'derived from snapshot',
};
