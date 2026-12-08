import { useMemo, useState } from 'react';
import { BellOff, CircleCheck, CircleX, ClipboardList, LogIn, OctagonX, Pause, Play, RotateCcw, Square, Eraser } from 'lucide-react';
import { ALARMS, HEAD_LIST, tagN, type IoTag, type SimSnapshot, type TraceEvent, type TraceKind } from '@autoline/contracts';
import { runtime } from '../runtime/runtime.ts';
import { openLogin } from '../runtime/dialogs.ts';
import { Bool, Btn, Field, Fields, ModeMark, Plate, Sev, StateMark, fmtTime, fmtVal, pct } from '../ui/kit.tsx';

/** UI hints only. The controller is authoritative and re-checks every command. */
export function startBlocker(s: SimSnapshot): string | null {
  if (!s.gmp.session) return 'log in first';
  if (s.state !== 'IDLE') return s.state === 'STOPPED' || s.state === 'COMPLETE' ? 'press RESET first' : `machine is ${s.state}`;
  if (s.mode !== 'PRODUCTION') return 'MAINTENANCE mode selected';
  if (!s.batch) return 'no batch loaded: create one on the Batch page';
  if (s.lineClearancePending) return 'line clearance not confirmed';
  const missing = Object.entries(s.permissives)
    .filter(([, v]) => !v)
    .map(([k]) => PERMISSIVE_LABEL[k] ?? k);
  return missing.length ? `not ready: ${missing.join(', ')}` : null;
}

export function resetBlocker(s: SimSnapshot): string | null {
  if (!s.gmp.session) return 'log in first';
  if (s.state === 'ABORTED') {
    const b = s.alarms.filter((a) => ALARMS[a.id].action === 'ABORT' && (a.active || !a.acknowledged));
    return b.length ? b.map((a) => `${a.id} ${a.active ? 'still active' : 'not acknowledged'}`).join('; ') : null;
  }
  if (s.state !== 'STOPPED' && s.state !== 'COMPLETE') return `RESET needs STOPPED or COMPLETE (now ${s.state})`;
  if (s.lineClearancePending) return 'confirm line clearance first';
  const b = s.alarms.filter((a) => ALARMS[a.id].latching && (a.active || !a.acknowledged));
  return b.length ? b.map((a) => `${a.id} ${a.active ? 'still active' : 'not acknowledged'}`).join('; ') : null;
}

export const PERMISSIVE_LABEL: Record<string, string> = {
  eStop: 'E-stop healthy',
  doors: 'Guard doors closed',
  air: 'Air pressure',
  indexServo: 'Index servo ready',
  pumps: 'Dosing pumps ready',
  vision: 'Vision ready',
  tank: 'Tank above low-low',
  noAbortAlarm: 'No abort alarm',
  noHoldAlarm: 'No hold alarm',
  lineClear: 'Line clearance done',
  batchLoaded: 'Batch loaded',
  hmiSession: 'Operator logged in',
  production: 'Production mode',
};

function stateHint(s: SimSnapshot): string {
  switch (s.state) {
    case 'STOPPED':
      return s.lineClearancePending ? 'Line clearance required: remove every bottle, then confirm.' : 'Press RESET to home the machine.';
    case 'RESETTING':
      return 'Homing: index in position, nozzles and capper up, pushers home.';
    case 'IDLE':
      return startBlocker(s) ? `Not ready: ${startBlocker(s)}.` : 'Ready. Press START.';
    case 'STARTING':
      return 'Start-up checks (600 ms).';
    case 'EXECUTE':
      return `Producing at up to ${s.setpoints.cycleRateLimit} cycles/min (${s.setpoints.cycleRateLimit * 4} bottles/min).`;
    case 'HOLDING':
      return 'Finishing the current cycle before holding.';
    case 'HELD':
      return 'Held. Clear and acknowledge any hold alarm, then UNHOLD.';
    case 'UNHOLDING':
      return 'Resuming production.';
    case 'SUSPENDED':
      return 'Waiting for upstream or downstream. Resumes by itself.';
    case 'COMPLETING':
      return 'Batch target covered. Running out the bottles in the machine.';
    case 'COMPLETE':
      return 'Batch complete. Sign the batch record on the Batch page.';
    case 'STOPPING':
      return 'Finishing the current cycle, then stopping.';
    case 'ABORTING':
      return 'Outputs safe. Stopping all motion.';
    case 'ABORTED':
      return 'Fix the cause, acknowledge, then CLEAR.';
    case 'CLEARING':
      return 'Clearing to STOPPED.';
  }
}

