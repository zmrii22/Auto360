/**
 * FB_Diverter equivalent: single-acting pneumatic pusher with home and
 * extended reed-switch feedback and a feedback timeout per stroke.
 */
import { CONTROL_PARAMS } from '@autoline/contracts';

export type DiverterStep = 'HOME' | 'EXTENDING' | 'HOLD' | 'RETRACTING' | 'ERROR';

export interface DiverterInputs {
  fire: boolean;
  enable: boolean;
  homeFb: boolean;
  extendedFb: boolean;
  airOk: boolean;
  dtMs: number;
  /** Extended hold time; manual jog uses a longer dwell. */
  holdMs?: number;
}

export class Diverter {
  step: DiverterStep = 'HOME';
  cmdExtend = false;
  errorDetail: string | null = null;
  private timerMs = 0;
  private holdMs: number = CONTROL_PARAMS.diverterHoldMs;

  constructor(readonly name: 'A' | 'B') {}

  get ready(): boolean {
    return this.step === 'HOME';
  }

  update(i: DiverterInputs): void {
    if (!i.enable && this.step !== 'ERROR') {
      // Outputs to safe default; supervise passively.
      this.cmdExtend = false;
      this.step = i.homeFb ? 'HOME' : 'RETRACTING';
      this.timerMs = 0;
      return;
    }
    this.timerMs += i.dtMs;
    switch (this.step) {
      case 'HOME':
        this.cmdExtend = false;
        if (i.fire && i.homeFb && i.airOk) {
          this.step = 'EXTENDING';
          this.holdMs = i.holdMs ?? CONTROL_PARAMS.diverterHoldMs;
          this.timerMs = 0;
          this.cmdExtend = true;
        }
        break;
      case 'EXTENDING':
        this.cmdExtend = true;
        if (i.extendedFb) {
          this.step = 'HOLD';
          this.timerMs = 0;
        } else if (this.timerMs >= CONTROL_PARAMS.diverterFeedbackTimeoutMs) {
          this.fail(`Diverter ${this.name}: extend command without DI_Div${this.name}_Extended within ${CONTROL_PARAMS.diverterFeedbackTimeoutMs} ms`);
        }
        break;
      case 'HOLD':
        this.cmdExtend = true;
        if (this.timerMs >= this.holdMs) {
          this.step = 'RETRACTING';
          this.timerMs = 0;
          this.cmdExtend = false;
        }
        break;
      case 'RETRACTING':
        this.cmdExtend = false;
        if (i.homeFb) {
          this.step = 'HOME';
          this.timerMs = 0;
        } else if (this.timerMs >= CONTROL_PARAMS.diverterFeedbackTimeoutMs) {
          this.fail(`Diverter ${this.name}: retract without DI_Div${this.name}_Home within ${CONTROL_PARAMS.diverterFeedbackTimeoutMs} ms`);
        }
        break;
      case 'ERROR':
        this.cmdExtend = false;
        break;
    }
  }

  /** Called on machine RESET. Leaves ERROR only if the cylinder is home. */
  reset(homeFb: boolean): boolean {
    if (this.step !== 'ERROR') return true;
    if (!homeFb) return false;
    this.step = 'HOME';
    this.errorDetail = null;
    this.timerMs = 0;
    return true;
  }

  private fail(detail: string): void {
    this.step = 'ERROR';
    this.errorDetail = detail;
    this.cmdExtend = false;
    this.timerMs = 0;
  }
}
