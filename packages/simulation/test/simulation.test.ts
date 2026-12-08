import { describe, expect, it } from 'vitest';
import { SCENARIOS, Simulation, canonical, sha256 } from '../src/index.ts';

function running(seed = 11) {
  const sim = new Simulation({ seed });
  sim.submit({ type: 'LOGIN', username: 'op1', password: 'op1234' });
  sim.submit({ type: 'CREATE_BATCH', batchNo: 'S-1', recipeId: 'R-100', target: 0 });
  sim.submit({ type: 'RESET' });
  sim.runFor(800);
  sim.submit({ type: 'START' });
  sim.runFor(1000);
  return sim;
}

describe('SHA-256', () => {
  it('matches the FIPS 180-4 test vectors', () => {
    expect(sha256('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(sha256('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
    expect(sha256('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq')).toBe('248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1');
  });

  it('canonical JSON ignores key order', () => {
    expect(canonical({ b: 1, a: [1, { d: 2, c: 3 }] })).toBe(canonical({ a: [1, { c: 3, d: 2 }], b: 1 }));
  });
});

describe('Simulation', () => {
  it('reaches EXECUTE after login, batch, reset and start', () => {
    expect(running().controller.state).toBe('EXECUTE');
  });

  it('rejects malformed commands without throwing', () => {
    const sim = new Simulation({ seed: 1 });
    expect(sim.submitRaw({ type: 'START' }).accepted).toBe(false);
    expect(sim.submitRaw('nonsense').type).toBe('INVALID');
  });

  it('denies machine commands without a session and audits the denial', () => {
    const sim = new Simulation({ seed: 1 });
    const r = sim.submit({ type: 'RESET' });
    expect(r.accepted).toBe(false);
    expect(sim.gmp.auditTrail.at(-1)?.outcome).toBe('DENIED');
  });

  it('locks an account after three wrong passwords; admin unlocks it', () => {
    const sim = new Simulation({ seed: 1 });
    for (let i = 0; i < 3; i++) sim.submit({ type: 'LOGIN', username: 'op1', password: 'nope' });
    expect(sim.submit({ type: 'LOGIN', username: 'op1', password: 'op1234' }).reason).toMatch(/locked/);
    sim.submit({ type: 'LOGIN', username: 'adm1', password: 'adm1234' });
    expect(sim.submit({ type: 'UNLOCK_USER', username: 'op1' }).accepted).toBe(true);
    expect(sim.submit({ type: 'LOGIN', username: 'op1', password: 'op1234' }).accepted).toBe(true);
  });

  it('redacts passwords in the recorded command log', () => {
    const sim = running();
    const json = JSON.stringify(sim.exportTrace());
    expect(json).not.toContain('op1234');
    expect(json).toContain('"verified":true');
  });

  it('replays to the same logical hash', () => {
    const sim = running(77);
    sim.submit({ type: 'INJECT_FAULT', fault: 'CAP_MISSING' }, 'TEST');
    sim.runFor(12_000);
    const file = sim.exportTrace();
    expect(Simulation.replay(file).logicalHash).toBe(file.logicalHash);
  });

  it('audit chain stays valid across a run', () => {
    const sim = running();
    sim.runFor(5000);
    sim.submit({ type: 'STOP' });
    sim.runFor(3000);
    expect(sim.gmp.verifyChain()).toEqual({ ok: true, brokenAt: null });
  });

  it('snapshot is serialisable and carries GMP data', () => {
    const s = running().snapshot();
    expect(() => JSON.stringify(s)).not.toThrow();
    expect(s.gmp.session?.username).toBe('op1');
    expect(s.gmp.batch?.batchNo).toBe('S-1');
    expect(s.register.length).toBe(7);
  });

  it('every demo scenario script is accepted by the command validator', () => {
    for (const sc of SCENARIOS) {
      const sim = new Simulation({ seed: sc.seed });
      for (const st of sc.script) {
        sim.runUntil((x) => x.timeMs >= st.atMs, st.atMs + 100);
        const r = sim.submit(st.command, 'SCENARIO');
        expect(r.type, `${sc.id} ${st.note}`).not.toBe('INVALID');
      }
    }
  });
});
