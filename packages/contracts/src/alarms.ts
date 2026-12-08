/**
 * Alarm catalogue (spec §10, extended). Each alarm carries operator-readable
 * cause, action and reset preconditions (NFR-009).
 */

export type AlarmSeverity = 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'WARNING';

export type AlarmId =
  | 'ALM-001'
  | 'ALM-002'
  | 'ALM-003'
  | 'ALM-004'
  | 'ALM-005'
  | 'ALM-006'
  | 'ALM-007'
  | 'ALM-008'
  | 'ALM-009'
  | 'ALM-010'
  | 'ALM-011'
  | 'ALM-012'
  | 'ALM-013'
  | 'ALM-014';

export interface AlarmDef {
  id: AlarmId;
  title: string;
  severity: AlarmSeverity;
  /** Trips the machine into FAULT (latched until acknowledged + reset). */
  tripsMachine: boolean;
  /** Requires RESET to leave the alarm list after the condition clears. */
  latching: boolean;
  /** Fault destroys confidence in product tracking; the FIFO is purged on reset. */
  invalidatesTracking: boolean;
  sourceTag: string;
  trigger: string;
  probableCause: string;
  operatorAction: string;
  resetCondition: string;
  recoverySteps: string[];
}

export const ALARMS: Record<AlarmId, AlarmDef> = {
  'ALM-001': {
    id: 'ALM-001',
    title: 'E-stop feedback not healthy',
    severity: 'CRITICAL',
    tripsMachine: true,
    latching: true,
    invalidatesTracking: false,
    sourceTag: 'DI_EStopHealthy',
    trigger: 'DI_EStopHealthy = FALSE',
    probableCause: 'Simulated emergency stop pressed or E-stop feedback circuit lost.',
    operatorAction: 'Find out why the E-stop was operated. Release it only when the cell is safe.',
    resetCondition: 'E-stop feedback healthy, alarm acknowledged, RESET, then a fresh START.',
    recoverySteps: [
      'Restore the simulated E-stop (Fault panel → E-stop: clear).',
      'Acknowledge the alarm.',
      'Press RESET. The machine returns to IDLE and stays stopped.',
      'Press START when production may resume.',
    ],
  },
  'ALM-002': {
    id: 'ALM-002',
    title: 'Guard feedback lost',
    severity: 'CRITICAL',
    tripsMachine: true,
    latching: true,
    invalidatesTracking: false,
    sourceTag: 'DI_GuardHealthy',
    trigger: 'DI_GuardHealthy = FALSE',
    probableCause: 'Guard door opened or guard monitoring feedback lost.',
    operatorAction: 'Close the guard door. Check the interlock switch and its cabling.',
    resetCondition: 'Guard feedback healthy, acknowledged, RESET. RESET never restarts the machine.',
    recoverySteps: [
      'Close the simulated guard door (Fault panel → Guard: clear).',
      'Acknowledge the alarm.',
      'Press RESET.',
      'Press START deliberately to resume.',
    ],
  },
  'ALM-003': {
    id: 'ALM-003',
    title: 'Conveyor drive fault',
    severity: 'CRITICAL',
    tripsMachine: true,
    latching: true,
    invalidatesTracking: false,
    sourceTag: 'DI_DriveFault',
    trigger: 'DI_DriveFault = TRUE or DI_DriveReady lost while running',
    probableCause: 'VFD tripped (overcurrent, overtemperature or lost enable).',
    operatorAction: 'Read the fault code on the drive keypad. Clear the drive fault.',
    resetCondition: 'Drive fault cleared and drive ready, acknowledged, RESET.',
    recoverySteps: [
      'Clear the drive fault (Fault panel → Drive fault: clear).',
      'Confirm DI_DriveReady = TRUE on the I/O page.',
      'Acknowledge, then RESET.',
      'Press START.',
    ],
  },
  'ALM-004': {
    id: 'ALM-004',
    title: 'Low air pressure',
    severity: 'HIGH',
    tripsMachine: true,
    latching: true,
    invalidatesTracking: false,
    sourceTag: 'DI_AirHealthy',
    trigger: 'DI_AirHealthy = FALSE',
    probableCause: 'Supply pressure below threshold: regulator, leak or compressor issue.',
    operatorAction: 'Check the regulator and air supply. The diverters are inhibited.',
    resetCondition: 'Air pressure healthy, acknowledged, RESET.',
    recoverySteps: [
      'Restore air supply (Fault panel → Low air: clear).',
      'Acknowledge, then RESET.',
      'Press START.',
    ],
  },
  'ALM-005': {
    id: 'ALM-005',
    title: 'Conveyor jam',
    severity: 'HIGH',
    tripsMachine: true,
    latching: true,
    invalidatesTracking: true,
    sourceTag: 'AI_ActualSpeed / tracking',
    trigger: 'Belt stalled while commanded, or a tracked product exceeded its expected travel time',
    probableCause: 'Product wedged on the main conveyor, so the belt stalls.',
    operatorAction: 'Clear the jam and remove loose product from the line.',
    resetCondition: 'Jam cleared, acknowledged, RESET. Tracking is purged on reset.',
    recoverySteps: [
      'Clear the jam (Fault panel → Jam: clear). This removes the wedged product.',
      'Optionally clear the line of remaining products.',
      'Acknowledge, then RESET. Product tracking is purged.',
      'Press START.',
    ],
  },
  'ALM-006': {
    id: 'ALM-006',
    title: 'Entry photoeye blocked too long',
    severity: 'HIGH',
    tripsMachine: true,
    latching: true,
    invalidatesTracking: true,
    sourceTag: 'DI_PE_Entry',
    trigger: 'DI_PE_Entry TRUE for longer than the dwell limit',
    probableCause: 'Photoeye stuck, misaligned, dirty, or product stuck at infeed.',
    operatorAction: 'Inspect and clean the entry photoeye. Remove any blockage.',
    resetCondition: 'Photoeye clear, acknowledged, RESET.',
    recoverySteps: [
      'Free the sensor (Fault panel → Stuck entry sensor: clear).',
      'Acknowledge, then RESET. Tracking is purged.',
      'Press START.',
    ],
  },
  'ALM-007': {
    id: 'ALM-007',
    title: 'Diverter position feedback timeout',
    severity: 'HIGH',
    tripsMachine: true,
    latching: true,
    invalidatesTracking: true,
    sourceTag: 'DI_DivA_* / DI_DivB_*',
    trigger: 'Cylinder commanded but end-position feedback not reached in time',
    probableCause: 'Reed switch failed, cylinder sticking, or valve not switching.',
    operatorAction: 'Check the named cylinder, its reed switches and its valve.',
    resetCondition: 'Cylinder back at home feedback, acknowledged, RESET.',
    recoverySteps: [
      'Repair the actuator (Fault panel → Diverter timeout: clear).',
      'Confirm the home feedback on the I/O page.',
      'Acknowledge, then RESET.',
      'Press START.',
    ],
  },
  'ALM-008': {
    id: 'ALM-008',
    title: 'Lane bin full',
    severity: 'MEDIUM',
    tripsMachine: false,
    latching: false,
    invalidatesTracking: false,
    sourceTag: 'DI_LaneA_Full / DI_LaneB_Full',
    trigger: 'Lane bin level switch TRUE',
    probableCause: 'Collection bin reached capacity.',
    operatorAction: 'Empty the bin. The configured rule applies until then (reroute to reject, or pause).',
    resetCondition: 'Bin emptied and alarm acknowledged. In PAUSE mode, START must be pressed again.',
    recoverySteps: [
      'Empty the bin (Production page or Fault panel → Empty bin).',
      'Acknowledge the alarm to approve resumption.',
      'In PAUSE mode, press START.',
    ],
  },
  'ALM-009': {
    id: 'ALM-009',
    title: 'Controller link heartbeat stale',
    severity: 'CRITICAL',
    tripsMachine: true,
    latching: true,
    invalidatesTracking: false,
    sourceTag: 'connection.lastHeartbeatMs',
    trigger: 'No controller heartbeat within the timeout',
    probableCause: 'Controller link or bridge process stopped (simulated in Mode A).',
    operatorAction: 'Restore the link. The HMI data is stale while it is down.',
    resetCondition: 'Heartbeat healthy, acknowledged, RESET, then a manual operator START.',
    recoverySteps: [
      'Restore the link (Fault panel → Bridge timeout: clear).',
      'Acknowledge, then RESET.',
      'Press START.',
    ],
  },
  'ALM-010': {
    id: 'ALM-010',
    title: 'Ambiguous product class',
    severity: 'WARNING',
    tripsMachine: false,
    latching: false,
    invalidatesTracking: false,
    sourceTag: 'DI_ClassA + DI_ClassB',
    trigger: 'Both class bits TRUE at classification',
    probableCause: 'Classifier returned conflicting result.',
    operatorAction: 'No action needed. The product was routed to reject. Check the classifier if this repeats.',
    resetCondition: 'Acknowledge. Does not latch.',
    recoverySteps: ['Acknowledge the warning.'],
  },
  'ALM-011': {
    id: 'ALM-011',
    title: 'Product missed exit confirmation',
    severity: 'HIGH',
    tripsMachine: true,
    latching: true,
    invalidatesTracking: true,
    sourceTag: 'DI_PE_ExitA / DI_PE_ExitB / DI_PE_Reject',
    trigger: 'Tracked product passed its confirmation window without the exit sensor',
    probableCause: 'Product fell off, was mis-sorted, or exit sensor failed.',
    operatorAction: 'Find the missing product and check the exit photoeyes.',
    resetCondition: 'Investigated, acknowledged, RESET. Tracking is purged.',
    recoverySteps: [
      'Inspect the lanes and remove stray products (Fault panel → Clear line).',
      'Acknowledge, then RESET.',
      'Press START.',
    ],
  },
  'ALM-012': {
    id: 'ALM-012',
    title: 'Invalid setting rejected',
    severity: 'WARNING',
    tripsMachine: false,
    latching: false,
    invalidatesTracking: false,
    sourceTag: 'HMI parameters',
    trigger: 'Parameter outside permitted range or not permitted in current state',
    probableCause: 'Operator entered a value outside limits.',
    operatorAction: 'Enter a value within the shown limits. Existing values were preserved.',
    resetCondition: 'Acknowledge. Does not latch.',
    recoverySteps: ['Correct the parameter.', 'Acknowledge the warning.'],
  },
  'ALM-013': {
    id: 'ALM-013',
    title: 'Pre-start check failed',
    severity: 'HIGH',
    tripsMachine: true,
    latching: true,
    invalidatesTracking: false,
    sourceTag: 'PRECHECK',
    trigger: 'Permissive missing or not confirmed within the pre-start timeout',
    probableCause: 'Drive not ready, diverter not home or entry photoeye blocked during pre-start.',
    operatorAction: 'Check the permissives listed in the alarm detail.',
    resetCondition: 'Permissives healthy, acknowledged, RESET.',
    recoverySteps: ['Restore the missing permissive.', 'Acknowledge, then RESET.', 'Press START.'],
  },
  'ALM-014': {
    id: 'ALM-014',
    title: 'Untracked product at exit',
    severity: 'WARNING',
    tripsMachine: false,
    latching: false,
    invalidatesTracking: false,
    sourceTag: 'Exit photoeyes',
    trigger: 'Exit sensor edge with no matching tracked product',
    probableCause: 'Product left on the line after a tracking purge, or a manually placed item.',
    operatorAction: 'Not counted as good production. Check the line if this repeats.',
    resetCondition: 'Acknowledge. Does not latch.',
    recoverySteps: ['Acknowledge the warning.'],
  },
};

export const ALARM_IDS = Object.keys(ALARMS) as AlarmId[];

export const SEVERITY_RANK: Record<AlarmSeverity, number> = {
  CRITICAL: 0,
  HIGH: 1,
  MEDIUM: 2,
  WARNING: 3,
};
