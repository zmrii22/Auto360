/**
 * Regenerates the PLC hand-off data files from the TypeScript contracts so
 * the ST package and the simulator can never drift apart:
 *   plc/io_dictionary.csv
 *   plc/io_dictionary.json
 *   plc/alarm_matrix.csv
 *   plc/recipes.csv
 *
 * Usage: npm run plc:export
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ALARMS, ALARM_IDS, IO_DICTIONARY, RECIPES, RECIPE_IDS, csvEscape, ioDictionaryCsv, nominalNetG } from '@autoline/contracts';

const dir = join(process.cwd(), 'plc');

writeFileSync(join(dir, 'io_dictionary.csv'), ioDictionaryCsv());
writeFileSync(
  join(dir, 'io_dictionary.json'),
  JSON.stringify(
    {
      format: 'olf4-io-dictionary',
      version: 1,
      status: 'LOGICAL_TAGS_ONLY_NOT_HARDWARE_VALIDATED',
      note: 'Logical signals for the simulated OLF-4 filling line. No terminal numbers, voltages or wiring are specified; those require a qualified engineer.',
      points: IO_DICTIONARY,
    },
    null,
    1,
  ),
);

const header = ['id', 'title', 'severity', 'action', 'latching', 'source_tag', 'trigger', 'probable_cause', 'operator_action'];
const rows = ALARM_IDS.map((id) => {
  const a = ALARMS[id];
  return [a.id, a.title, a.severity, a.action, a.latching, a.sourceTag, a.trigger, a.probableCause, a.operatorAction].map((v) => csvEscape(String(v))).join(',');
});
writeFileSync(join(dir, 'alarm_matrix.csv'), [header.join(','), ...rows].join('\n') + '\n');

const rHeader = ['id', 'product', 'presentation', 'fill_volume_ml', 'density_g_per_ml', 'nominal_net_g', 'tolerance_pct', 'tare_min_g', 'tare_max_g', 'cap_mass_g', 'torque_min_ncm', 'torque_max_ncm', 'ideal_bpm'];
const rRows = RECIPE_IDS.map((id) => {
  const r = RECIPES[id];
  return [r.id, r.product, r.presentation, r.fillVolumeMl, r.densityGPerMl, nominalNetG(r).toFixed(2), r.tolerancePct, r.tareMinG, r.tareMaxG, r.capMassG, r.torqueMinNcm, r.torqueMaxNcm, r.idealBpm].map((v) => csvEscape(String(v))).join(',');
});
writeFileSync(join(dir, 'recipes.csv'), [rHeader.join(','), ...rRows].join('\n') + '\n');
console.log(`Wrote ${IO_DICTIONARY.length} I/O points, ${ALARM_IDS.length} alarms and ${RECIPE_IDS.length} recipes to ${dir}`);