export function CommandPanel({ s }: { s: SimSnapshot }) {
  const ui = runtime.ui.get();
  const r = ui.lastResult;
  const unacked = s.alarms.some((a) => !a.acknowledged);
  const inState = s.simulationTimeMs - s.stateEnteredMs;
  const estopActive = !s.inputs.DI_EStopHealthy;
  const holding = s.state === 'HELD';
  const aborted = s.state === 'ABORTED';
  const holdBlock = !s.gmp.session ? 'log in first' : holding ? null : s.state === 'EXECUTE' || s.state === 'SUSPENDED' || s.state === 'UNHOLDING' ? null : `HOLD needs EXECUTE or SUSPENDED (now ${s.state})`;
  const abortAlarm = s.alarms.find((a) => ALARMS[a.id].action === 'ABORT');
  return (
    <Plate title="Machine" aside={<ModeMark mode={s.mode} />} flush>
      <div className="state-block" aria-live="polite">
        <StateMark state={s.state} big />
        <span className="mono" style={{ justifySelf: 'end', color: 'var(--label)' }}>
          {fmtTime(inState)}
        </span>
        {abortAlarm && (aborted || s.state === 'ABORTING') ? (
          <span style={{ gridColumn: '1 / -1', color: 'var(--fault)', fontWeight: 600, fontSize: 13 }}>
            {abortAlarm.id} {ALARMS[abortAlarm.id].title}
          </span>
        ) : (
          <span style={{ gridColumn: '1 / -1', color: 'var(--label)', fontSize: 12.5 }} data-testid="state-hint">
            {stateHint(s)}
          </span>
        )}
      </div>
      <div className="plate-body">
        {!s.gmp.session ? (
          <div className="reason err" style={{ marginBottom: 8 }}>
            <LogIn size={13} aria-hidden /> No operator logged in. STOP still works.{' '}
            <button type="button" className="btn sm" onClick={openLogin} data-testid="rail-login">
              Log in
            </button>
          </div>
        ) : null}
        <div className="cmd-grid">
          <Btn label="Start" variant="start" size="big" icon={<Play size={17} aria-hidden />} onClick={() => runtime.send({ type: 'START' })} disabledReason={startBlocker(s)} testId="cmd-start" keyHint="F2" />
          <Btn label="Stop" variant="stop" size="big" icon={<Square size={15} aria-hidden />} onClick={() => runtime.send({ type: 'STOP' })} testId="cmd-stop" keyHint="F3" />
          <div className="cmd-sep" />
          <Btn
            label={holding ? 'Unhold' : 'Hold'}
            icon={holding ? <Play size={15} aria-hidden /> : <Pause size={15} aria-hidden />}
            onClick={() => runtime.send({ type: holding ? 'UNHOLD' : 'HOLD' })}
            disabledReason={holdBlock}
            testId="cmd-hold"
          />
          <Btn label="Acknowledge" icon={<BellOff size={15} aria-hidden />} onClick={() => runtime.send({ type: 'ACKNOWLEDGE_ALARM' })} disabledReason={!s.gmp.session ? 'log in first' : unacked ? null : 'no unacknowledged alarms'} testId="cmd-ack" keyHint="F4" />
          <Btn
            label={aborted ? 'Clear' : 'Reset'}
            icon={aborted ? <Eraser size={15} aria-hidden /> : <RotateCcw size={15} aria-hidden />}
            onClick={() => runtime.send({ type: aborted ? 'CLEAR' : 'RESET' })}
            disabledReason={resetBlocker(s)}
            testId="cmd-reset"
            keyHint="F5"
            className="full"
          />
          {s.lineClearancePending && (s.state === 'STOPPED' || aborted) ? <LineClearance s={s} /> : null}
          <div className="cmd-sep" />
          <Btn
            label={estopActive ? 'Release sim E-stop' : 'Sim E-stop'}
            variant={estopActive ? '' : 'estop'}
            icon={<OctagonX size={15} aria-hidden />}
            className="full"
            onClick={() => runtime.send(estopActive ? { type: 'CLEAR_FAULT', fault: 'ESTOP' } : { type: 'INJECT_FAULT', fault: 'ESTOP' })}
            testId="cmd-estop"
          />
        </div>
        <p style={{ fontSize: 11.5, color: 'var(--label)', margin: '6px 0 0' }}>Simulated E-stop status only. Not safety-rated. The safety function belongs to a separate safety system.</p>
        {r ? (
          <div className={`reason ${r.accepted ? 'ok' : 'err'}`} role="status" data-testid="cmd-result">
            {r.accepted ? <CircleCheck size={13} aria-hidden /> : <CircleX size={13} aria-hidden />} <b>{r.type}</b> {r.accepted ? 'accepted' : 'rejected'}
            {r.reason ? `: ${r.reason}` : ''}
          </div>
        ) : null}
      </div>
    </Plate>
  );
}

