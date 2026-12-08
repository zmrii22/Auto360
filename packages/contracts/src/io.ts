/**
 * Logical I/O image of the simulated OLF-4 filling line (FR-011).
 * Tag names are mirrored in plc/codesys/GVL_IO.st and the generated
 * plc/io_dictionary.csv. No physical addresses or wiring are implied.
 */

export interface InputImage {
  // Operator panel and machine health
  DI_StartPB: boolean;
  DI_StopPB: boolean;
  DI_ResetPB: boolean;
  DI_EStopHealthy: boolean;
  DI_DoorsClosed: boolean;
  DI_AirHealthy: boolean;
  // Index servo (walking conveyor)
  DI_IndexServoReady: boolean;
  DI_IndexServoFault: boolean;
  DI_IndexInPosition: boolean;
  // Fill station
  DI_NozzleBeamUp: boolean;
  DI_NozzleBeamDown: boolean;
  DI_PumpReady: boolean;
  DI_PumpBusy_1: boolean;
  DI_PumpBusy_2: boolean;
  DI_PumpBusy_3: boolean;
  DI_PumpBusy_4: boolean;
  // Cap station
  DI_CapperUp: boolean;
  DI_CapperDown: boolean;
  DI_CapChuteOK: boolean;
  // Infeed
  DI_InfeedBottlesOK: boolean;
  DI_BottlePresent_1: boolean;
  DI_BottlePresent_2: boolean;
  DI_BottlePresent_3: boolean;
  DI_BottlePresent_4: boolean;
  DI_BottleDown: boolean;
  // Product tank
  DI_TankLow: boolean;
  DI_TankLowLow: boolean;
  // Vision
  DI_VisionReady: boolean;
  DI_VisCapOK_1: boolean;
  DI_VisCapOK_2: boolean;
  DI_VisCapOK_3: boolean;
  DI_VisCapOK_4: boolean;
  // Reject and outfeed verification
  DI_RejectPushersHome: boolean;
  DI_RejectConfirm: boolean;
  DI_OutfeedCount: boolean;
  DI_OutfeedFull: boolean;
  // Analog
  AI_TareIn_1: number;
  AI_TareIn_2: number;
  AI_TareIn_3: number;
  AI_TareIn_4: number;
  AI_Gross_1: number;
  AI_Gross_2: number;
  AI_Gross_3: number;
  AI_Gross_4: number;
  AI_CapTorque_1: number;
  AI_CapTorque_2: number;
  AI_CapTorque_3: number;
  AI_CapTorque_4: number;
  AI_TankLevel: number;
}

export interface OutputImage {
  DO_IndexStart: boolean;
  DO_NozzleDive: boolean;
  DO_PumpDose_1: boolean;
  DO_PumpDose_2: boolean;
  DO_PumpDose_3: boolean;
  DO_PumpDose_4: boolean;
  AO_PumpVolume_1: number;
  AO_PumpVolume_2: number;
  AO_PumpVolume_3: number;
  AO_PumpVolume_4: number;
  DO_CapperDown: boolean;
  DO_CapperSpin: boolean;
  DO_RejectPush_1: boolean;
  DO_RejectPush_2: boolean;
  DO_RejectPush_3: boolean;
  DO_RejectPush_4: boolean;
  DO_InfeedEnable: boolean;
  DO_OutfeedRun: boolean;
  DO_TankInletValve: boolean;
  DO_LampGreen: boolean;
  DO_LampAmber: boolean;
  DO_LampRed: boolean;
  DO_Buzzer: boolean;
}

export type InputTag = keyof InputImage;
export type OutputTag = keyof OutputImage;
export type IoTag = InputTag | OutputTag;
export type SignalClass = 'DI' | 'DO' | 'AI' | 'AO';
export type IecType = 'BOOL' | 'REAL';

