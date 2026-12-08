/**
 * Regenerates the PLC hand-off data files from the TypeScript contracts so
 * the ST package and the simulator can never drift apart:
 *   plc/io_dictionary.csv
 *   plc/io_dictionary.json
 *   plc/alarm_matrix.csv
 *
 * Usage: npm run plc:export
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ALARMS, ALARM_IDS, IO_DICTIONARY, csvEscape, ioDictionaryCsv } from '@autoline/contracts';

const dir = join(process.cwd(), 'plc');

writeFileSync(join(dir, 'io_dictionary.csv'), ioDictionaryCsv());
writeFileSync(
  join(dir, 'io_dictionary.json'),
  JSON.stringify(
    {
      format: 'autoline360-io-dictionary',
      version: 1,
      status: 'LOGICAL_TAGS_ONLY_NOT_HARDWARE_VALIDATED',
      note: 'Logical signals for the simulated cell. No terminal numbers, voltages or wiring are specified; those require a qualified engineer.',
      points: IO_DICTIONARY,
    },
    null,
    1,
  ),
);

const header = ['id', 'title', 'severity', 'trips_machine', 'latching', 'invalidates_tracking', 'source_tag', 'trigger', 'probable_cause', 'operator_action', 'reset_condition'];
const rows = ALARM_IDS.map((id) => {
  const a = ALARMS[id];
  return [a.id, a.title, a.severity, a.tripsMachine, a.latching, a.invalidatesTracking, a.sourceTag, a.trigger, a.probableCause, a.operatorAction, a.resetCondition]
    .map((v) => csvEscape(String(v)))
    .join(',');
});
writeFileSync(join(dir, 'alarm_matrix.csv'), [header.join(','), ...rows].join('\n') + '\n');

console.log(`Wrote ${IO_DICTIONARY.length} I/O points and ${ALARM_IDS.length} alarms to ${dir}`);
