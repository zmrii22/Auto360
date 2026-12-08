/**
 * FB_AlarmManager equivalent. ISA-18.2-style alarm states:
 *   active+unacked → active+acked → (condition clears) → normal
 *   active+unacked → cleared+unacked (RTN unacknowledged) → acked → normal
 * Latching alarms stay listed after RTN+ack until an explicit RESET.
 */
import { ALARMS, SEVERITY_RANK, type AlarmId, type AlarmInstance } from '@autoline/contracts';

export interface AlarmCondition {
  active: boolean;
  detail: string;
}

export interface AlarmTransition {
  id: AlarmId;
  kind: 'RAISED' | 'CLEARED' | 'ACKNOWLEDGED' | 'REMOVED';
  detail: string;
}

export class AlarmManager {
  private instances = new Map<AlarmId, AlarmInstance>();
  transitions: AlarmTransition[] = [];

  /** Evaluate level-triggered conditions once per scan. */
  evaluate(conditions: Partial<Record<AlarmId, AlarmCondition>>, nowMs: number): void {
    for (const [key, cond] of Object.entries(conditions) as Array<[AlarmId, AlarmCondition]>) {
      const inst = this.instances.get(key);
      if (cond.active) {
        if (!inst) {
          this.instances.set(key, {
            id: key,
            active: true,
            acknowledged: false,
            raisedAtMs: nowMs,
            clearedAtMs: null,
            detail: cond.detail,
            occurrences: 1,
          });
          this.transitions.push({ id: key, kind: 'RAISED', detail: cond.detail });
        } else if (!inst.active) {
          inst.active = true;
          inst.acknowledged = false;
          inst.raisedAtMs = nowMs;
          inst.clearedAtMs = null;
          inst.detail = cond.detail;
          inst.occurrences += 1;
          this.transitions.push({ id: key, kind: 'RAISED', detail: cond.detail });
        }
      } else if (inst && inst.active) {
        inst.active = false;
        inst.clearedAtMs = nowMs;
        this.transitions.push({ id: key, kind: 'CLEARED', detail: inst.detail });
      }
    }
    this.removeNonLatchingNormals();
  }

  /** Raise an event-type alarm (no persistent condition; shows until acknowledged). */
  raiseEvent(id: AlarmId, detail: string, nowMs: number): void {
    const inst = this.instances.get(id);
    if (inst) {
      inst.occurrences += 1;
      inst.acknowledged = false;
      inst.detail = detail;
      inst.raisedAtMs = nowMs;
    } else {
      this.instances.set(id, {
        id,
        active: false,
        acknowledged: false,
        raisedAtMs: nowMs,
        clearedAtMs: nowMs,
        detail,
        occurrences: 1,
      });
    }
    this.transitions.push({ id, kind: 'RAISED', detail });
  }

  acknowledge(id?: string): number {
    let n = 0;
    for (const inst of this.instances.values()) {
      if ((id === undefined || inst.id === id) && !inst.acknowledged) {
        inst.acknowledged = true;
        n += 1;
        this.transitions.push({ id: inst.id, kind: 'ACKNOWLEDGED', detail: inst.detail });
      }
    }
    this.removeNonLatchingNormals();
    return n;
  }

  /** Alarms that prevent a RESET: still active or not yet acknowledged. */
  resetBlockers(): AlarmInstance[] {
    return [...this.instances.values()].filter((i) => ALARMS[i.id].latching && (i.active || !i.acknowledged));
  }

  /** Remove latched alarms that are cleared and acknowledged. Returns the removed IDs. */
  reset(): AlarmId[] {
    const removed: AlarmId[] = [];
    for (const inst of [...this.instances.values()]) {
      if (ALARMS[inst.id].latching && !inst.active && inst.acknowledged) {
        this.instances.delete(inst.id);
        removed.push(inst.id);
        this.transitions.push({ id: inst.id, kind: 'REMOVED', detail: inst.detail });
      }
    }
    return removed;
  }

  has(id: AlarmId): boolean {
    return this.instances.has(id);
  }

  get(id: AlarmId): AlarmInstance | undefined {
    return this.instances.get(id);
  }

  /** Any alarm that trips the machine is currently present (active or latched). */
  hasTrippingAlarm(): boolean {
    for (const inst of this.instances.values()) if (ALARMS[inst.id].tripsMachine) return true;
    return false;
  }

  newlyRaisedTripping(): AlarmTransition | undefined {
    return this.transitions.find((t) => t.kind === 'RAISED' && ALARMS[t.id].tripsMachine);
  }

  hasUnacknowledged(minRank = SEVERITY_RANK.MEDIUM): boolean {
    for (const inst of this.instances.values()) {
      if (!inst.acknowledged && SEVERITY_RANK[ALARMS[inst.id].severity] <= minRank) return true;
    }
    return false;
  }

  hasPresent(minRank: number): boolean {
    for (const inst of this.instances.values()) {
      if (SEVERITY_RANK[ALARMS[inst.id].severity] <= minRank) return true;
    }
    return false;
  }

  list(): AlarmInstance[] {
    return [...this.instances.values()]
      .map((i) => ({ ...i }))
      .sort((a, b) => SEVERITY_RANK[ALARMS[a.id].severity] - SEVERITY_RANK[ALARMS[b.id].severity] || b.raisedAtMs - a.raisedAtMs);
  }

  drainTransitions(): AlarmTransition[] {
    const t = this.transitions;
    this.transitions = [];
    return t;
  }

  private removeNonLatchingNormals(): void {
    for (const inst of [...this.instances.values()]) {
      if (!ALARMS[inst.id].latching && !inst.active && inst.acknowledged) {
        this.instances.delete(inst.id);
        this.transitions.push({ id: inst.id, kind: 'REMOVED', detail: inst.detail });
      }
    }
  }
}
