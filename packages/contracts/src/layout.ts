/**
 * Physical layout of the virtual cell, in metres along the main conveyor (+X).
 * Source: AUTOLINE360_FULL_SPEC §6.1. Used by the mechanics model, the
 * controller's tracking parameters and the 3D scene so all three agree.
 */
export const LAYOUT = {
  conveyorStart: 0.0,
  conveyorEnd: 5.0,
  feederSpawnX: 0.25,
  peEntryX: 0.6,
  classifyX: 1.25,
  diverterAX: 2.85,
  diverterBX: 3.65,
  peRejectX: 4.8,
  /** Side lanes run along -Z from the main belt edge. */
  laneLength: 0.9,
  laneExitSensorAt: 0.6,
  laneSpeed: 0.5,
  productLength: 0.2,
  productWidth: 0.16,
  beltWidth: 0.4,
} as const;

/** Simulation timing (NFR-002: fixed step 20–50 ms independent of rendering). */
export const TIMING = {
  tickMs: 20,
  encoderPulsesPerMetre: 1000,
} as const;

/** Mechanical constants of the simulated plant. */
export const MECHANICS = {
  /** VFD acceleration / deceleration ramps (m/s²). */
  accel: 0.6,
  decel: 0.9,
  /** Coast-down deceleration when the drive loses enable / faults (m/s²). */
  coastDecel: 1.6,
  /** Pneumatic cylinder full stroke time (ms). */
  cylinderStrokeMs: 220,
  /** Product is transferred when the plate is past this fraction and the product overlaps. */
  pushThreshold: 0.5,
  pushCaptureHalfWidth: 0.17,
  minProductGap: 0.32,
} as const;
