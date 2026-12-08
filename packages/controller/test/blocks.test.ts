import { describe, expect, it } from 'vitest';
import { AlarmManager, Ctu, FTrig, RTrig, Ton } from '../src/index.ts';

describe('IEC primitives', () => {
  it('R_TRIG fires once per rising edge', () => {
    const r = new RTrig();
    expect([false, true, true, false, true].map((v) => r.update(v))).toEqual([false, true, false, false, true]);
  });

  it('F_TRIG fires once per falling edge', () => {
    const f = new FTrig();
    expect([true, false, false, true, false].map((v) => f.update(v))).toEqual([false, true, false, false, true]);
  });

  it('TON reaches Q after PT and resets on false', () => {
    const t = new Ton(100);
    expect(t.update(true, 60)).toBe(false);
    expect(t.update(true, 60)).toBe(true);
    expect(t.update(false, 20)).toBe(false);
    expect(t.ET).toBe(0);
  });

  it('CTU counts edges and resets', () => {
    const c = new Ctu(2);
    c.update(true);
    c.update(true);
    expect(c.CV).toBe(1);
    c.update(false);
    expect(c.update(true)).toBe(true);
    c.update(false, true);
    expect(c.CV).toBe(0);
  });
});

describe('AlarmManager (ISA-18.2 lifecycle)', () => {
  it('latched alarm needs clear + ack before reset removes it', () => {
    const m = new AlarmManager();
    m.evaluate({ 'ALM-002': { active: true, detail: 'door' } }, 0);
    expect(m.blockers('ABORT').length).toBe(1);
    m.acknowledge();
    expect(m.blockers('ABORT').length).toBe(1);
    m.evaluate({ 'ALM-002': { active: false, detail: 'door' } }, 100);
    expect(m.blockers('ABORT').length).toBe(0);
    expect(m.reset('ABORT')).toEqual(['ALM-002']);
    expect(m.list()).toEqual([]);
  });

  it('non-latching alarm leaves the list once cleared and acknowledged', () => {
    const m = new AlarmManager();
    m.evaluate({ 'ALM-014': { active: true, detail: 'starved' } }, 0);
    m.evaluate({ 'ALM-014': { active: false, detail: 'starved' } }, 50);
    expect(m.has('ALM-014')).toBe(true);
    m.acknowledge('ALM-014');
    expect(m.has('ALM-014')).toBe(false);
  });

  it('reports raised alarms by action and sorts by severity', () => {
    const m = new AlarmManager();
    m.evaluate({ 'ALM-012': { active: true, detail: 'low' }, 'ALM-001': { active: true, detail: 'estop' } }, 0);
    expect(m.raisedWith('ABORT')?.id).toBe('ALM-001');
    expect(m.raisedWith('HOLD')).toBeUndefined();
    expect(m.list().map((a) => a.id)).toEqual(['ALM-001', 'ALM-012']);
  });

  it('reset by action leaves other actions alone', () => {
    const m = new AlarmManager();
    m.raiseEvent('ALM-010', 'nozzle 3', 0);
    m.raiseEvent('ALM-004', 'jam', 0);
    m.acknowledge();
    expect(m.reset('HOLD')).toEqual(['ALM-010']);
    expect(m.has('ALM-004')).toBe(true);
  });
});