/** Per-head tag helper: tagN('DI_PumpBusy', 3) → 'DI_PumpBusy_3'. */
export function tagN<P extends string, N extends 1 | 2 | 3 | 4>(prefix: P, n: N): `${P}_${N}` {
  return `${prefix}_${n}`;
}

export interface IoPointDef {
  tag: IoTag;
  signalClass: SignalClass;
  iecType: IecType;
  meaning: string;
  default: boolean | number;
  unit?: string;
  /** Where the value comes from in the simulation. */
  simulatedSource: string;
  /** Always NO: nothing here has been validated against hardware. */
  hardwareValidated: 'NO';
}

const di = (tag: InputTag, meaning: string, def: boolean, src: string): IoPointDef => ({ tag, signalClass: 'DI', iecType: 'BOOL', meaning, default: def, simulatedSource: src, hardwareValidated: 'NO' });
const ai = (tag: InputTag, meaning: string, def: number, unit: string, src: string): IoPointDef => ({
  tag,
  signalClass: 'AI',
  iecType: 'REAL',
  meaning,
  default: def,
  unit,
  simulatedSource: src,
  hardwareValidated: 'NO',
});
const dout = (tag: OutputTag, meaning: string): IoPointDef => ({ tag, signalClass: 'DO', iecType: 'BOOL', meaning, default: false, simulatedSource: 'Virtual controller', hardwareValidated: 'NO' });
const ao = (tag: OutputTag, meaning: string, unit: string): IoPointDef => ({ tag, signalClass: 'AO', iecType: 'REAL', meaning, default: 0, unit, simulatedSource: 'Virtual controller', hardwareValidated: 'NO' });

const per = <T>(fn: (n: 1 | 2 | 3 | 4) => T): T[] => ([1, 2, 3, 4] as const).map(fn);

