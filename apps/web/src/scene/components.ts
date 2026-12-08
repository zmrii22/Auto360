/** Machine components shown in the 3D cell, with their logical I/O, alarms and fault hooks. */
import type { AlarmId, FaultKind, IoTag } from '@autoline/contracts';

export type ComponentId =
  | 'conveyor'
  | 'feeder'
  | 'pe-entry'
  | 'pe-classify'
  | 'div-a'
  | 'div-b'
  | 'pe-exit-a'
  | 'pe-exit-b'
  | 'pe-reject'
  | 'bin-a'
  | 'bin-b'
  | 'bin-reject'
  | 'vfd'
  | 'air'
  | 'guard'
  | 'beacon'
  | 'hmi';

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

export const COMPONENTS: Record<ComponentId, MachineComponent> = {
  conveyor: {
    id: 'conveyor',
    name: 'Main conveyor',
    designation: '=CV1 · 5.0 m belt',
    description: 'Flat belt, VFD-driven, encoder at 1000 pulses/m. Speed follows AO_SpeedRef with acceleration and deceleration ramps.',
    tags: ['DO_ConveyorRun', 'AO_SpeedRef', 'AI_ActualSpeed', 'AI_EncoderPulses'],
    alarms: ['ALM-005'],
    faults: ['JAM'],
    st: 'FB_ConveyorDrive',
  },
  feeder: {
    id: 'feeder',
    name: 'Product feeder',
    designation: '=FD1 · x 0.25 m',
    description: 'Releases one product per feed interval while enabled and the infeed is clear.',
    tags: ['DO_FeederEnable'],
    alarms: [],
    faults: ['AMBIGUOUS_NEXT'],
    st: 'PRG_Main (feeder enable)',
  },
  'pe-entry': {
    id: 'pe-entry',
    name: 'Entry photoeye',
    designation: '=B1 · x 0.60 m',
    description: 'Each rising edge creates one tracking slot in the controller FIFO.',
    tags: ['DI_PE_Entry'],
    alarms: ['ALM-006'],
    faults: ['STUCK_ENTRY_SENSOR'],
    st: 'FB_ProductTracker',
  },
  'pe-classify': {
    id: 'pe-classify',
    name: 'Classifier',
    designation: '=B2 · x 1.25 m',
    description: 'Photoeye plus class bits A/B, sampled on the rising edge. No bit set gives UNKNOWN; both bits set gives AMBIGUOUS. Both go to reject.',
    tags: ['DI_PE_Classify', 'DI_ClassA', 'DI_ClassB'],
    alarms: ['ALM-010'],
    faults: ['AMBIGUOUS_NEXT'],
    st: 'FB_ProductTracker',
  },
  'div-a': {
    id: 'div-a',
    name: 'Diverter A',
    designation: '=Y1 · x 2.85 m',
    description: 'Pneumatic pusher with home and extended reed switches. Fired by encoder position for class A slots.',
    tags: ['DO_DivA_Extend', 'DI_DivA_Home', 'DI_DivA_Extended'],
    alarms: ['ALM-007', 'ALM-004'],
    faults: ['DIVERTER_A_TIMEOUT'],
    st: 'FB_Diverter (fbDivA)',
  },
  'div-b': {
    id: 'div-b',
    name: 'Diverter B',
    designation: '=Y2 · x 3.65 m',
    description: 'Pneumatic pusher with home and extended reed switches. Fired by encoder position for class B slots.',
    tags: ['DO_DivB_Extend', 'DI_DivB_Home', 'DI_DivB_Extended'],
    alarms: ['ALM-007', 'ALM-004'],
    faults: ['DIVERTER_B_TIMEOUT'],
    st: 'FB_Diverter (fbDivB)',
  },
  'pe-exit-a': {
    id: 'pe-exit-a',
    name: 'Lane A exit',
    designation: '=B3 · lane A 0.60 m',
    description: 'Confirms delivery into lane A. Only a confirmed exit increments the A count.',
    tags: ['DI_PE_ExitA'],
    alarms: ['ALM-011', 'ALM-014'],
    faults: ['EXIT_A_CHATTER'],
    st: 'FB_Counter (fbCountA)',
  },
  'pe-exit-b': {
    id: 'pe-exit-b',
    name: 'Lane B exit',
    designation: '=B4 · lane B 0.60 m',
    description: 'Confirms delivery into lane B.',
    tags: ['DI_PE_ExitB'],
    alarms: ['ALM-011', 'ALM-014'],
    faults: [],
    st: 'FB_Counter (fbCountB)',
  },
  'pe-reject': {
    id: 'pe-reject',
    name: 'Reject exit',
    designation: '=B5 · x 4.80 m',
    description: 'Confirms products routed to reject before they drop into the reject chute.',
    tags: ['DI_PE_Reject'],
    alarms: ['ALM-011', 'ALM-014'],
    faults: [],
    st: 'FB_Counter (fbCountRej)',
  },
  'bin-a': {
    id: 'bin-a',
    name: 'Bin A',
    designation: '=BN1',
    description: 'Collection bin with level switch at the configured capacity.',
    tags: ['DI_LaneA_Full'],
    alarms: ['ALM-008'],
    faults: ['LANE_A_FULL'],
    st: 'PRG_Main (lane-full rule)',
  },
  'bin-b': {
    id: 'bin-b',
    name: 'Bin B',
    designation: '=BN2',
    description: 'Collection bin with level switch at the configured capacity.',
    tags: ['DI_LaneB_Full'],
    alarms: ['ALM-008'],
    faults: ['LANE_B_FULL'],
    st: 'PRG_Main (lane-full rule)',
  },
  'bin-reject': {
    id: 'bin-reject',
    name: 'Reject bin',
    designation: '=BN3',
    description: 'Receives unknown, ambiguous and rerouted products.',
    tags: ['DI_PE_Reject'],
    alarms: [],
    faults: [],
    st: '—',
  },
  vfd: {
    id: 'vfd',
    name: 'Drive cabinet (VFD)',
    designation: '=U1',
    description: 'Variable-frequency drive. Ready drops on drive fault and on E-stop or guard loss (modelled safe torque off).',
    tags: ['DI_DriveReady', 'DI_DriveFault', 'DO_ConveyorRun', 'AO_SpeedRef'],
    alarms: ['ALM-003'],
    faults: ['DRIVE_FAULT'],
    st: 'FB_ConveyorDrive',
  },
  air: {
    id: 'air',
    name: 'Pneumatic unit',
    designation: '=PN1',
    description: 'Regulator and valve island feeding the diverter cylinders.',
    tags: ['DI_AirHealthy'],
    alarms: ['ALM-004'],
    faults: ['LOW_AIR'],
    st: 'FB_Diverter permissive',
  },
  guard: {
    id: 'guard',
    name: 'Guard door',
    designation: '=S1',
    description: 'Simulated guard monitoring feedback. Illustrative only. Not a safety function.',
    tags: ['DI_GuardHealthy'],
    alarms: ['ALM-002'],
    faults: ['GUARD_OPEN'],
    st: 'FB_MachineSequence permissive',
  },
  beacon: {
    id: 'beacon',
    name: 'Beacon tower',
    designation: '=H1',
    description: 'Green running, amber ready or transitional, red fault. A buzzer sounds while any alarm is unacknowledged.',
    tags: ['DO_LampGreen', 'DO_LampAmber', 'DO_LampRed', 'DO_Buzzer'],
    alarms: [],
    faults: [],
    st: 'PRG_Main (lamps)',
  },
  hmi: {
    id: 'hmi',
    name: 'Operator station',
    designation: '=A1',
    description: 'Pushbuttons and simulated E-stop feedback. The E-stop is not safety-rated; a real machine needs hardware E-stop circuits.',
    tags: ['DI_StartPB', 'DI_StopPB', 'DI_ResetPB', 'DI_EStopHealthy'],
    alarms: ['ALM-001', 'ALM-009'],
    faults: ['ESTOP', 'BRIDGE_TIMEOUT'],
    st: 'FB_MachineSequence',
  },
};
