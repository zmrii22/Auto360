/**
 * "What to do now": plain-language, step-by-step operator guidance.
 *
 * Built only from the controller snapshot and the alarm catalogue. It never
 * decides anything for the machine: every action button sends an ordinary
 * command, which the controller checks again.
 */
import type { ReactNode } from 'react';
import { ArrowRight, CircleCheck } from 'lucide-react';
import { ALARMS, type AlarmInstance, type PackMLState, type SimSnapshot } from '@autoline/contracts';
import { runtime } from '../runtime/runtime.ts';
import { openLogin } from '../runtime/dialogs.ts';
import { Btn, Plate } from '../ui/kit.tsx';
import { resetBlocker, startBlocker } from './panels.tsx';

/** What each state means, in words an operator uses on the floor. */
export const PLAIN_STATE: Record<PackMLState, { title: string; line: string }> = {
  STOPPED: { title: 'Stopped', line: 'The machine is stopped. Nothing moves.' },
  RESETTING: { title: 'Homing', line: 'The machine is moving to its start position. Wait.' },
  IDLE: { title: 'Ready to start', line: 'Homed and waiting for START.' },
  STARTING: { title: 'Starting', line: 'Final checks before production. Wait.' },
  EXECUTE: { title: 'Running', line: 'Filling and capping bottles.' },
  HOLDING: { title: 'Pausing', line: 'Finishing the bottles in progress, then pausing.' },
  HELD: { title: 'Paused (hold)', line: 'Paused so someone can check a problem. Bottles stay in place.' },
  UNHOLDING: { title: 'Resuming', line: 'Restarting production. Wait.' },
  SUSPENDED: { title: 'Waiting for supply', line: 'Paused because the line before or after is not ready. Restarts by itself.' },
  COMPLETING: { title: 'Finishing the batch', line: 'Target reached. Emptying the machine.' },
  COMPLETE: { title: 'Batch finished', line: 'All bottles are out. The batch record needs signatures.' },
  STOPPING: { title: 'Stopping', line: 'Finishing the current cycle, then stopping.' },
  ABORTING: { title: 'Fault stop', line: 'A fault stopped the machine. All motion is off.' },
  ABORTED: { title: 'Stopped by a fault', line: 'A fault stopped the machine. Follow the steps to recover.' },
  CLEARING: { title: 'Clearing the fault', line: 'Wait.' },
};

export interface GuideAction {
  label: string;
  run: () => void;
  blocked?: string | null;
}

export interface GuideStep {
  text: string;
  detail?: string;
  done: boolean;
  action?: GuideAction;
}

export interface Guide {
  steps: GuideStep[];
  /** Shown when there are no steps (normal running). */
  note?: string;
}

const go = (page: string) => () => {
  window.location.hash = `/${page}`;
};
const send = (type: 'START' | 'STOP' | 'HOLD' | 'UNHOLD' | 'RESET' | 'CLEAR' | 'ACKNOWLEDGE_ALARM' | 'CONFIRM_LINE_CLEARANCE' | 'REMOVE_BOTTLES') => () => {
  runtime.send({ type });
};

const PERMISSIVE_FIX: Record<string, string> = {
  eStop: 'Release the E-stop once the machine is safe',
  doors: 'Close every guard door',
  air: 'Restore the compressed-air supply',
  indexServo: 'Reset the index servo drive',
  pumps: 'Make the dosing pumps ready',
  vision: 'Restore the vision system',
  tank: 'Wait for the product tank to refill',
};

function loginStep(s: SimSnapshot): GuideStep {
  return {
    text: s.gmp.session ? `Logged in as ${s.gmp.session.username}` : 'Log in with your operator account',
    done: Boolean(s.gmp.session),
    action: { label: 'Log in', run: openLogin },
  };
}

function ackStep(alarms: AlarmInstance[], s: SimSnapshot): GuideStep {
  return {
    text: 'Acknowledge the alarm',
    detail: 'Confirms you have seen it. It does not fix anything by itself.',
    done: alarms.every((a) => a.acknowledged),
    action: { label: 'Acknowledge', run: send('ACKNOWLEDGE_ALARM'), blocked: s.gmp.session ? null : 'log in first' },
  };
}

function fixStep(a: AlarmInstance): GuideStep {
  const d = ALARMS[a.id];
  return {
    text: `Fix the cause: ${d.title.toLowerCase()}`,
    detail: `${d.operatorAction} (${a.id})`,
    done: !a.active,
  };
}

function clearanceSteps(s: SimSnapshot): GuideStep[] {
  const n = s.plant.bottlesInMachine;
  return [
    {
      text: 'Remove every bottle from the machine',
      detail: 'They may be wrongly filled or capped. They are counted as "cleared", not as good.',
      done: n === 0,
      action: { label: `Remove bottles (${n})`, run: send('REMOVE_BOTTLES') },
    },
    {
      text: 'Confirm line clearance',
      detail: 'The sensors must show the machine empty.',
      done: !s.lineClearancePending,
      action: { label: 'Confirm clearance', run: send('CONFIRM_LINE_CLEARANCE'), blocked: !s.gmp.session ? 'log in first' : n > 0 ? 'bottles still in the machine' : null },
    },
  ];
}

