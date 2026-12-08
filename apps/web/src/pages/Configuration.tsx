import { useRef, useState } from 'react';
import { Download, Upload } from 'lucide-react';
import { LIMITS, csvEscape, type CommandBody, type CommandResult, type LaneFullRule } from '@autoline/contracts';
import { SCENARIOS } from '@autoline/simulation';
import { runtime } from '../runtime/runtime.ts';
import { setPref, type Prefs } from '../runtime/prefs.ts';
import { useUi } from '../runtime/hooks.ts';
import { Btn, Plate, download, fmtTime } from '../ui/kit.tsx';

type Key = 'speed' | 'target' | 'feed' | 'capA' | 'capB';

const PARAMS: Array<{ key: Key; label: string; unit: string; min: number; max: number; step: number; hint: string }> = [
  { key: 'speed', label: 'Belt speed setpoint', unit: 'm/s', min: LIMITS.speed.min, max: LIMITS.speed.max, step: 0.01, hint: 'Changes ramp in at the VFD acceleration limit. Allowed while running.' },
  { key: 'target', label: 'Batch target', unit: 'units', min: LIMITS.targetCount.min, max: LIMITS.targetCount.max, step: 1, hint: '0 = unlimited. When reached the line runs out and stops (BATCH_COMPLETE).' },
  { key: 'feed', label: 'Feed interval', unit: 'ms', min: LIMITS.feedIntervalMs.min, max: LIMITS.feedIntervalMs.max, step: 50, hint: 'Time between feeder releases while enabled.' },
  { key: 'capA', label: 'Bin A capacity', unit: 'units', min: LIMITS.laneCapacity.min, max: LIMITS.laneCapacity.max, step: 1, hint: 'Level switch DI_LaneA_Full makes at this count.' },
  { key: 'capB', label: 'Bin B capacity', unit: 'units', min: LIMITS.laneCapacity.min, max: LIMITS.laneCapacity.max, step: 1, hint: 'Level switch DI_LaneB_Full makes at this count.' },
];

function toCommand(key: Key, value: number): CommandBody {
  switch (key) {
    case 'speed':
      return { type: 'SET_SPEED', value };
    case 'target':
      return { type: 'SET_TARGET', value };
    case 'feed':
      return { type: 'SET_FEED_INTERVAL', value };
    case 'capA':
      return { type: 'SET_LANE_CAPACITY', lane: 'A', value };
    case 'capB':
      return { type: 'SET_LANE_CAPACITY', lane: 'B', value };
  }
}

