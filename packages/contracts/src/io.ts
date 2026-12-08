/**
 * Logical I/O dictionary (spec §8). These are LOGICAL tag names only.
 * They do not represent PLC rack addresses or validated electrical wiring.
 */

export interface InputImage {
  DI_StartPB: boolean;
  DI_StopPB: boolean;
  DI_ResetPB: boolean;
  DI_GuardHealthy: boolean;
  DI_EStopHealthy: boolean;
  DI_AirHealthy: boolean;
  DI_DriveReady: boolean;
  DI_DriveFault: boolean;
  DI_PE_Entry: boolean;
  DI_PE_Classify: boolean;
  DI_ClassA: boolean;
  DI_ClassB: boolean;
  DI_PE_ExitA: boolean;
  DI_PE_ExitB: boolean;
  DI_PE_Reject: boolean;
  DI_DivA_Home: boolean;
  DI_DivA_Extended: boolean;
  DI_DivB_Home: boolean;
  DI_DivB_Extended: boolean;
  DI_LaneA_Full: boolean;
  DI_LaneB_Full: boolean;
  AI_ActualSpeed: number;
  AI_EncoderPulses: number;
}

export interface OutputImage {
  DO_ConveyorRun: boolean;
  DO_FeederEnable: boolean;
  DO_DivA_Extend: boolean;
  DO_DivB_Extend: boolean;
  DO_LampGreen: boolean;
  DO_LampAmber: boolean;
  DO_LampRed: boolean;
  DO_Buzzer: boolean;
  AO_SpeedRef: number;
}

export type InputTag = keyof InputImage;
export type OutputTag = keyof OutputImage;
export type IoTag = InputTag | OutputTag;

export type SignalClass = 'DI' | 'DO' | 'AI' | 'AO';
export type IecType = 'BOOL' | 'REAL' | 'DINT';

export interface IoPointDef {
  tag: IoTag;
  signalClass: SignalClass;
  iecType: IecType;
  meaning: string;
  default: boolean | number;
  /** Where the value comes from in Mode A. */
  simulatedSource: string;
  unit?: string;
  /** Always NO in this project: nothing here has been validated against hardware. */
  hardwareValidated: 'NO';
}

const di = (tag: InputTag, meaning: string, def: boolean, src: string): IoPointDef => ({
  tag,
  signalClass: 'DI',
  iecType: 'BOOL',
  meaning,
  default: def,
  simulatedSource: src,
  hardwareValidated: 'NO',
});
const dout = (tag: OutputTag, meaning: string, src = 'Virtual controller'): IoPointDef => ({
  tag,
  signalClass: 'DO',
  iecType: 'BOOL',
  meaning,
  default: false,
  simulatedSource: src,
  hardwareValidated: 'NO',
});