function resetStartSteps(s: SimSnapshot): GuideStep[] {
  const steps: GuideStep[] = [];
  if (s.mode !== 'PRODUCTION') steps.push({ text: 'Select PRODUCTION mode', detail: 'The machine is in MAINTENANCE mode. Change it on the Maintenance page.', done: false, action: { label: 'Open Maintenance', run: go('maintenance') } });
  steps.push({
    text: 'Press RESET',
    detail: 'The machine moves to its start position. It does not start.',
    done: s.state === 'IDLE',
    action: { label: 'Reset', run: send('RESET'), blocked: resetBlocker(s) },
  });
  steps.push({ text: 'Press START', done: false, action: { label: 'Start', run: send('START'), blocked: startBlocker(s) } });
  return steps;
}

/** Steps for the current situation. The first step that is not done is the one to do now. */
export function guide(s: SimSnapshot): Guide {
  const of = (action: 'ABORT' | 'HOLD' | 'SUSPEND') => s.alarms.filter((a) => ALARMS[a.id].action === action);
  switch (s.state) {
    case 'ABORTED': {
      const al = of('ABORT');
      return {
        steps: [
          ...al.map(fixStep),
          ...(al.length ? [ackStep(al, s)] : []),
          { text: 'Press CLEAR', detail: 'The machine goes to STOPPED.', done: false, action: { label: 'Clear', run: send('CLEAR'), blocked: resetBlocker(s) } },
          ...(s.lineClearancePending ? clearanceSteps(s) : []),
        ],
      };
    }
    case 'STOPPED': {
      const steps: GuideStep[] = [loginStep(s)];
      if (s.lineClearancePending) steps.push(...clearanceSteps(s));
      steps.push({ text: s.batch ? `Batch ${s.batch.batchNo} loaded` : 'Create a batch (number, product, quantity)', done: Boolean(s.batch), action: { label: 'Open Batch', run: go('batch') } });
      const latched = s.alarms.filter((a) => ALARMS[a.id].latching);
      if (latched.length) steps.push(...latched.filter((a) => a.active).map(fixStep), ackStep(latched, s));
      steps.push(...resetStartSteps(s));
      return { steps };
    }
    case 'IDLE': {
      const steps: GuideStep[] = [loginStep(s), { text: s.batch ? `Batch ${s.batch.batchNo} loaded` : 'Create a batch', done: Boolean(s.batch), action: { label: 'Open Batch', run: go('batch') } }];
      for (const [k, fix] of Object.entries(PERMISSIVE_FIX)) if (s.permissives[k] === false) steps.push({ text: fix, done: false });
      steps.push(...resetStartSteps(s));
      return { steps };
    }
    case 'SUSPENDED': {
      const al = of('SUSPEND').filter((a) => a.active);
      return {
        steps: [...al.map((a) => ({ text: ALARMS[a.id].title, detail: ALARMS[a.id].operatorAction, done: false })), { text: 'The line restarts by itself 1 second after the problem is fixed', done: false }],
      };
    }
    case 'HELD': {
      const al = of('HOLD');
      return {
        steps: [
          ...al.map(fixStep),
          ...(al.length ? [ackStep(al, s)] : []),
          { text: 'Press UNHOLD to continue', done: false, action: { label: 'Unhold', run: send('UNHOLD'), blocked: s.gmp.session ? null : 'log in first' } },
        ],
      };
    }
    case 'COMPLETE': {
      const b = s.gmp.batch;
      const signed = b?.status === 'CLOSED' || b?.status === 'RELEASED';
      return {
        steps: [
          { text: 'Sign the batch record as PERFORMED', detail: 'Operator or supervisor, on the Batch page.', done: signed, action: { label: 'Open Batch', run: go('batch') } },
          { text: 'A supervisor (a different person) signs RELEASED', done: b?.status === 'RELEASED', action: { label: 'Open Batch', run: go('batch') } },
          { text: 'For the next batch: create it, then RESET', done: false, action: { label: 'Open Batch', run: go('batch') } },
        ],
      };
    }
    case 'EXECUTE':
      return { steps: [], note: 'Normal production. Watch the alarms. HOLD pauses after this cycle; STOP stops after this cycle.' };
    default:
      return { steps: [{ text: `${PLAIN_STATE[s.state].line}`, done: false }] };
  }
}

export function GuidancePanel({ s, big }: { s: SimSnapshot; big?: boolean }) {
  const g = guide(s);
  const current = g.steps.findIndex((x) => !x.done);
  let body: ReactNode;
  if (g.steps.length === 0) body = <p className="guide-note">{g.note}</p>;
  else
    body = (
      <ol className="guide-steps">
        {g.steps.map((st, i) => {
          const isNow = i === current;
          return (
            <li key={i} className={st.done ? 'done' : isNow ? 'now' : ''} aria-current={isNow ? 'step' : undefined} data-testid={`guide-step-${i + 1}`}>
              <span className="mark" aria-hidden>
                {st.done ? <CircleCheck size={big ? 18 : 15} /> : isNow ? <ArrowRight size={big ? 18 : 15} /> : i + 1}
              </span>
              <span className="txt">
                <span className="sr-only">{st.done ? 'Done: ' : isNow ? 'Do now: ' : 'Then: '}</span>
                {st.text}
                {st.detail && !st.done ? <small>{st.detail}</small> : null}
              </span>
              {isNow && st.action ? <Btn label={st.action.label} variant="primary" size={big ? 'big' : 'sm'} onClick={st.action.run} disabledReason={st.action.blocked ?? null} testId="guide-action" /> : null}
            </li>
          );
        })}
      </ol>
    );
  return (
    <Plate title="What to do now" aside={<span>{PLAIN_STATE[s.state].title}</span>} className={`guidance ${big ? 'big' : ''}`} flush>
      <div data-testid="guidance">{body}</div>
    </Plate>
  );
}