function LineClearance({ s }: { s: SimSnapshot }) {
  const occupied = s.plant.bottlesInMachine;
  return (
    <div className="full" style={{ display: 'grid', gap: 6, gridColumn: '1 / -1' }} data-testid="line-clearance">
      <Btn label={`Remove bottles (${occupied})`} size="sm" onClick={() => runtime.send({ type: 'REMOVE_BOTTLES' })} disabledReason={occupied === 0 ? 'machine already empty' : null} testId="remove-bottles" />
      <Btn
        label="Confirm line clearance"
        size="sm"
        variant="primary"
        onClick={() => runtime.send({ type: 'CONFIRM_LINE_CLEARANCE' })}
        disabledReason={!s.gmp.session ? 'log in first' : occupied > 0 ? 'bottles still in the machine' : null}
        testId="confirm-clearance"
      />
    </div>
  );
}

export function PermissivesPanel({ s }: { s: SimSnapshot }) {
  const entries = Object.entries(s.permissives);
  const bad = entries.filter(([, v]) => !v).length;
  return (
    <Plate title="Permissives" aside={bad ? <span style={{ color: 'var(--fault)', fontWeight: 600 }}>{bad} missing</span> : <span>all healthy</span>} flush>
      <ul className="perm-list">
        {entries.map(([k, v]) => (
          <li key={k} className={v ? '' : 'bad'}>
            {v ? <CircleCheck size={13} color="var(--run)" aria-hidden /> : <CircleX size={13} aria-hidden />}
            {PERMISSIVE_LABEL[k] ?? k}
            <span className="sr-only">{v ? 'healthy' : 'not healthy'}</span>
          </li>
        ))}
      </ul>
    </Plate>
  );
}

export function outputRate(s: SimSnapshot): number {
  const run = s.oee.runMs;
  return run > 5000 ? ((s.counters.good + s.counters.rejected) / run) * 60_000 : 0;
}

