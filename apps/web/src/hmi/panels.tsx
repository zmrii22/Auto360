import { useMemo, useState } from 'react';
import { BellOff, CircleCheck, CircleX, Hand, OctagonX, Play, RotateCcw, Square, Cog } from 'lucide-react';
import { ALARMS, type IoTag, type SimSnapshot, type TraceEvent, type TraceKind } from '@autoline/contracts';
import { runtime } from '../runtime/runtime.ts';
import { Bool, Btn, Field, Fields, ModeMark, Plate, Sev, StateMark, fmtTime, fmtVal } from '../ui/kit.tsx';

function startBlocker(s: SimSnapshot): string | null {
  if (s.machineState !== 'IDLE') return `machine is ${s.machineState}`;
  if (s.mode !== 'AUTO') return 'MANUAL mode selected';
  const missing = Object.entries(s.permissives)
    .filter(([, v]) => !v)
    .map(([k]) => k);
  return missing.length ? `permissives missing: ${missing.join(', ')}` : null;
}

function resetBlocker(s: SimSnapshot): string | null {
  if (s.machineState !== 'FAULT') return 'no latched fault';
  const blocking = s.alarms.filter((a) => ALARMS[a.id].latching && (a.active || !a.acknowledged));
  if (!blocking.length) return null;
  return blocking.map((a) => `${a.id} ${a.active ? 'still active' : 'not acknowledged'}`).join('; ');
}

export function CommandPanel({ s }: { s: SimSnapshot }) {
  const ui = runtime.ui.get();
  const r = ui.lastResult;
  const unacked = s.alarms.some((a) => !a.acknowledged);
  const inState = s.simulationTimeMs - s.stateEnteredMs;
  const estopActive = !s.inputs.DI_EStopHealthy;
  return (
    <Plate title="Machine" aside={<ModeMark mode={s.mode} />} flush>
      <div className="state-block" aria-live="polite">
        <StateMark state={s.machineState} big />
        <span className="mono" style={{ justifySelf: 'end', color: 'var(--label)' }}>
          {fmtTime(inState)}
        </span>
        {s.faultReason ? (
          <span style={{ gridColumn: '1 / -1', color: 'var(--fault)', fontWeight: 600, fontSize: 13 }}>{s.faultReason}</span>
        ) : (
          <span style={{ gridColumn: '1 / -1', color: 'var(--label)', fontSize: 12.5 }}>{stateHint(s)}</span>
        )}
      </div>
      <div className="plate-body">
        <div className="cmd-grid">
          <Btn label="Start" variant="start" size="big" icon={<Play size={17} aria-hidden />} onClick={() => runtime.send({ type: 'START' })} disabledReason={startBlocker(s)} testId="cmd-start" keyHint="F2" />
          <Btn label="Stop" variant="stop" size="big" icon={<Square size={15} aria-hidden />} onClick={() => runtime.send({ type: 'STOP' })} testId="cmd-stop" keyHint="F3" />
          <div className="cmd-sep" />
          <Btn label="Acknowledge" icon={<BellOff size={15} aria-hidden />} onClick={() => runtime.send({ type: 'ACKNOWLEDGE_ALARM' })} disabledReason={unacked ? null : 'no unacknowledged alarms'} testId="cmd-ack" keyHint="F4" />
          <Btn label="Reset" icon={<RotateCcw size={15} aria-hidden />} onClick={() => runtime.send({ type: 'RESET' })} disabledReason={resetBlocker(s)} testId="cmd-reset" keyHint="F5" />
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
        <p style={{ fontSize: 11.5, color: 'var(--label)', margin: '6px 0 0' }}>
          Simulated E-stop feedback only. Not safety-rated. A real machine needs hard-wired E-stop circuits.
        </p>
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

function stateHint(s: SimSnapshot): string {
  switch (s.machineState) {
    case 'IDLE':
      return s.mode === 'MANUAL' ? 'Manual mode: jog actuators on the Manual page.' : startBlocker(s) ? `Not ready: ${startBlocker(s)}` : 'Ready. Press START.';
    case 'PRECHECK':
      return 'Verifying drive, air and diverter home positions.';
    case 'RUNNING':
      return `Sorting at ${s.config.speedSetpoint.toFixed(2)} m/s.`;
    case 'STOPPING':
      return 'Feeder off. Belt decelerating to standstill.';
    case 'FAULT':
      return 'Outputs at safe defaults.';
  }
}

export function ModePanel({ s }: { s: SimSnapshot }) {
  const blocker = s.machineState !== 'IDLE' ? `mode change only in IDLE (machine is ${s.machineState})` : null;
  return (
    <div className="btn-row" role="group" aria-label="Operating mode">
      <Btn label="Auto" size="sm" variant={s.mode === 'AUTO' ? 'primary' : ''} icon={<Cog size={13} aria-hidden />} onClick={() => runtime.send({ type: 'SET_AUTO' })} disabledReason={s.mode === 'AUTO' ? 'already AUTO' : blocker} />
      <Btn label="Manual" size="sm" variant={s.mode === 'MANUAL' ? 'primary' : ''} icon={<Hand size={13} aria-hidden />} onClick={() => runtime.send({ type: 'SET_MANUAL' })} disabledReason={s.mode === 'MANUAL' ? 'already MANUAL' : blocker} testId="mode-manual" />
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
            {k}
            <span className="sr-only">{v ? 'healthy' : 'not healthy'}</span>
          </li>
        ))}
      </ul>
    </Plate>
  );
}

