import { describe, expect, it } from 'vitest';
import { CONTROL_PARAMS } from '@autoline/contracts';
import { AlarmManager, Ctu, Diverter, ExitDebounce, RTrig, Ton } from '../src/index.ts';

describe('IEC primitives', () => {
  it('R_TRIG fires once per rising edge', () => {
    const r = new RTrig();
    expect([false, true, true, false, true].map((v) => r.update(v))).toEqual([false, true, false, false, true]);
  });
  it('TON accumulates only while input is TRUE', () => {
    const t = new Ton(100);
    t.update(true, 60);
    expect(t.Q).toBe(false);
    t.update(true, 60);
    expect(t.Q).toBe(true);
    t.update(false, 20);
    expect(t.ET).toBe(0);
  });
  it('CTU counts edges, not levels', () => {
    const c = new Ctu(2);
    c.update(true);
    c.update(true);
    expect(c.CV).toBe(1);
    c.update(false);
    expect(c.update(true)).toBe(true);
  });
});

describe('AlarmManager', () => {
  it('latching alarm requires clear + ack before reset removes it', () => {
    const m = new AlarmManager();
    m.evaluate({ 'ALM-003': { active: true, detail: 'x' } }, 0);
    expect(m.resetBlockers()).toHaveLength(1);
    m.acknowledge();
    expect(m.resetBlockers()).toHaveLength(1); // still active
    m.evaluate({ 'ALM-003': { active: false, detail: 'x' } }, 10);
    expect(m.resetBlockers()).toHaveLength(0);
    expect(m.has('ALM-003')).toBe(true); // stays listed until reset
    expect(m.reset()).toEqual(['ALM-003']);
    expect(m.has('ALM-003')).toBe(false);
  });
  it('non-latching alarm disappears after RTN + ack', () => {
    const m = new AlarmManager();
    m.evaluate({ 'ALM-008': { active: true, detail: 'A full' } }, 0);
    m.acknowledge();
    expect(m.has('ALM-008')).toBe(true);
    m.evaluate({ 'ALM-008': { active: false, detail: '' } }, 5);
    expect(m.has('ALM-008')).toBe(false);
  });
  it('re-activation re-arms acknowledgement and counts occurrences', () => {
    const m = new AlarmManager();
    m.evaluate({ 'ALM-004': { active: true, detail: '' } }, 0);
    m.acknowledge();
    m.evaluate({ 'ALM-004': { active: false, detail: '' } }, 1);
    m.evaluate({ 'ALM-004': { active: true, detail: '' } }, 2);
    expect(m.get('ALM-004')?.acknowledged).toBe(false);
    expect(m.get('ALM-004')?.occurrences).toBe(2);
  });
});

describe('Diverter FB', () => {
  const step = (d: Diverter, fire: boolean, home: boolean, ext: boolean, n = 1) => {
    for (let i = 0; i < n; i++) d.update({ fire, enable: true, homeFb: home, extendedFb: ext, airOk: true, dtMs: 20 });
  };
  it('extends, holds, retracts with feedback', () => {
    const d = new Diverter('A');
    step(d, true, true, false);
    expect(d.step).toBe('EXTENDING');
    step(d, false, false, true);
    expect(d.step).toBe('HOLD');
    step(d, false, false, true, CONTROL_PARAMS.diverterHoldMs / 20);
    expect(d.step).toBe('RETRACTING');
    step(d, false, true, false);
    expect(d.step).toBe('HOME');
  });
  it('raises an error naming the actuator when feedback does not arrive', () => {
    const d = new Diverter('B');
    step(d, true, true, false);
    step(d, false, true, false, CONTROL_PARAMS.diverterFeedbackTimeoutMs / 20);
    expect(d.step).toBe('ERROR');
    expect(d.errorDetail).toContain('Diverter B');
    expect(d.reset(true)).toBe(true);
    expect(d.step).toBe('HOME');
  });
  it('does not fire without air', () => {
    const d = new Diverter('A');
    d.update({ fire: true, enable: true, homeFb: true, extendedFb: false, airOk: false, dtMs: 20 });
    expect(d.cmdExtend).toBe(false);
  });
});

describe('ExitDebounce (FB_Counter dedupe)', () => {
  it('suppresses edges inside the lock-out window', () => {
    const d = new ExitDebounce();
    expect(d.accept(true, 0)).toBe(true);
    expect(d.accept(true, 40)).toBe(false);
    expect(d.accept(true, CONTROL_PARAMS.exitLockoutMs - 1)).toBe(false);
    expect(d.accept(true, CONTROL_PARAMS.exitLockoutMs + 1)).toBe(true);
    expect(d.suppressed).toBe(2);
  });
});