export function BatchPanel({ s, onOpenBatch }: { s: SimSnapshot; onOpenBatch?: () => void }) {
  const b = s.gmp.batch;
  const k = s.counters;
  const t = b?.target ?? 0;
  const live = b?.status === 'IN_PROGRESS';
  const good = live ? k.good : (b?.counters.good ?? 0);
  return (
    <Plate
      title="Batch"
      aside={
        onOpenBatch ? (
          <button className="btn sm ghost" type="button" onClick={onOpenBatch}>
            <ClipboardList size={13} aria-hidden /> Batch record
          </button>
        ) : undefined
      }
      flush
    >
      {!b ? (
        <div className="empty">
          <strong>No batch</strong>
          Create a batch to select a recipe and enable START.
        </div>
      ) : (
        <>
          <div className="plate-body" style={{ paddingBottom: 0 }}>
            <div className="batch-id">
              <b className="mono" data-testid="batch-no">
                {b.batchNo}
              </b>
              <span className={`state ${b.status === 'IN_PROGRESS' ? 't-run' : b.status === 'RELEASED' ? 't-idle' : 't-warn'}`} data-testid="batch-status">
                {b.status.replace('_', ' ')}
              </span>
            </div>
            <div style={{ fontSize: 12.5, color: 'var(--ink-2)' }}>
              {b.recipeId} · {b.product} · {b.presentation}
            </div>
          </div>
          <Fields cols={3}>
            <Field k="Good" v={<span data-testid="count-good">{good}</span>} big />
            <Field k="Rejected" v={<span data-testid="count-rej">{live ? k.rejected : b.counters.rejected}</span>} big />
            <Field k="In machine" v={live ? s.plant.bottlesInMachine : 0} big />
            <Field k="Rate" v={outputRate(s).toFixed(0)} u="/min" />
            <Field k="Yield" v={good + k.rejected > 0 ? pct(good / (good + (live ? k.rejected : b.counters.rejected))) : '—'} />
            <Field k="OEE" v={live ? pct(s.oee.oee) : pct(b.oee.oee)} />
          </Fields>
          <div className="plate-body" style={{ paddingTop: 8 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: 'var(--label)', marginBottom: 4 }}>
              <span>Target</span>
              <span className="mono">{t > 0 ? `${good} / ${t}` : `${good} · no target`}</span>
            </div>
            <div className="bar" role="progressbar" aria-valuemin={0} aria-valuemax={t || 1} aria-valuenow={Math.min(good, t || 0)} aria-label="Batch progress">
              <i style={{ width: t > 0 ? `${Math.min(100, (good / t) * 100)}%` : '0%' }} />
            </div>
          </div>
        </>
      )}
    </Plate>
  );
}

export function ActiveAlarms({ s, compact, onOpen }: { s: SimSnapshot; compact?: boolean; onOpen?: () => void }) {
  return (
    <Plate
      title="Active alarms"
      aside={
        <>
          <span className="mono">{s.alarms.length}</span>
          {onOpen ? (
            <button className="btn sm ghost" type="button" onClick={onOpen}>
              Alarm centre
            </button>
          ) : null}
        </>
      }
      flush
    >
      {s.alarms.length === 0 ? (
        <div className="empty">
          <strong>No alarms</strong>
          All monitored conditions normal.
        </div>
      ) : (
        <div data-testid="alarm-list">
          {s.alarms.slice(0, compact ? 4 : 50).map((a) => {
            const d = ALARMS[a.id];
            return (
              <div key={a.id} className={`alarm-row${a.acknowledged ? '' : ' unack'}`}>
                <Sev sev={d.severity} />
                <span className="title">
                  <span className="id">{a.id}</span> {d.title}
                </span>
                <span className="mono" style={{ fontSize: 11, color: 'var(--label)' }}>
                  {fmtTime(a.raisedAtMs)}
                </span>
                <span className="meta">
                  {a.active ? 'ACTIVE' : 'CLEARED'} · {a.acknowledged ? 'ACKED' : 'UNACKED'} · {d.action === 'NONE' ? 'info' : d.action.toLowerCase()} · {a.detail}
                </span>
              </div>
            );
          })}
          {compact && s.alarms.length > 4 ? (
            <div className="empty" style={{ padding: 8 }}>
              +{s.alarms.length - 4} more in the Alarm centre
            </div>
          ) : null}
        </div>
      )}
    </Plate>
  );
}

