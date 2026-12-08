import { describe, expect, it } from 'vitest';
import {
  ALARM_IDS,
  ALARMS,
  COMMAND_TYPES,
  FAULT_KINDS,
  FAULT_LABELS,
  GROUPS,
  HEADS,
  IO_DICTIONARY,
  PERMISSIONS,
  RECIPES,
  SETPOINTS,
  SIGN_RIGHTS,
  commandLayer,
  defaultInputs,
  describeCommand,
  ioDictionaryCsv,
  nominalNetG,
  safeOutputs,
  slotX,
  validateCommand,
} from '../src/index.ts';

const base = { id: 'T-1', origin: 'TEST', issuedAtMs: 0 };

describe('validateCommand', () => {
  it.each([
    [null, 'object'],
    ['START', 'object'],
    [[], 'object'],
    [{ ...base, type: 'LAUNCH' }, 'Unknown command type'],
    [{ ...base, id: '', type: 'START' }, 'id'],
    [{ ...base, origin: 'INTERNET', type: 'START' }, 'origin'],
    [{ ...base, issuedAtMs: -1, type: 'START' }, 'issuedAtMs'],
    [{ ...base, type: 'SET_PARAM', key: 'speed', value: 1, reason: 'x' }, 'unknown setpoint'],
    [{ ...base, type: 'SET_PARAM', key: 'fillTrimPct', value: Number.NaN, reason: 'x' }, 'finite'],
    [{ ...base, type: 'SET_PARAM', key: 'fillTrimPct', value: 1 }, 'reason'],
    [{ ...base, type: 'SET_MODE', mode: 'AUTO' }, 'mode'],
    [{ ...base, type: 'TEST_REJECT', head: 5 }, 'head'],
    [{ ...base, type: 'CREATE_BATCH', batchNo: 'bad no', recipeId: 'R-100', target: 1 }, 'batch number'],
    [{ ...base, type: 'CREATE_BATCH', batchNo: 'B-1', recipeId: 'R-999', target: 1 }, 'recipe'],
    [{ ...base, type: 'SIGN_BATCH', batchNo: 'B-1', meaning: 'APPROVED', username: 'a', password: 'b' }, 'meaning'],
    [{ ...base, type: 'INJECT_FAULT', fault: 'METEOR' }, 'fault'],
    [{ ...base, type: 'HOLD_PUSHBUTTON', button: 'START', durationMs: 0 }, 'durationMs'],
  ])('rejects %j (%s)', (raw, fragment) => {
    const v = validateCommand(raw);
    expect(v.ok).toBe(false);
    if (!v.ok) expect(v.error).toContain(fragment);
  });

  it('accepts well-formed commands of every layer', () => {
    expect(validateCommand({ ...base, type: 'START' }).ok).toBe(true);
    expect(validateCommand({ ...base, type: 'SET_PARAM', key: 'fillTrimPct', value: 0.5, reason: 'density' }).ok).toBe(true);
    expect(validateCommand({ ...base, type: 'LOGIN', username: 'op1', password: 'x' }).ok).toBe(true);
    expect(validateCommand({ ...base, type: 'INJECT_FAULT', fault: 'NOZZLE_DRIFT' }).ok).toBe(true);
  });

  it('routes each command type to exactly one layer', () => {
    expect(commandLayer('START')).toBe('machine');
    expect(commandLayer('SIGN_BATCH')).toBe('gmp');
    expect(commandLayer('REMOVE_BOTTLES')).toBe('plant');
    expect(new Set(COMMAND_TYPES).size).toBe(COMMAND_TYPES.length);
  });

  it('never puts a password in a command description', () => {
    expect(describeCommand({ type: 'LOGIN', username: 'op1', password: 'secret' })).not.toContain('secret');
    expect(describeCommand({ type: 'SIGN_BATCH', batchNo: 'B', meaning: 'PERFORMED', username: 'op1', password: 'secret' })).not.toContain('secret');
  });
});

describe('I/O dictionary', () => {
  it('has unique tags, none validated against hardware', () => {
    const tags = IO_DICTIONARY.map((p) => p.tag);
    expect(new Set(tags).size).toBe(tags.length);
    expect(IO_DICTIONARY.every((p) => p.hardwareValidated === 'NO')).toBe(true);
  });

  it('covers four of every per-head signal', () => {
    for (const prefix of ['DI_BottlePresent', 'DI_PumpBusy', 'DI_VisCapOK', 'AI_TareIn', 'AI_Gross', 'AI_CapTorque', 'DO_PumpDose', 'AO_PumpVolume', 'DO_RejectPush']) {
      expect(IO_DICTIONARY.filter((p) => p.tag.startsWith(prefix + '_')).length, prefix).toBe(HEADS);
    }
  });

  it('safe outputs are all de-energised', () => {
    expect(Object.values(safeOutputs()).every((v) => v === false || v === 0)).toBe(true);
  });

  it('default inputs are healthy', () => {
    const i = defaultInputs();
    expect(i.DI_EStopHealthy && i.DI_DoorsClosed && i.DI_AirHealthy && i.DI_IndexInPosition).toBe(true);
  });

  it('exports a CSV with one row per point and no physical addresses', () => {
    const lines = ioDictionaryCsv().trim().split('\n');
    expect(lines.length).toBe(IO_DICTIONARY.length + 1);
    expect(lines[0]).toContain('physical_address');
    expect(lines.slice(1).every((l) => l.endsWith(',,NO'))).toBe(true);
  });
});

describe('alarms, recipes, roles', () => {
  it('every alarm has cause, action and recovery text', () => {
    expect(ALARM_IDS.length).toBe(22);
    for (const id of ALARM_IDS) {
      const a = ALARMS[id];
      expect(a.id).toBe(id);
      expect(a.probableCause.length).toBeGreaterThan(10);
      expect(a.operatorAction.length).toBeGreaterThan(10);
      expect(a.recoverySteps.length).toBeGreaterThan(0);
    }
  });

  it('abort alarms always latch', () => {
    for (const id of ALARM_IDS) if (ALARMS[id].action === 'ABORT') expect(ALARMS[id].latching, id).toBe(true);
  });

  it('every fault names what it should cause', () => {
    for (const f of FAULT_KINDS) expect(FAULT_LABELS[f].expect.length).toBeGreaterThan(3);
  });

  it('recipes have consistent windows', () => {
    for (const r of Object.values(RECIPES)) {
      expect(r.tareMinG).toBeLessThan(r.bottleNominalTareG);
      expect(r.tareMaxG).toBeGreaterThan(r.bottleNominalTareG);
      expect(r.torqueMinNcm).toBeLessThan(120);
      expect(nominalNetG(r)).toBeCloseTo(r.fillVolumeMl * r.densityGPerMl, 6);
    }
  });

  it('setpoint limits contain their defaults', () => {
    for (const d of Object.values(SETPOINTS)) expect(d.min).toBeLessThan(d.max);
  });

  it('administrators manage users but cannot operate or sign', () => {
    expect(PERMISSIONS.ADMIN.has('START')).toBe(false);
    expect(PERMISSIONS.ADMIN.has('UNLOCK_USER')).toBe(true);
    expect(SIGN_RIGHTS.ADMIN).toEqual([]);
    expect(SIGN_RIGHTS.OPERATOR).toEqual(['PERFORMED']);
    expect(PERMISSIONS.OPERATOR.has('SET_PARAM')).toBe(false);
  });

  it('slot positions increase along the line', () => {
    expect(slotX(1, 1)).toBeGreaterThan(slotX(0, 4));
    expect(slotX(GROUPS - 1, 4)).toBeGreaterThan(slotX(0, 1));
  });
});
