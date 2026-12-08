/**
 * Runs every virtual FAT scenario as an automated test. A scenario passes
 * only when every one of its recorded assertions passed.
 */
import { describe, expect, it } from 'vitest';
import { FAT_SCENARIOS, runFatScenario } from '../src/index.ts';

describe('Virtual FAT (simulation only)', () => {
  it('defines 24 numbered scenarios', () => {
    expect(FAT_SCENARIOS.map((s) => s.id)).toEqual(Array.from({ length: 24 }, (_, i) => `FAT-${String(i + 1).padStart(2, '0')}`));
  });

  for (const scn of FAT_SCENARIOS) {
    it(`${scn.id} ${scn.title}`, () => {
      const r = runFatScenario(scn);
      const failed = r.assertions.filter((a) => !a.pass).map((a) => `${a.label} [${a.detail}]`);
      expect(failed, r.actual).toEqual([]);
      expect(r.status).toBe('PASS');
      expect(r.scope).toBe('VIRTUAL_SIMULATION_ONLY');
    });
  }

  it('is reproducible: two runs give identical evidence IDs', () => {
    const scn = FAT_SCENARIOS.find((s) => s.id === 'FAT-07')!;
    expect(runFatScenario(scn).evidenceId).toBe(runFatScenario(scn).evidenceId);
  });
});