export const IO_DICTIONARY: readonly IoPointDef[] = [
  di('DI_StartPB', 'Start pushbutton', false, 'Operator panel (simulated)'),
  di('DI_StopPB', 'Normal stop pushbutton', false, 'Operator panel (simulated)'),
  di('DI_ResetPB', 'Reset pushbutton', false, 'Operator panel (simulated)'),
  di('DI_GuardHealthy', 'Simulated guard/safety system status', true, 'Guard door model'),
  di('DI_EStopHealthy', 'Simulated E-stop status feedback (not safety-rated)', true, 'E-stop model'),
  di('DI_AirHealthy', 'Air pressure above threshold', true, 'Pneumatic unit model'),
  di('DI_DriveReady', 'VFD ready', true, 'Drive model'),
  di('DI_DriveFault', 'VFD fault', false, 'Drive model'),
  di('DI_PE_Entry', 'Entry photoeye (x=0.60 m)', false, 'Beam vs product geometry'),
  di('DI_PE_Classify', 'Classifier photoeye (x=1.25 m)', false, 'Beam vs product geometry'),
  di('DI_ClassA', 'Classifier: type A bit', false, 'Vision classifier model'),
  di('DI_ClassB', 'Classifier: type B bit', false, 'Vision classifier model'),
  di('DI_PE_ExitA', 'Lane A exit confirmation', false, 'Lane A beam'),
  di('DI_PE_ExitB', 'Lane B exit confirmation', false, 'Lane B beam'),
  di('DI_PE_Reject', 'Reject exit confirmation (x=4.80 m)', false, 'Reject beam'),
  di('DI_DivA_Home', 'Diverter A cylinder home', true, 'Cylinder A reed switch model'),
  di('DI_DivA_Extended', 'Diverter A cylinder extended', false, 'Cylinder A reed switch model'),
  di('DI_DivB_Home', 'Diverter B cylinder home', true, 'Cylinder B reed switch model'),
  di('DI_DivB_Extended', 'Diverter B cylinder extended', false, 'Cylinder B reed switch model'),
  di('DI_LaneA_Full', 'Lane A bin full', false, 'Bin A level model'),
  di('DI_LaneB_Full', 'Lane B bin full', false, 'Bin B level model'),
  {
    tag: 'AI_ActualSpeed',
    signalClass: 'AI',
    iecType: 'REAL',
    meaning: 'Measured belt speed',
    default: 0,
    unit: 'm/s',
    simulatedSource: 'Drive model ramp',
    hardwareValidated: 'NO',
  },
  {
    tag: 'AI_EncoderPulses',
    signalClass: 'AI',
    iecType: 'DINT',
    meaning: 'Accumulated belt encoder pulses (1000 / m)',
    default: 0,
    unit: 'pulses',
    simulatedSource: 'Belt encoder model',
    hardwareValidated: 'NO',
  },
  dout('DO_ConveyorRun', 'Drive run command'),
  dout('DO_FeederEnable', 'Feeder enable'),
  dout('DO_DivA_Extend', 'Diverter A extend solenoid'),
  dout('DO_DivB_Extend', 'Diverter B extend solenoid'),
  dout('DO_LampGreen', 'Beacon green — running'),
  dout('DO_LampAmber', 'Beacon amber — ready / transitional'),
  dout('DO_LampRed', 'Beacon red — fault'),
  dout('DO_Buzzer', 'Audible alert (unacknowledged alarm)'),
  {
    tag: 'AO_SpeedRef',
    signalClass: 'AO',
    iecType: 'REAL',
    meaning: 'Drive speed reference',
    default: 0,
    unit: 'm/s',
    simulatedSource: 'Virtual controller',
    hardwareValidated: 'NO',
  },
];

export function defaultInputs(): InputImage {
  return {
    DI_StartPB: false,
    DI_StopPB: false,
    DI_ResetPB: false,
    DI_GuardHealthy: true,
    DI_EStopHealthy: true,
    DI_AirHealthy: true,
    DI_DriveReady: true,
    DI_DriveFault: false,
    DI_PE_Entry: false,
    DI_PE_Classify: false,
    DI_ClassA: false,
    DI_ClassB: false,
    DI_PE_ExitA: false,
    DI_PE_ExitB: false,
    DI_PE_Reject: false,
    DI_DivA_Home: true,
    DI_DivA_Extended: false,
    DI_DivB_Home: true,
    DI_DivB_Extended: false,
    DI_LaneA_Full: false,
    DI_LaneB_Full: false,
    AI_ActualSpeed: 0,
    AI_EncoderPulses: 0,
  };
}

/** Spec §7.4 safe-simulation output defaults (functional intent only). */
export function safeOutputs(): OutputImage {
  return {
    DO_ConveyorRun: false,
    DO_FeederEnable: false,
    DO_DivA_Extend: false,
    DO_DivB_Extend: false,
    DO_LampGreen: false,
    DO_LampAmber: false,
    DO_LampRed: false,
    DO_Buzzer: false,
    AO_SpeedRef: 0,
  };
}

export function ioDictionaryCsv(): string {
  const header = 'tag,signal_class,iec_type,meaning,default,unit,simulated_source,physical_address,hardware_validated';
  const rows = IO_DICTIONARY.map((p) =>
    [
      p.tag,
      p.signalClass,
      p.iecType,
      csvEscape(p.meaning),
      typeof p.default === 'boolean' ? (p.default ? 'TRUE' : 'FALSE') : String(p.default),
      p.unit ?? '',
      csvEscape(p.simulatedSource),
      '',
      p.hardwareValidated,
    ].join(','),
  );
  return [header, ...rows].join('\n') + '\n';
}

export function csvEscape(value: string): string {
  return /[",\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}
