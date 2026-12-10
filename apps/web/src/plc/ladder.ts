/**
 * Ladder-diagram (LD) view of selected output rungs, for the PLC Online page.
 *
 * Each rung is the same logic as the ST line it cites, drawn in IEC 61131-3
 * LD symbols. Contact states come from the snapshot; the coil shows the
 * controller's actual output, so a rung that does not match the controller
 * would visibly disagree with its own power flow.
 */
import type { SimSnapshot } from '@autoline/contracts';
import { resolve } from './monitor.ts';

export interface Contact {
  kind: 'no' | 'nc' | 'cmp';
  /** Variable name above the symbol, or the comparison text for 'cmp'. */
  label: string;
  /** The variable value (for 'cmp': the comparison result). */
  get: (s: SimSnapshot) => boolean;
}

export interface Parallel {
  kind: 'par';
  branches: Contact[][];
}

export type Elem = Contact | Parallel;

export interface Rung {
  id: string;
  title: string;
  comment: string;
  elems: Elem[];
  coil: { label: string; get: (s: SimSnapshot) => boolean; internal?: boolean };
  /** ST source it mirrors. */
  st: string;
}

const io = (tag: string) => (s: SimSnapshot) => resolve(tag, 'PRG_Main', s)?.bool === true;
const no = (tag: string): Contact => ({ kind: 'no', label: tag, get: io(tag) });
const nc = (tag: string): Contact => ({ kind: 'nc', label: tag, get: io(tag) });
const stateIs = (st: string): Contact => ({ kind: 'cmp', label: `eState = ${st}`, get: (s) => s.state === st });

export const RUNGS: Rung[] = [
  {
    id: 'basic-ok',
    title: 'Basic permissives',
    comment: 'All six utilities and devices healthy. Every motion and the START command need this.',
    elems: ['DI_EStopHealthy', 'DI_DoorsClosed', 'DI_AirHealthy', 'DI_IndexServoReady', 'DI_PumpReady', 'DI_VisionReady'].map(no),
    coil: { label: 'xBasicOk', get: io('xBasicOk'), internal: true },
    st: 'PRG_Main.st:116',
  },
  {
    id: 'homed',
    title: 'Machine at home position',
    comment: 'Index in position, nozzle beam up, capping head up, reject pushers retracted. RESETTING needs this to reach IDLE.',
    elems: ['DI_IndexInPosition', 'DI_NozzleBeamUp', 'DI_CapperUp', 'DI_RejectPushersHome'].map(no),
    coil: { label: 'xHomed', get: io('xHomed'), internal: true },
    st: 'PRG_Main.st:118',
  },
  {
    id: 'tank',
    title: 'Product tank inlet (seal-in with hysteresis)',
    comment: 'Opens below 40 %, holds itself on through its own contact, drops out above 80 %. Closed while aborted.',
    elems: [
      {
        kind: 'par',
        branches: [
          [{ kind: 'cmp', label: 'AI_TankLevel < 40', get: (s) => s.inputs.AI_TankLevel < 40 }],
          [no('DO_TankInletValve'), { kind: 'cmp', label: 'AI_TankLevel <= 80', get: (s) => s.inputs.AI_TankLevel <= 80 }],
        ],
      },
      nc('xAborted'),
    ],
    coil: { label: 'DO_TankInletValve', get: io('DO_TankInletValve') },
    st: 'PRG_Main.st:577',
  },
  {
    id: 'green',
    title: 'Stack light green',
    comment: 'On while the machine is producing.',
    elems: [{ kind: 'par', branches: [[stateIs('EXECUTE')], [stateIs('COMPLETING')]] }],
    coil: { label: 'DO_LampGreen', get: io('DO_LampGreen') },
    st: 'PRG_Main.st:588',
  },
  {
    id: 'red',
    title: 'Stack light red',
    comment: 'On when aborted, or while any HIGH or CRITICAL alarm is listed.',
    elems: [{ kind: 'par', branches: [[stateIs('ABORTING')], [stateIs('ABORTED')], [no('fbAlarm.xHighPresent')]] }],
    coil: { label: 'DO_LampRed', get: io('DO_LampRed') },
    st: 'PRG_Main.st:587',
  },
  {
    id: 'horn',
    title: 'Alarm horn',
    comment: 'Sounds while a MEDIUM or higher alarm is not acknowledged. Acknowledge silences it.',
    elems: [no('fbAlarm.xUnackedMedium')],
    coil: { label: 'DO_Buzzer', get: io('DO_Buzzer') },
    st: 'PRG_Main.st:595',
  },
  {
    id: 'outfeed',
    title: 'Outfeed conveyor',
    comment: 'Runs except when aborted.',
    elems: [nc('xAborted')],
    coil: { label: 'DO_OutfeedRun', get: io('DO_OutfeedRun') },
    st: 'PRG_Main.st:585',
  },
];

export function closed(c: Contact, s: SimSnapshot): boolean {
  const v = c.get(s);
  return c.kind === 'nc' ? !v : v;
}