export const IO_DICTIONARY: readonly IoPointDef[] = [
  di('DI_StartPB', 'Start pushbutton', false, 'Operator panel (simulated)'),
  di('DI_StopPB', 'Stop pushbutton', false, 'Operator panel (simulated)'),
  di('DI_ResetPB', 'Reset pushbutton', false, 'Operator panel (simulated)'),
  di('DI_EStopHealthy', 'E-stop status feedback from separate safety system (not safety-rated here)', true, 'E-stop model'),
  di('DI_DoorsClosed', 'All guard doors closed (status feedback from safety system)', true, 'Guard door model'),
  di('DI_AirHealthy', 'Compressed air above threshold', true, 'Pneumatic supply model'),
  di('DI_IndexServoReady', 'Index servo drive ready', true, 'Index servo model'),
  di('DI_IndexServoFault', 'Index servo drive fault', false, 'Index servo model'),
  di('DI_IndexInPosition', 'Index axis in position (move complete)', true, 'Index servo model'),
  di('DI_NozzleBeamUp', 'Filling nozzle beam at top', true, 'Nozzle beam model'),
  di('DI_NozzleBeamDown', 'Filling nozzle beam at dive depth', false, 'Nozzle beam model'),
  di('DI_PumpReady', 'All servo piston pumps ready', true, 'Pump drive model'),
  ...per((n) => di(tagN('DI_PumpBusy', n), `Pump ${n} dosing in progress`, false, `Pump ${n} model`)),
  di('DI_CapperUp', 'Capping head at top', true, 'Capper model'),
  di('DI_CapperDown', 'Capping head down on bottles', false, 'Capper model'),
  di('DI_CapChuteOK', 'Cap chute above minimum level', true, 'Cap feeder model'),
  di('DI_InfeedBottlesOK', 'Infeed accumulation has enough bottles for an index', true, 'Infeed model'),
  ...per((n) => di(tagN('DI_BottlePresent', n), `Bottle present at infeed slot ${n}`, false, 'Infeed sensors')),
  di('DI_BottleDown', 'Toppled bottle detected at infeed', false, 'Infeed topple sensor'),
  di('DI_TankLow', 'Product buffer tank below low level (20 %)', false, 'Tank level switch'),
  di('DI_TankLowLow', 'Product buffer tank below low-low level (5 %)', false, 'Tank level switch'),
  di('DI_VisionReady', 'Vision system ready', true, 'Vision model'),
  ...per((n) => di(tagN('DI_VisCapOK', n), `Vision: cap present and straight on slot ${n}`, false, 'Vision model')),
  di('DI_RejectPushersHome', 'All reject pushers retracted', true, 'Reject pusher model'),
  di('DI_RejectConfirm', 'Reject chute photoeye (one pulse per rejected bottle)', false, 'Reject chute model'),
  di('DI_OutfeedCount', 'Outfeed photoeye (one pulse per good bottle)', false, 'Outfeed model'),
  di('DI_OutfeedFull', 'Outfeed table full / blocked', false, 'Outfeed model'),
  ...per((n) => ai(tagN('AI_TareIn', n), `Tare-in load cell ${n} (empty bottle)`, 0, 'g', `Load cell TI${n} model`)),
  ...per((n) => ai(tagN('AI_Gross', n), `Tare-out load cell ${n} (filled, capped bottle)`, 0, 'g', `Load cell TO${n} model`)),
  ...per((n) => ai(tagN('AI_CapTorque', n), `Capping spindle ${n} final torque`, 0, 'N·cm', `Spindle ${n} model`)),
  ai('AI_TankLevel', 'Product buffer tank level', 75, '%', 'Tank model'),
  dout('DO_IndexStart', 'Index servo: start one index move'),
  dout('DO_NozzleDive', 'Nozzle beam: dive into bottles'),
  ...per((n) => dout(tagN('DO_PumpDose', n), `Pump ${n}: start dose`)),
  ...per((n) => ao(tagN('AO_PumpVolume', n), `Pump ${n}: dose volume setpoint (incl. weight correction)`, 'mL')),
  dout('DO_CapperDown', 'Capping head: lower onto bottles'),
  dout('DO_CapperSpin', 'Capping spindles: tighten'),
  ...per((n) => dout(tagN('DO_RejectPush', n), `Reject pusher ${n}: extend`)),
  dout('DO_InfeedEnable', 'Infeed: release bottles into the machine'),
  dout('DO_OutfeedRun', 'Outfeed table conveyor run'),
  dout('DO_TankInletValve', 'Product tank inlet valve open'),
  dout('DO_LampGreen', 'Stack light green'),
  dout('DO_LampAmber', 'Stack light amber'),
  dout('DO_LampRed', 'Stack light red'),
  dout('DO_Buzzer', 'Alarm horn'),
];

export function defaultInputs(): InputImage {
  const o: Record<string, boolean | number> = {};
  for (const p of IO_DICTIONARY) if (p.signalClass === 'DI' || p.signalClass === 'AI') o[p.tag] = p.default;
  return o as unknown as InputImage;
}

/** All outputs de-energised: the simulated safe state. */
export function safeOutputs(): OutputImage {
  const o: Record<string, boolean | number> = {};
  for (const p of IO_DICTIONARY) if (p.signalClass === 'DO' || p.signalClass === 'AO') o[p.tag] = p.default;
  return o as unknown as OutputImage;
}

export function csvEscape(v: string): string {
  return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

export function ioDictionaryCsv(): string {
  const head = 'tag,signal_class,iec_type,meaning,default,unit,simulated_source,physical_address,hardware_validated';
  const rows = IO_DICTIONARY.map((p) =>
    [p.tag, p.signalClass, p.iecType, csvEscape(p.meaning), typeof p.default === 'boolean' ? (p.default ? 'TRUE' : 'FALSE') : String(p.default), p.unit ?? '', csvEscape(p.simulatedSource), '', p.hardwareValidated].join(','),
  );
  return [head, ...rows].join('\n') + '\n';
}
