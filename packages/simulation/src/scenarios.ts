/** Seeded demo scenarios. Scripts run at fixed sim times, so they are deterministic. */
import type { CommandBody, Setpoints } from '@autoline/contracts';

export interface ScenarioStep {
  atMs: number;
  command: CommandBody;
  note: string;
}

export interface Scenario {
  id: string;
  name: string;
  description: string;
  seed: number;
  setpoints?: Partial<Setpoints>;
  script: ScenarioStep[];
}

/** Log in, create a batch, reset and start: the common opening of most scenarios. */
function opening(batchNo: string, recipeId: 'R-100' | 'R-200' | 'R-300', target: number): ScenarioStep[] {
  return [
    { atMs: 100, command: { type: 'LOGIN', username: 'op1', password: 'op1234' }, note: 'Operator op1 logs in' },
    { atMs: 200, command: { type: 'CREATE_BATCH', batchNo, recipeId, target }, note: `Batch ${batchNo} created` },
    { atMs: 300, command: { type: 'RESET' }, note: 'RESET' },
    { atMs: 1200, command: { type: 'START' }, note: 'START' },
  ];
}

export const SCENARIOS: readonly Scenario[] = [
  {
    id: 'free-run',
    name: 'Free run (operator controlled)',
    description: 'Machine in STOPPED with no batch. Log in, create a batch, reset and start from the HMI.',
    seed: 360,
    script: [],
  },
  {
    id: 'batch-200',
    name: 'Paracetamol batch of 200',
    description: 'R-100 60 mL, target 200 bottles. Runs to COMPLETE; then sign the batch record.',
    seed: 2026,
    script: opening('PCM-26-0142', 'R-100', 200),
  },
  {
    id: 'nozzle-drift',
    name: 'Nozzle 3 drift and weight control',
    description: 'Nozzle 3 starts under-dosing by 4 % at 15 s. Watch the check-weigher reject and weight control correct it.',
    seed: 303,
    script: [...opening('CSY-26-0077', 'R-200', 0), { atMs: 15_000, command: { type: 'INJECT_FAULT', fault: 'NOZZLE_DRIFT' }, note: 'Nozzle 3 drifts −4 %' }],
  },
  {
    id: 'reject-fail',
    name: 'Reject pusher stuck',
    description: 'A cap fault creates a reject while the pusher is stuck. Reject verification fails and the line aborts.',
    seed: 808,
    script: [
      ...opening('PCM-26-0143', 'R-100', 0),
      { atMs: 10_000, command: { type: 'INJECT_FAULT', fault: 'REJECT_PUSHER_STUCK' }, note: 'Pushers stick' },
      { atMs: 10_100, command: { type: 'INJECT_FAULT', fault: 'CAP_MISSING' }, note: 'Next capping misses a cap' },
    ],
  },
  {
    id: 'starved',
    name: 'Infeed starved, then recovers',
    description: 'Bottle supply stops at 12 s and returns at 30 s. The line suspends and resumes on its own.',
    seed: 1414,
    script: [
      ...opening('ORS-26-0009', 'R-300', 0),
      { atMs: 12_000, command: { type: 'INJECT_FAULT', fault: 'INFEED_STARVED' }, note: 'Upstream stops' },
      { atMs: 30_000, command: { type: 'CLEAR_FAULT', fault: 'INFEED_STARVED' }, note: 'Upstream restarts' },
    ],
  },
];

export function findScenario(id: string): Scenario | undefined {
  return SCENARIOS.find((s) => s.id === id);
}
