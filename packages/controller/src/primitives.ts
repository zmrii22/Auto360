/**
 * IEC 61131-3 style primitives (R_TRIG, F_TRIG, TON, CTU) evaluated once
 * per scan. Time is supplied by the caller (deterministic), never read from
 * a wall clock.
 */

export class RTrig {
  private prev = false;
  Q = false;
  /** Call exactly once per scan. */
  update(clk: boolean): boolean {
    this.Q = clk && !this.prev;
    this.prev = clk;
    return this.Q;
  }
  reset(value = false): void {
    this.prev = value;
    this.Q = false;
  }
}

export class FTrig {
  private prev = false;
  Q = false;
  update(clk: boolean): boolean {
    this.Q = !clk && this.prev;
    this.prev = clk;
    return this.Q;
  }
}

/** On-delay timer. ET accumulates by dtMs while IN is TRUE. */
export class Ton {
  Q = false;
  ET = 0;
  constructor(public PT: number) {}
  update(input: boolean, dtMs: number, pt: number = this.PT): boolean {
    this.PT = pt;
    if (!input) {
      this.ET = 0;
      this.Q = false;
    } else {
      this.ET = Math.min(this.ET + dtMs, this.PT);
      this.Q = this.ET >= this.PT;
    }
    return this.Q;
  }
  reset(): void {
    this.ET = 0;
    this.Q = false;
  }
}

/** Up counter. */
export class Ctu {
  CV = 0;
  private edge = new RTrig();
  constructor(public PV: number) {}
  update(cu: boolean, reset = false): boolean {
    if (reset) {
      this.CV = 0;
    } else if (this.edge.update(cu)) {
      this.CV += 1;
    }
    return this.CV >= this.PV;
  }
}
