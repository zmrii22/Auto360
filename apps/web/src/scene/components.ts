/** Machine components shown in the 3D view, with their logical I/O, alarms and fault hooks. */
import { HEAD_LIST, tagN, type AlarmId, type FaultKind, type IoTag } from '@autoline/contracts';

export type ComponentId = 'infeed' | 'index' | 'tare-in' | 'filler' | 'tank' | 'capper' | 'cap-feed' | 'tare-out' | 'vision' | 'reject' | 'outfeed' | 'guard' | 'beacon' | 'hmi';

export interface MachineComponent {
  id: ComponentId;
  name: string;
  designation: string;
  description: string;
  tags: IoTag[];
  alarms: AlarmId[];
  faults: FaultKind[];
  st: string;
}

const per = <T extends string>(prefix: T): IoTag[] => HEAD_LIST.map((h) => tagN(prefix, h) as IoTag);

export const COMPONENTS: Record<ComponentId, MachineComponent> = {
  infeed: {
    id: 'infeed',
    name: 'Infeed and bottle sensing',
    designation: '=IF1 · accumulation + 4 presence sensors',
    description: 'Empty bottles queue on the infeed. On each index four bottles enter group 0, where four presence sensors load the shift register.',
    tags: ['DO_InfeedEnable', 'DI_InfeedBottlesOK', 'DI_BottleDown', ...per('DI_BottlePresent')],
    alarms: ['ALM-014', 'ALM-018'],
    faults: ['INFEED_STARVED', 'BOTTLE_DOWN', 'BAD_TARE'],
    st: 'PRG_Main (infeed), FB_ShiftRegister',
  },
  index: {
    id: 'index',
    name: 'Index servo (pitch conveyor)',
    designation: '=M1 · servo, 4 pitches per index',
    description: 'Intermittent motion: each index moves the bottle train four 90 mm pitches, so every group advances one station. 420 ms per move.',
    tags: ['DO_IndexStart', 'DI_IndexInPosition', 'DI_IndexServoReady', 'DI_IndexServoFault'],
    alarms: ['ALM-003', 'ALM-004'],
    faults: ['INDEX_SERVO_FAULT', 'INDEX_JAM'],
    st: 'FB_IndexServo',
  },
  'tare-in': {
    id: 'tare-in',
    name: 'Tare-in check-weigher',
    designation: '=WT1..4 · 4 load cells',
    description: 'Weighs every empty bottle. Bottles outside the recipe tare window are marked TARE reject and are not filled.',
    tags: per('AI_TareIn'),
    alarms: ['ALM-017'],
    faults: ['BAD_TARE', 'LOADCELL_FAULT'],
    st: 'FB_CheckWeigher (tare-in)',
  },
  filler: {
    id: 'filler',
    name: 'Filling station: 4 nozzles, 4 servo pumps',
    designation: '=FS1 · bottom-up nozzles',
    description: 'The nozzle beam dives into the bottles and each servo piston pump doses its volume setpoint. No bottle, no fill: a pump is only commanded for an occupied, accepted slot.',
    tags: ['DO_NozzleDive', 'DI_NozzleBeamUp', 'DI_NozzleBeamDown', 'DI_PumpReady', ...per('DO_PumpDose'), ...per('AO_PumpVolume'), ...per('DI_PumpBusy')],
    alarms: ['ALM-006', 'ALM-021', 'ALM-010', 'ALM-011'],
    faults: ['NOZZLE_STUCK', 'PUMP_FAULT', 'NOZZLE_DRIFT'],
    st: 'FB_FillStation',
  },
  tank: {
    id: 'tank',
    name: 'Product buffer tank',
    designation: '=T1 · 40 L, level transmitter',
    description: 'Feeds the dosing pumps. The inlet valve opens below 40 % and closes above 80 %. Low warns; low-low suspends the line.',
    tags: ['AI_TankLevel', 'DO_TankInletValve', 'DI_TankLow', 'DI_TankLowLow'],
    alarms: ['ALM-012', 'ALM-013'],
    faults: ['TANK_SUPPLY_FAIL'],
    st: 'PRG_Main (tank)',
  },
  capper: {
    id: 'capper',
    name: 'Capping station: 4 spindles',
    designation: '=CP1 · torque-monitored spindles',
    description: 'The head lowers, the spindles screw the caps on and report final torque. Torque outside the recipe window rejects the bottle.',
    tags: ['DO_CapperDown', 'DO_CapperSpin', 'DI_CapperUp', 'DI_CapperDown', ...per('AI_CapTorque')],
    alarms: ['ALM-007'],
    faults: ['CAPPER_STUCK', 'CAP_MISSING', 'CAP_SLANT'],
    st: 'FB_CapStation',
  },
  'cap-feed': {
    id: 'cap-feed',
    name: 'Cap sorter and chute',
    designation: '=CF1 · bowl feeder',
    description: 'A vibratory bowl orients caps into the chute. Below the minimum the line suspends rather than capping without caps.',
    tags: ['DI_CapChuteOK'],
    alarms: ['ALM-016'],
    faults: ['CAP_CHUTE_EMPTY'],
    st: 'PRG_Main (suspend)',
  },
  'tare-out': {
    id: 'tare-out',
    name: 'Tare-out check-weigher',
    designation: '=WG1..4 · 4 load cells',
    description: 'Weighs every filled, capped bottle. Net = gross − tare − nominal cap mass. Out of tolerance rejects; in tolerance feeds closed-loop weight control per nozzle.',
    tags: per('AI_Gross'),
    alarms: ['ALM-017', 'ALM-010', 'ALM-011'],
    faults: ['LOADCELL_FAULT'],
    st: 'FB_CheckWeigher (tare-out, weight control)',
  },
  vision: {
    id: 'vision',
    name: 'Cap vision',
    designation: '=CAM1 · cap presence and skew',
    description: 'Checks that each cap is present and straight.',
    tags: ['DI_VisionReady', ...per('DI_VisCapOK')],
    alarms: ['ALM-019'],
    faults: ['VISION_FAULT', 'CAP_SLANT'],
    st: 'PRG_Main (vision)',
  },
  reject: {
    id: 'reject',
    name: 'Reject station with verification',
    designation: '=RJ1 · 4 pushers + chute sensor',
    description: 'Pushes rejected bottles into the locked reject chute. Every reject must be confirmed by the chute sensor within 800 ms or the line aborts (ALM-008).',
    tags: [...per('DO_RejectPush'), 'DI_RejectPushersHome', 'DI_RejectConfirm'],
    alarms: ['ALM-008'],
    faults: ['REJECT_PUSHER_STUCK'],
    st: 'FB_RejectVerify',
  },
  outfeed: {
    id: 'outfeed',
    name: 'Outfeed and count verification',
    designation: '=OF1 · table + photoeye',
    description: 'Good bottles leave on the next index and are counted by the outfeed photoeye. Good is only counted here.',
    tags: ['DI_OutfeedCount', 'DI_OutfeedFull', 'DO_OutfeedRun'],
    alarms: ['ALM-009', 'ALM-015'],
    faults: ['OUTFEED_BLOCKED'],
    st: 'FB_RejectVerify (outfeed)',
  },
  guard: {
    id: 'guard',
    name: 'Guard doors',
    designation: '=GD1 · polycarbonate, interlocked',
    description: 'Door status is feedback from a separate safety system. Opening a door aborts the line. This simulation is not a safety function.',
    tags: ['DI_DoorsClosed', 'DI_EStopHealthy', 'DI_AirHealthy'],
    alarms: ['ALM-001', 'ALM-002', 'ALM-005'],
    faults: ['DOOR_OPEN', 'ESTOP', 'AIR_LOW'],
    st: 'PRG_Main (abort)',
  },
  beacon: {
    id: 'beacon',
    name: 'Stack light and horn',
    designation: '=H1 · green / amber / red',
    description: 'Green: producing. Amber: transitional, held or suspended. Red: aborted or a high alarm present. Horn: unacknowledged medium or higher alarm.',
    tags: ['DO_LampGreen', 'DO_LampAmber', 'DO_LampRed', 'DO_Buzzer'],
    alarms: [],
    faults: [],
    st: 'PRG_Main (stack light)',
  },
  hmi: {
    id: 'hmi',
    name: 'Operator panel',
    designation: '=HMI1 · this application',
    description: 'Start, stop and reset pushbuttons. START and RESET only act while an operator is logged in at the HMI.',
    tags: ['DI_StartPB', 'DI_StopPB', 'DI_ResetPB'],
    alarms: [],
    faults: [],
    st: 'PRG_Main (pushbuttons)',
  },
};
