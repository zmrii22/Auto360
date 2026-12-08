/**
 * Recipes, operator setpoints and controller timing for the OLF-4 line.
 *
 * Recipes are "approved master data": the HMI can select one when a batch
 * is created but cannot edit it. Setpoints are the few values an
 * authorised user may change within validated limits, each change
 * needing a reason and leaving an audit-trail entry.
 */

export type RecipeId = 'R-100' | 'R-200' | 'R-300';

export interface Recipe {
  id: RecipeId;
  product: string;
  /** Short strength / presentation text for labels. */
  presentation: string;
  fillVolumeMl: number;
  /** Product density, g/mL. */
  densityGPerMl: number;
  /** ± tolerance on net fill weight, % of nominal. */
  tolerancePct: number;
  bottleNominalTareG: number;
  /** Accepted empty-bottle tare window, g. */
  tareMinG: number;
  tareMaxG: number;
  /** Nominal cap mass subtracted at the tare-out check-weigher, g. */
  capMassG: number;
  torqueMinNcm: number;
  torqueMaxNcm: number;
  /** Ideal output used for OEE performance, bottles per minute. */
  idealBpm: number;
  /** Simulated product colour (3D scene only). */
  liquidColor: string;
}

export const RECIPES: Record<RecipeId, Recipe> = {
  'R-100': {
    id: 'R-100',
    product: 'Paracetamol oral suspension',
    presentation: '120 mg/5 mL · 60 mL',
    fillVolumeMl: 60,
    densityGPerMl: 1.1,
    tolerancePct: 1.5,
    bottleNominalTareG: 18,
    tareMinG: 16.5,
    tareMaxG: 19.5,
    capMassG: 2.4,
    torqueMinNcm: 90,
    torqueMaxNcm: 150,
    idealBpm: 160,
    liquidColor: '#e9b98a',
  },
  'R-200': {
    id: 'R-200',
    product: 'Cough syrup',
    presentation: '100 mL',
    fillVolumeMl: 100,
    densityGPerMl: 1.25,
    tolerancePct: 1.5,
    bottleNominalTareG: 24,
    tareMinG: 22,
    tareMaxG: 26,
    capMassG: 2.6,
    torqueMinNcm: 90,
    torqueMaxNcm: 150,
    idealBpm: 120,
    liquidColor: '#7a2f2a',
  },
  'R-300': {
    id: 'R-300',
    product: 'Oral rehydration solution',
    presentation: '200 mL',
    fillVolumeMl: 200,
    densityGPerMl: 1.02,
    tolerancePct: 1.0,
    bottleNominalTareG: 31,
    tareMinG: 29,
    tareMaxG: 33,
    capMassG: 3,
    torqueMinNcm: 90,
    torqueMaxNcm: 150,
    idealBpm: 80,
    liquidColor: '#d9e6ec',
  },
};

export const RECIPE_IDS: readonly RecipeId[] = ['R-100', 'R-200', 'R-300'];

/** Nominal net fill mass for a recipe, g. */
export function nominalNetG(r: Recipe): number {
  return r.fillVolumeMl * r.densityGPerMl;
}

export interface Setpoints {
  /** Upper limit on machine cycles per minute (one cycle = 4 bottles). */
  cycleRateLimit: number;
  /** Fill volume trim, % of recipe volume. */
  fillTrimPct: number;
  /** Closed-loop fill-weight control enabled (1) or disabled (0). */
  weightControl: number;
  /** Batch target, good bottles. 0 = unlimited. */
  batchTarget: number;
}

export type SetpointKey = keyof Setpoints;

export const SETPOINT_KEYS: readonly SetpointKey[] = ['cycleRateLimit', 'fillTrimPct', 'weightControl', 'batchTarget'];

export interface SetpointDef {
  key: SetpointKey;
  label: string;
  unit: string;
  min: number;
  max: number;
  step: number;
  /** Only changeable while the machine is not producing (STOPPED / IDLE). */
  stoppedOnly: boolean;
  help: string;
}

export const SETPOINTS: Record<SetpointKey, SetpointDef> = {
  cycleRateLimit: { key: 'cycleRateLimit', label: 'Cycle rate limit', unit: 'cycles/min', min: 10, max: 45, step: 1, stoppedOnly: false, help: 'Upper limit on index cycles per minute. Each cycle advances 4 bottles.' },
  fillTrimPct: { key: 'fillTrimPct', label: 'Fill volume trim', unit: '%', min: -2, max: 2, step: 0.1, stoppedOnly: false, help: 'Manual trim on top of the recipe fill volume.' },
  weightControl: { key: 'weightControl', label: 'Weight control', unit: '0/1', min: 0, max: 1, step: 1, stoppedOnly: true, help: 'Closed-loop correction of each nozzle from the tare-out check-weigher.' },
  batchTarget: { key: 'batchTarget', label: 'Batch target', unit: 'bottles', min: 0, max: 20_000, step: 1, stoppedOnly: true, help: 'Good bottles to produce. The infeed stops when the target is covered.' },
};

export const DEFAULT_SETPOINTS: Setpoints = {
  cycleRateLimit: 40,
  fillTrimPct: 0,
  weightControl: 1,
  batchTarget: 0,
};

/**
 * Controller timing and control parameters, mirrored 1:1 in
 * plc/codesys/GVL_Config.st. Values in ms unless stated.
 */
export const CONTROL_PARAMS = {
  resettingMinMs: 500,
  resettingTimeoutMs: 5000,
  startingMs: 600,
  unholdingMs: 300,
  abortingMs: 300,
  clearingMs: 300,
  suspendResumeMs: 1000,
  indexTimeoutMs: 1500,
  settleMs: 200,
  nozzleTimeoutMs: 800,
  capperTimeoutMs: 800,
  /** Added to the computed dose time to form the dose timeout. */
  doseTimeoutMarginMs: 500,
  /** Nominal pump flow used for the dose timeout, mL/s (machine data). */
  pumpNominalFlowMlPerS: 160,
  capSpinMs: 420,
  rejectConfirmWindowMs: 800,
  outfeedConfirmWindowMs: 1500,
  /** Weight control: correction clamp, ± fraction. */
  wcLimit: 0.06,
  /** Weight control: deadband on mean error, fraction. */
  wcDeadband: 0.003,
  /** In-tolerance samples averaged before a fine correction. */
  wcSamples: 3,
  wcGainFine: 0.5,
  wcGainCoarse: 1.0,
  consecutiveRejectLimit: 4,
  loadCellMinG: -5,
  loadCellMaxG: 1000,
  tankInletOpenPct: 40,
  tankInletClosePct: 80,
  emptyCellMaxG: 5,
  jogPusherMs: 300,
} as const;