export function Configuration({ prefs }: { prefs: Prefs }) {
  const { snap: s, scenario, replayOf } = useUi();
  const current: Record<Key, number> = {
    speed: s.config.speedSetpoint,
    target: s.config.targetCount,
    feed: s.config.feedIntervalMs,
    capA: s.config.laneCapacityA,
    capB: s.config.laneCapacityB,
  };
  const [draft, setDraft] = useState<Partial<Record<Key, string>>>({});
  const [results, setResults] = useState<CommandResult[]>([]);
  const [loadMsg, setLoadMsg] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);

  const pending = PARAMS.filter((p) => draft[p.key] !== undefined && draft[p.key] !== '' && Number(draft[p.key]) !== current[p.key]);

  const apply = () => {
    const rs = pending.map((p) => runtime.send(toCommand(p.key, Number(draft[p.key]))));
    setResults(rs);
    setDraft({});
  };

  const exportTrace = (fmt: 'json' | 'csv') => {
    const t = runtime.exportTrace();
    const stamp = `seed${t.seed}_t${t.ticks}`;
    if (fmt === 'json') download(`autoline360_trace_${stamp}.json`, JSON.stringify(t, null, 1), 'application/json');
    else {
      const rows = ['seq,tick,t_ms,kind,message', ...t.events.map((e) => [e.seq, e.tick, e.tMs, e.kind, csvEscape(e.message)].join(','))];
      download(`autoline360_events_${stamp}.csv`, rows.join('\n') + '\n', 'text/csv');
    }
  };

  const onFile = async (f: File | undefined) => {
    if (!f) return;
    if (f.size > 50_000_000) {
      setLoadMsg('File too large (over 50 MB).');
      return;
    }
    try {
      const json: unknown = JSON.parse(await f.text());
      const r = runtime.loadTrace(json, f.name);
      setLoadMsg(r.ok ? `Replayed ${f.name}. Simulation paused at the end of the trace. Resume from the Overview.` : `Could not load: ${r.error}`);
    } catch {
      setLoadMsg('Could not load: file is not valid JSON.');
    }
    if (file.current) file.current.value = '';
  };

  return (
    <div className="page">
      <div className="page-head">
        <h1>Configuration</h1>
        <p>Every change goes through the controller's validation. Out-of-range values are refused, the old value is kept, and ALM-012 is raised.</p>
      </div>
      <div className="cols" style={{ ['--n' as string]: 2 }}>
        <div>
          <Plate title="Machine parameters" flush>
            {PARAMS.map((p) => (
              <div className="inline-form" key={p.key}>
                <label htmlFor={`p-${p.key}`}>
                  {p.label}{' '}
                  <span className="mono" style={{ color: 'var(--label)', fontWeight: 400 }}>
                    now {current[p.key]} {p.unit}
                  </span>
                </label>
                <input
                  id={`p-${p.key}`}
                  type="number"
                  step={p.step}
                  value={draft[p.key] ?? String(current[p.key])}
                  onChange={(e) => setDraft((d) => ({ ...d, [p.key]: e.target.value }))}
                  data-testid={`param-${p.key}`}
                />
                <span className="mono" style={{ fontSize: 12, color: 'var(--label)' }}>
                  {p.min}–{p.max} {p.unit}
                </span>
                <span className="hint">{p.hint}</span>
              </div>
            ))}
            <div className="inline-form">
              <label htmlFor="p-rule">Lane-full rule</label>
              <select
                id="p-rule"
                value={s.config.laneFullRule}
                onChange={(e) => setResults([runtime.send({ type: 'SET_LANE_FULL_RULE', rule: e.target.value as LaneFullRule })])}
              >
                <option value="REROUTE_TO_REJECT">Reroute to reject</option>
                <option value="PAUSE">Pause line</option>
              </select>
              <span />
              <span className="hint">Applies immediately. Not permitted while RUNNING or PRECHECK.</span>
            </div>
          </Plate>
          <Plate title="Change preview" aside={<span>{pending.length} pending</span>} className="mt">
            {pending.length === 0 ? (
              <p style={{ margin: 0, color: 'var(--label)' }}>Edit a value to preview the change before it is sent.</p>
            ) : (
              <table className="grid" data-testid="audit-preview">
                <thead>
                  <tr>
                    <th>Parameter</th>
                    <th style={{ textAlign: 'right' }}>From</th>
                    <th style={{ textAlign: 'right' }}>To</th>
                    <th>Check</th>
                  </tr>
                </thead>
                <tbody>
                  {pending.map((p) => {
                    const v = Number(draft[p.key]);
                    const ok = Number.isFinite(v) && v >= p.min && v <= p.max;
                    return (
                      <tr key={p.key}>
                        <td>{p.label}</td>
                        <td className="num">{current[p.key]}</td>
                        <td className="num">{draft[p.key]}</td>
                        <td style={{ color: ok ? 'var(--run)' : 'var(--fault)', fontWeight: 600 }}>{ok ? 'in range' : 'out of range: will be refused'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
            <div className="btn-row" style={{ marginTop: 10 }}>
              <Btn label="Apply changes" variant="primary" onClick={apply} disabledReason={pending.length ? null : 'no pending changes'} testId="apply-config" />
              <Btn label="Discard" onClick={() => setDraft({})} disabledReason={pending.length ? null : 'nothing to discard'} />
            </div>
            {results.map((r) => (
              <div key={r.commandId} className={`reason ${r.accepted ? 'ok' : 'err'}`} data-testid="config-result">
                <b>{r.type}</b> {r.accepted ? 'accepted' : 'refused'}
                {r.reason ? `: ${r.reason}` : ''}
              </div>
            ))}
          </Plate>
        </div>
        <div>
          <Plate title="Scenario" aside={<span className="mono">seed {s.seed}</span>}>
            <p style={{ marginTop: 0, fontSize: 13 }}>
              Loaded: <b>{scenario.name}</b>. {scenario.description}
            </p>
            {replayOf ? <p className="note">{replayOf}</p> : null}
            <table className="grid">
              <tbody>
                {SCENARIOS.map((sc) => (
                  <tr key={sc.id}>
                    <td>
                      <b>{sc.name}</b>
                      <div style={{ fontSize: 12, color: 'var(--label)' }}>{sc.description}</div>
                    </td>
                    <td className="num">seed {sc.seed}</td>
                    <td>
                      <Btn size="sm" label={scenario.id === sc.id ? 'Reload' : 'Load'} onClick={() => runtime.loadScenario(sc.id)} testId={`load-${sc.id}`} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p style={{ fontSize: 12, color: 'var(--label)', marginBottom: 0 }}>
              Loading a scenario starts a new simulated session in IDLE. Nothing persists across page reloads, so a reload never implies the machine kept running.
            </p>
          </Plate>
          <Plate title="Trace" aside={<span className="mono">{fmtTime(s.simulationTimeMs)}</span>} className="mt">
            <p style={{ marginTop: 0, fontSize: 13 }}>
              The trace records the seed, configuration and every command with its tick. Replaying it rebuilds the identical session (FR-016).
            </p>
            <div className="btn-row">
              <Btn label="Save trace (JSON)" icon={<Download size={13} aria-hidden />} onClick={() => exportTrace('json')} testId="save-trace" />
              <Btn label="Events (CSV)" icon={<Download size={13} aria-hidden />} onClick={() => exportTrace('csv')} />
              <Btn label="Load and replay" icon={<Upload size={13} aria-hidden />} onClick={() => file.current?.click()} />
              <input ref={file} type="file" accept="application/json,.json" hidden onChange={(e) => void onFile(e.target.files?.[0])} aria-label="Trace file" />
            </div>
            {loadMsg ? <div className="reason">{loadMsg}</div> : null}
          </Plate>
          <Plate title="Display and access" className="mt">
            <div style={{ display: 'grid', gap: 8 }}>
              <label className="check">
                <input type="checkbox" checked={prefs.reducedMotion} onChange={(e) => setPref('reducedMotion', e.target.checked)} /> Reduced motion (no camera flights or drawer animation; mechanics unchanged)
              </label>
              <label className="check">
                <input type="checkbox" checked={prefs.testMode} onChange={(e) => setPref('testMode', e.target.checked)} data-testid="pref-testmode" /> Test mode (shows the fault-injection panel)
              </label>
              <label className="check">
                <input type="checkbox" checked={prefs.dockOpen} onChange={(e) => setPref('dockOpen', e.target.checked)} /> Show event dock
              </label>
            </div>
          </Plate>
        </div>
      </div>
    </div>
  );
}
