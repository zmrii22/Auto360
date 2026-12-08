/**
 * Runs all 18 virtual FAT scenarios headlessly and writes the evidence:
 *   docs/evidence/fat/autoline360_fat_results.csv
 *   docs/evidence/fat/autoline360_fat_report.json
 *
 * Results are whatever the assertions produced. Nothing is marked PASS
 * unless every recorded assertion passed. Scope: VIRTUAL_SIMULATION_ONLY.
 *
 * Usage: npm run fat:report
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { FAT_SCENARIOS, fatReportJson, fatResultsToCsv, runFatScenario } from '@autoline/simulation';

const out = join(process.cwd(), 'docs', 'evidence', 'fat');
mkdirSync(out, { recursive: true });

const stamp = new Date().toISOString();
const results = FAT_SCENARIOS.map((s) => {
  const t0 = performance.now();
  const r = runFatScenario(s);
  const ms = Math.round(performance.now() - t0);
  const failed = r.assertions.filter((a) => !a.pass);
  console.log(`${r.id.padEnd(7)} ${r.status.padEnd(8)} ${String(r.assertions.length).padStart(2)} assertions  ${String(ms).padStart(4)} ms  ${r.evidenceId}  ${s.title}`);
  for (const f of failed) console.log(`         ✗ ${f.label} — ${f.detail}`);
  return r;
});

const build = `autoline360@${process.env.npm_package_version ?? '0.1.0'} ${process.env.GITHUB_SHA?.slice(0, 7) ?? 'local'}`;
writeFileSync(join(out, 'autoline360_fat_results.csv'), fatResultsToCsv(results, stamp));
writeFileSync(join(out, 'autoline360_fat_report.json'), JSON.stringify(fatReportJson(results, stamp, build), null, 1));

const pass = results.filter((r) => r.status === 'PASS').length;
console.log(`\n${pass}/${results.length} PASS · scope VIRTUAL_SIMULATION_ONLY · PLC_RUNTIME_VALIDATION=NOT_VERIFIED`);
console.log(`Evidence written to ${out}`);
if (pass !== results.length) process.exitCode = 1;