const KIND_FILTERS: Array<{ id: string; label: string; kinds: TraceKind[] | null }> = [
  { id: 'all', label: 'All', kinds: null },
  { id: 'ops', label: 'State + alarms', kinds: ['STATE', 'ALARM', 'ACK', 'REJECTED', 'MODE', 'FAULT'] },
  { id: 'prod', label: 'Production', kinds: ['CYCLE', 'COUNT', 'REJECT', 'WEIGHT', 'BATCH', 'PLANT'] },
  { id: 'cmd', label: 'Commands', kinds: ['COMMAND', 'CONFIG', 'REJECTED', 'GMP'] },
];

export function EventTrace({ events, height }: { events: TraceEvent[]; height?: number }) {
  const [filter, setFilter] = useState('all');
  const [frozenAt, setFrozenAt] = useState<number | null>(null);
  const follow = frozenAt === null;
  const rows = useMemo(() => {
    const f = KIND_FILTERS.find((x) => x.id === filter)?.kinds;
    const base = frozenAt === null ? events : events.filter((e) => e.seq <= frozenAt);
    const xs = f ? base.filter((e) => f.includes(e.kind)) : base;
    return xs.slice(-200).reverse();
  }, [events, filter, frozenAt]);
  const setFollow = (on: boolean) => setFrozenAt(on ? null : (events.at(-1)?.seq ?? 0));
  return (
    <>
      <header className="plate-head">
        <h2>Event trace</h2>
        <div className="aside">
          <div className="seg" role="group" aria-label="Filter events">
            {KIND_FILTERS.map((k) => (
              <button key={k.id} type="button" aria-pressed={filter === k.id} onClick={() => setFilter(k.id)}>
                {k.label}
              </button>
            ))}
          </div>
          <label className="check">
            <input type="checkbox" checked={follow} onChange={(e) => setFollow(e.target.checked)} /> Follow
          </label>
        </div>
      </header>
      <div className="dock-scroll" style={height ? { maxHeight: height } : undefined} role="log" aria-label="Event trace, newest first">
        {rows.length === 0 ? (
          <div className="empty">No events for this filter yet.</div>
        ) : (
          rows.map((e) => (
            <div key={e.seq} className="trace-row">
              <span className="t">{fmtTime(e.tMs)}</span>
              <span className={`k k-${e.kind}`}>{e.kind}</span>
              <span>{e.message}</span>
            </div>
          ))
        )}
      </div>
    </>
  );
}

const QUICK: IoTag[] = [
  'DI_IndexInPosition',
  'DO_IndexStart',
  'DI_NozzleBeamDown',
  'DO_NozzleDive',
  'DI_CapperDown',
  'DO_CapperSpin',
  ...HEAD_LIST.map((h) => tagN('DI_BottlePresent', h)),
  ...HEAD_LIST.map((h) => tagN('AI_Gross', h)),
  'DI_RejectConfirm',
  'DI_OutfeedCount',
  'AI_TankLevel',
  'DO_TankInletValve',
];

export function IoQuick({ s }: { s: SimSnapshot }) {
  return (
    <>
      <header className="plate-head">
        <h2>I/O monitor</h2>
        <span className="aside mono">step {s.step}</span>
      </header>
      <div className="dock-scroll">
        <div className="io-quick">
          {QUICK.map((tag) => {
            const v = tag in s.inputs ? s.inputs[tag as keyof typeof s.inputs] : s.outputs[tag as keyof typeof s.outputs];
            return (
              <div key={tag}>
                <span className="tag">{tag}</span>
                {typeof v === 'boolean' ? <Bool v={v} /> : <span className="mono">{fmtVal(v, 2)}</span>}
              </div>
            );
          })}
        </div>
      </div>
    </>
  );
}