export function throughput(s: SimSnapshot): number {
  const done = s.counters.acceptedA + s.counters.acceptedB + s.counters.rejected;
  return s.uptimeMs > 5000 ? (done / s.uptimeMs) * 60_000 : 0;
}

export function CountersPanel({ s }: { s: SimSnapshot }) {
  const k = s.counters;
  const done = k.acceptedA + k.acceptedB + k.rejected;
  const t = s.config.targetCount;
  return (
    <Plate title="Production" aside={<span className="mono">{throughput(s).toFixed(1)} /min</span>} flush>
      <Fields cols={3}>
        <Field k="Lane A" v={<span data-testid="count-a">{k.acceptedA}</span>} big />
        <Field k="Lane B" v={<span data-testid="count-b">{k.acceptedB}</span>} big />
        <Field k="Reject" v={<span data-testid="count-rej">{k.rejected}</span>} big />
        <Field k="Entered" v={k.entered} />
        <Field k="In flight" v={s.tracking.length} />
        <Field k="Rerouted" v={k.rerouted} />
      </Fields>
      <div className="plate-body" style={{ paddingTop: 8 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: 'var(--label)', marginBottom: 4 }}>
          <span>Batch target</span>
          <span className="mono">{t > 0 ? `${done} / ${t}` : `${done} · no target`}</span>
        </div>
        <div className="bar" role="progressbar" aria-valuemin={0} aria-valuemax={t || 1} aria-valuenow={Math.min(done, t || 0)} aria-label="Batch progress">
          <i style={{ width: t > 0 ? `${Math.min(100, (done / t) * 100)}%` : '0%' }} />
        </div>
      </div>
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
                  {a.active ? 'ACTIVE' : 'CLEARED'} · {a.acknowledged ? 'ACKED' : 'UNACKED'}
                  {d.latching ? ' · latched' : ''} · {a.detail}
                </span>
              </div>
            );
          })}
          {compact && s.alarms.length > 4 ? <div className="empty" style={{ padding: 8 }}>+{s.alarms.length - 4} more in the Alarm centre</div> : null}
        </div>
      )}
    </Plate>
  );
}

const KIND_FILTERS: Array<{ id: string; label: string; kinds: TraceKind[] | null }> = [
  { id: 'all', label: 'All', kinds: null },
  { id: 'ops', label: 'State + alarms', kinds: ['STATE', 'ALARM', 'ACK', 'REJECTED', 'MODE', 'FAULT'] },
  { id: 'prod', label: 'Tracking', kinds: ['TRACK', 'COUNT', 'PLANT'] },
  { id: 'cmd', label: 'Commands', kinds: ['COMMAND', 'CONFIG', 'REJECTED'] },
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
  'DI_PE_Entry',
  'DI_PE_Classify',
  'DI_DivA_Home',
  'DI_DivA_Extended',
  'DI_DivB_Home',
  'DI_DivB_Extended',
  'DI_PE_ExitA',
  'DI_PE_ExitB',
  'DI_PE_Reject',
  'DI_DriveReady',
  'DO_ConveyorRun',
  'DO_FeederEnable',
  'DO_DivA_Extend',
  'DO_DivB_Extend',
  'AO_SpeedRef',
  'AI_ActualSpeed',
];

export function IoQuick({ s }: { s: SimSnapshot }) {
  return (
    <>
      <header className="plate-head">
        <h2>I/O monitor</h2>
        <span className="aside mono">enc {s.inputs.AI_EncoderPulses}</span>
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
