/** Operator-configurable parameters (FR-022) and their permitted limits. */

export type LaneFullRule = 'REROUTE_TO_REJECT' | 'PAUSE';

export interface MachineConfig {
  /** Belt speed setpoint, m/s. */
  speedSetpoint: number;
  /** Batch target (total good + reject). 0 = unlimited. */
  targetCount: number;
  /** Feeder interval in ms while feeder enabled. */
  feedIntervalMs: number;
  laneCapacityA: number;
  laneCapacityB: number;
  laneFullRule: LaneFullRule;
}

export const LIMITS = {
  speed: { min: 0.1, max: 0.8, unit: 'm/s' },
  targetCount: { min: 0, max: 100_000, unit: 'units' },
  feedIntervalMs: { min: 800, max: 10_000, unit: 'ms' },
  laneCapacity: { min: 1, max: 500, unit: 'units' },
} as const;

export const DEFAULT_CONFIG: MachineConfig = {
  speedSetpoint: 0.45,
  targetCount: 0,
  feedIntervalMs: 1800,
  laneCapacityA: 60,
  laneCapacityB: 60,
  laneFullRule: 'REROUTE_TO_REJECT',
};

/**
 * Controller timing parameters. Mirrored 1:1 in plc/GVL_Config.st.
 * Values in ms unless stated.
 */
export const CONTROL_PARAMS = {
  precheckMinMs: 600,
  precheckTimeoutMs: 3000,
  entryDwellLimitMs: 2500,
  stallDetectMs: 1500,
  stallSpeedRatio: 0.2,
  travelWatchdogFactor: 1.8,
  travelWatchdogMarginMs: 3000,
  diverterFeedbackTimeoutMs: 600,
  diverterHoldMs: 320,
  /** Extend this far (m) before the diverter centreline to cover stroke time. */
  diverterLeadM: 0.07,
  laneExitTimeoutMs: 3500,
  classifyWindowM: 0.25,
  rejectWindowM: 0.35,
  exitLockoutMs: 150,
  heartbeatTimeoutMs: 1000,
  standstillSpeed: 0.01,
  /** After the batch target is confirmed, keep the belt running so the last product clears the end. */
  batchRunoutMs: 1500,
  jogConveyorMaxMs: 2000,
  jogConveyorSpeed: 0.12,
  jogDiverterMs: 600,
} as const;
