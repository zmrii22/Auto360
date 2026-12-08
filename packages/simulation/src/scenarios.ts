/** Seeded scenario presets (LOAD_SCENARIO). Scripts run at fixed sim times, so they are deterministic. */
import type { CommandBody, MachineConfig } from '@autoline/contracts';
import type { ClassMix } from '@autoline/mechanics';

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
  config?: Partial<MachineConfig>;
  classMix?: ClassMix;
  script: ScenarioStep[];
}

export const SCENARIOS: readonly Scenario[] = [
  {
    id: 'free-run',
    name: 'Free run (operator controlled)',
    description: 'Mixed product stream, seed 360. No scripted events. Operate the machine from the HMI.',
    seed: 360,
    script: [],
  },
  {
    id: 'mixed-batch-50',
    name: 'Mixed batch of 50',
    description: 'Auto-starts a 50-unit batch at 0.55 m/s and stops on batch completion.',
    seed: 5050,
    config: { targetCount: 50, speedSetpoint: 0.55, feedIntervalMs: 1400 },
    script: [{ atMs: 500, command: { type: 'START' }, note: 'Operator presses START' }],
  },
  {
    id: 'jam-recovery',
    name: 'Jam and recovery',
    description: 'Production starts, a product wedges at 12 s, and the jam is detected. Recover it manually: clear the jam, acknowledge, RESET, START.',
    seed: 707,
    script: [
      { atMs: 500, command: { type: 'START' }, note: 'START' },
      { atMs: 12_000, command: { type: 'INJECT_FAULT', fault: 'JAM' }, note: 'Product wedges on main belt' },
    ],
  },
  {
    id: 'drive-trip',
    name: 'Drive trip while running',
    description: 'VFD trips at 10 s. All motion outputs drop to safe defaults and the fault latches.',
    seed: 808,
    script: [
      { atMs: 500, command: { type: 'START' }, note: 'START' },
      { atMs: 10_000, command: { type: 'INJECT_FAULT', fault: 'DRIVE_FAULT' }, note: 'Drive trips' },
    ],
  },
  {
    id: 'lane-full-reroute',
    name: 'Lane A fills (reroute rule)',
    description: 'Bin A capacity 4. When A fills, A products reroute to reject until the bin is emptied.',
    seed: 909,
    config: { laneCapacityA: 4, laneFullRule: 'REROUTE_TO_REJECT' },
    classMix: { A: 0.7, B: 0.2, UNKNOWN: 0.1 },
    script: [{ atMs: 500, command: { type: 'START' }, note: 'START' }],
  },
];

export function findScenario(id: string): Scenario | undefined {
  return SCENARIOS.find((s) => s.id === id);
}
