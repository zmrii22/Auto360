import { describe, expect, it } from 'vitest';
import { Simulation, SCENARIOS } from '../src/index.ts';

describe('Simulation pipeline', () => {
  it('is deterministic for the same seed and commands (NFR-001)', () => {
    const go = () => {
      const s = new Simulation({ seed: 99 });
      s.submit({ type: 'START' });
      s.runFor(30_000);
      return s;
    };
    const a = go();
    const b = go();
    expect(a.logicalHash).toBe(b.logicalHash);
    expect(a.snapshot().counters).toEqual(b.snapshot().counters);
    expect(a.snapshot().plant.products).toEqual(b.snapshot().plant.products);
  });

  it('replays an exported trace through JSON serialisation', () => {
    const s = new Simulation({ seed: 5 });
    s.submit({ type: 'START' });
    s.runFor(10_000);
    s.submit({ type: 'SET_SPEED', value: 0.7 });
    s.runFor(10_000);
    const file = JSON.parse(JSON.stringify(s.exportTrace()));
    const r = Simulation.replay(file);
    expect(r.logicalHash).toBe(s.logicalHash);
    expect(r.tick).toBe(s.tick);
  });

  it('rejects malformed raw commands without side effects', () => {
    const s = new Simulation({ seed: 1 });
    const r = s.submitRaw({ type: 'START' });
    expect(r.accepted).toBe(false);
    expect(s.controller.state).toBe('IDLE');
  });

  it('snapshot is the single source of UI state and never exposes a hardware link', () => {
    const s = new Simulation({ seed: 1 });
    const snap = s.snapshot();
    expect(snap.source).toBe('TS_SIMULATOR');
    expect(snap.connection.link).toBe('IN_PROCESS');
  });

  it('lane-full reroute scenario routes A to reject after capacity, without faulting', () => {
    const scn = SCENARIOS.find((x) => x.id === 'lane-full-reroute')!;
    const s = new Simulation({ seed: scn.seed, config: scn.config, classMix: scn.classMix });
    s.submit({ type: 'START' });
    s.runFor(60_000);
    const snap = s.snapshot();
    // Capacity 4; at most one product can already be on the gravity lane when the switch makes.
    expect(snap.plant.bins.A).toBeGreaterThanOrEqual(4);
    expect(snap.plant.bins.A).toBeLessThanOrEqual(5);
    expect(snap.counters.rerouted).toBeGreaterThan(0);
    expect(snap.counters.untrackedExits).toBe(0);
    expect(snap.machineState).toBe('RUNNING');
    expect(snap.activeAlarmIds).toContain('ALM-008');
  });

  it('PAUSE rule stops the line when a bin fills and START is refused until emptied', () => {
    const s = new Simulation({ seed: 3, config: { laneCapacityA: 2, laneFullRule: 'PAUSE' }, classMix: { A: 1, B: 0, UNKNOWN: 0 } });
    s.submit({ type: 'START' });
    s.runUntil((x) => x.controller.state === 'IDLE' && x.controller.stopReason === 'LANE_FULL_PAUSE', 60_000);
    expect(s.controller.state).toBe('IDLE');
    expect(s.submit({ type: 'START' }).accepted).toBe(false);
    s.submit({ type: 'EMPTY_BIN', lane: 'A' });
    s.runFor(100);
    s.submit({ type: 'ACKNOWLEDGE_ALARM' });
    s.runFor(100);
    expect(s.submit({ type: 'START' }).accepted).toBe(true);
  });

  it('ambiguous product goes to reject with ALM-010 and does not trip', () => {
    const s = new Simulation({ seed: 11, config: { targetCount: 1 } });
    s.submit({ type: 'INJECT_FAULT', fault: 'AMBIGUOUS_NEXT' });
    s.submit({ type: 'START' });
    s.runUntil((x) => x.controller.state === 'IDLE' && x.controller.stopReason === 'BATCH_COMPLETE', 40_000);
    const snap = s.snapshot();
    expect(snap.counters.rejected).toBe(1);
    expect(snap.counters.ambiguous).toBe(1);
    expect(snap.activeAlarmIds).toContain('ALM-010');
    expect(s.trace.some((e) => e.kind === 'STATE' && e.message.includes('FAULT'))).toBe(false);
  });

  it('exit sensor chatter does not double count (FR-009)', () => {
    const s = new Simulation({ seed: 12, config: { targetCount: 5 }, classMix: { A: 1, B: 0, UNKNOWN: 0 } });
    s.submit({ type: 'INJECT_FAULT', fault: 'EXIT_A_CHATTER' });
    s.submit({ type: 'START' });
    s.runUntil((x) => x.controller.state === 'IDLE' && x.controller.stopReason === 'BATCH_COMPLETE', 80_000);
    s.runFor(2000); // gravity lane delivers the last item into the bin
    const snap = s.snapshot();
    expect(snap.counters.acceptedA).toBe(5);
    expect(snap.plant.bins.A).toBe(5);
    expect(snap.counters.untrackedExits).toBe(0);
  });

  it('every scripted scenario runs without exceptions', () => {
    for (const scn of SCENARIOS) {
      const s = new Simulation({ seed: scn.seed, config: scn.config, classMix: scn.classMix });
      for (const st of scn.script) {
        s.runFor(st.atMs - s.timeMs);
        s.submit(st.command, 'SCENARIO');
      }
      s.runFor(5000);
      expect(s.tick).toBeGreaterThan(0);
    }
  });
});
