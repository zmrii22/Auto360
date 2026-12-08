import { describe, expect, it } from 'vitest';
import { ALARM_IDS, ALARMS, IO_DICTIONARY, defaultInputs, ioDictionaryCsv, safeOutputs, validateCommand } from '../src/index.ts';

const base = { id: 'T-1', origin: 'TEST', issuedAtMs: 0 };

describe('validateCommand (tests first for invalid command handling)', () => {
  it.each([
    [null, 'object'],
    ['START', 'object'],
    [[], 'object'],
    [{ ...base, type: 'LAUNCH' }, 'Unknown command type'],
    [{ ...base, id: '', type: 'START' }, 'id'],
    [{ ...base, id: 'x'.repeat(65), type: 'START' }, 'id'],
    [{ ...base, origin: 'INTERNET', type: 'START' }, 'origin'],
    [{ ...base, issuedAtMs: -5, type: 'START' }, 'issuedAtMs'],
    [{ ...base, issuedAtMs: Number.NaN, type: 'START' }, 'issuedAtMs'],
    [{ ...base, type: 'SET_SPEED' }, 'finite'],
    [{ ...base, type: 'SET_SPEED', value: 'fast' }, 'finite'],
    [{ ...base, type: 'SET_SPEED', value: Number.POSITIVE_INFINITY }, 'finite'],
    [{ ...base, type: 'SET_LANE_CAPACITY', lane: 'C', value: 3 }, 'lane'],
    [{ ...base, type: 'SET_LANE_FULL_RULE', rule: 'IGNORE' }, 'rule'],
    [{ ...base, type: 'INJECT_FAULT', fault: 'METEOR' }, 'fault'],
    [{ ...base, type: 'FEED_ONE_PRODUCT', productClass: 'Z' }, 'productClass'],
    [{ ...base, type: 'JOG_CONVEYOR', durationMs: 0 }, 'durationMs'],
    [{ ...base, type: 'HOLD_PUSHBUTTON', button: 'ESTOP', durationMs: 10 }, 'button'],
    [{ ...base, type: 'HOLD_PUSHBUTTON', button: 'START', durationMs: 999_999 }, 'durationMs'],
    [{ ...base, type: 'EMPTY_BIN', lane: 'X' }, 'lane'],
    [{ ...base, type: 'ACKNOWLEDGE_ALARM', alarmId: 7 }, 'alarmId'],
  ])('rejects %j', (raw, fragment) => {
    const r = validateCommand(raw);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain(fragment);
  });

  it('accepts well-formed commands', () => {
    expect(validateCommand({ ...base, type: 'START' }).ok).toBe(true);
    expect(validateCommand({ ...base, type: 'SET_SPEED', value: 0.5 }).ok).toBe(true);
    expect(validateCommand({ ...base, type: 'INJECT_FAULT', fault: 'JAM' }).ok).toBe(true);
    expect(validateCommand({ ...base, type: 'FEED_ONE_PRODUCT' }).ok).toBe(true);
  });

  it('leaves range checks to the controller so they raise ALM-012', () => {
    expect(validateCommand({ ...base, type: 'SET_SPEED', value: 99 }).ok).toBe(true);
  });
});

describe('I/O dictionary', () => {
  it('covers every input and output tag exactly once', () => {
    const tags = IO_DICTIONARY.map((p) => p.tag);
    expect(new Set(tags).size).toBe(tags.length);
    expect(tags.sort()).toEqual([...Object.keys(defaultInputs()), ...Object.keys(safeOutputs())].sort());
  });
  it('never claims hardware validation', () => {
    expect(IO_DICTIONARY.every((p) => p.hardwareValidated === 'NO')).toBe(true);
    expect(ioDictionaryCsv()).toContain(',NO');
  });
  it('safe outputs are all de-energised', () => {
    const o = safeOutputs();
    expect(Object.values(o).every((v) => v === false || v === 0)).toBe(true);
  });
});

describe('alarm catalogue', () => {
  it('has at least 12 alarms, each with cause, action, reset condition and recovery steps', () => {
    expect(ALARM_IDS.length).toBeGreaterThanOrEqual(12);
    for (const id of ALARM_IDS) {
      const a = ALARMS[id];
      expect(a.probableCause.length).toBeGreaterThan(10);
      expect(a.operatorAction.length).toBeGreaterThan(10);
      expect(a.resetCondition.length).toBeGreaterThan(5);
      expect(a.recoverySteps.length).toBeGreaterThan(0);
    }
  });
});
