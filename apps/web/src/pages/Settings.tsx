import { useRef, useState } from 'react';
import { Download, Lock, Upload } from 'lucide-react';
import { ROLE_LABEL, SETPOINTS, SETPOINT_KEYS, csvEscape, type CommandResult, type SetpointKey } from '@autoline/contracts';
import { SCENARIOS } from '@autoline/simulation';
import { runtime } from '../runtime/runtime.ts';
import { setPref, type Prefs } from '../runtime/prefs.ts';
import { useUi } from '../runtime/hooks.ts';
import { Btn, Plate, download, fmtTime } from '../ui/kit.tsx';

function Setpoints() {
  const { snap: s } = useUi();
  const [draft, setDraft] = useState<Partial<Record<SetpointKey, string>>>({});
  const [reason, setReason] = useState('');
  const [results, setResults] = useState<CommandResult[]>([]);
  const pending = SETPOINT_KEYS.filter((k) => draft[k] !== undefined && draft[k] !== '' && Number(draft[k]) !== s.setpoints[k]);
  const role = s.gmp.session?.role;
  const blocked = !s.gmp.session ? 'log in first' : role !== 'SUPERVISOR' ? 'setpoint changes need the Supervisor role' : !pending.length ? 'no pending changes' : reason.trim().length < 5 ? 'enter a reason (5+ characters)' : null;
  const apply = () => {
    setResults(pending.map((k) => runtime.send({ type: 'SET_PARAM', key: k, value: Number(draft[k]), reason: reason.trim() })));
    setDraft({});
    setReason('');
  };
  return (
    <Plate title="Setpoints" aside={<span>Supervisor · reason required · audited</span>} flush>
      {SETPOINT_KEYS.map((k) => {
        const d = SETPOINTS[k];
        return (
          <div className="inline-form" key={k}>
            <label htmlFor={`sp-${k}`}>
              {d.label}{' '}
              <span className="mono" style={{ color: 'var(--label)', fontWeight: 400 }}>
                now {s.setpoints[k]} {d.unit}
              </span>
            </label>
            <input id={`sp-${k}`} type="number" step={d.step} value={draft[k] ?? String(s.setpoints[k])} onChange={(e) => setDraft((x) => ({ ...x, [k]: e.target.value }))} data-testid={`sp-${k}`} />
            <span className="mono" style={{ fontSize: 12, color: 'var(--label)' }}>
              {d.min}…{d.max}
            </span>
            <span className="hint">
              {d.help}
              {d.stoppedOnly ? ' Only while STOPPED, IDLE or COMPLETE.' : ' Allowed while producing.'}
            </span>
          </div>
        );
      })}
      <div className="plate-body">
        {pending.length ? (
          <table className="grid" style={{ marginBottom: 8 }} data-testid="sp-preview">
            <thead>
              <tr>
                <th>Setpoint</th>
                <th style={{ textAlign: 'right' }}>From</th>
                <th style={{ textAlign: 'right' }}>To</th>
                <th>Check</th>
              </tr>
            </thead>
            <tbody>
              {pending.map((k) => {
                const v = Number(draft[k]);
                const d = SETPOINTS[k];
                const ok = Number.isFinite(v) && v >= d.min && v <= d.max;
                return (
                  <tr key={k}>
                    <td>{d.label}</td>
                    <td className="num">{s.setpoints[k]}</td>
                    <td className="num">{draft[k]}</td>
                    <td style={{ color: ok ? 'var(--run)' : 'var(--fault)', fontWeight: 600 }}>{ok ? 'in range' : 'out of range: will be refused (ALM-020)'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : null}
        <label htmlFor="sp-reason" style={{ fontWeight: 600, display: 'block', marginBottom: 4 }}>
          Reason for change
        </label>
        <input id="sp-reason" type="text" maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Rate reduced for new bottle supplier trial" data-testid="sp-reason" />
        <div className="btn-row" style={{ marginTop: 8 }}>
          <Btn label="Apply changes" variant="primary" onClick={apply} disabledReason={blocked} testId="sp-apply" />
          <Btn label="Discard" onClick={() => setDraft({})} disabledReason={pending.length ? null : 'nothing to discard'} />
        </div>
        {results.map((r) => (
          <div key={r.commandId} className={`reason ${r.accepted ? 'ok' : 'err'}`} data-testid="sp-result">
            <b>{r.type}</b> {r.accepted ? 'accepted' : 'refused'}
            {r.reason ? `: ${r.reason}` : ''}
          </div>
        ))}
      </div>
    </Plate>
  );
}

function Users() {
  const { snap: s } = useUi();
  const admin = s.gmp.session?.role === 'ADMIN';
  return (
    <Plate title="Users" aside={<span>demo accounts</span>} flush>
      <table className="grid" data-testid="users">
        <tbody>
          {s.gmp.users.map((u) => (
            <tr key={u.username}>
              <td className="mono">{u.username}</td>
              <td>
                {u.fullName}
                <div style={{ fontSize: 11.5, color: 'var(--label)' }}>{ROLE_LABEL[u.role]}</div>
              </td>
              <td style={{ fontWeight: 600, color: u.locked ? 'var(--fault)' : 'var(--label)' }}>
                {u.locked ? (
                  <>
                    <Lock size={12} aria-hidden /> LOCKED
                  </>
                ) : u.failedAttempts ? (
                  `${u.failedAttempts} failed`
                ) : (
                  'active'
                )}
              </td>
              <td style={{ textAlign: 'right' }}>
                <Btn size="sm" label="Unlock" onClick={() => runtime.send({ type: 'UNLOCK_USER', username: u.username })} disabledReason={!u.locked ? 'not locked' : !admin ? 'needs the Administrator role' : null} testId={`unlock-${u.username}`} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Plate>
  );
}

export function SettingsPage({ prefs }: { prefs: Prefs }) {
  const { snap: s, scenario, replayOf } = useUi();
  const [loadMsg, setLoadMsg] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);

  const exportTrace = (fmt: 'json' | 'csv') => {
    const t = runtime.exportTrace();
    const stamp = `seed${t.seed}_t${t.ticks}`;
    if (fmt === 'json') download(`olf4_trace_${stamp}.json`, JSON.stringify(t, null, 1), 'application/json');
    else {
      const rows = ['seq,tick,t_ms,kind,message', ...t.events.map((e) => [e.seq, e.tick, e.tMs, e.kind, csvEscape(e.message)].join(','))];
      download(`olf4_events_${stamp}.csv`, rows.join('\n') + '\n', 'text/csv');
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
        <h1>Settings</h1>
        <p>Recipes are approved master data and cannot be edited here. Setpoints change within validated limits, with a reason, and every change is audited and copied into the batch record.</p>
      </div>
      <div className="cols" style={{ ['--n' as string]: 2 }}>
        <div>
          <Setpoints />
          <div className="mt">
            <Users />
          </div>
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
            <p style={{ fontSize: 12, color: 'var(--label)', marginBottom: 0 }}>Loading a scenario starts a new simulated session. Nothing persists across page reloads.</p>
          </Plate>
          <Plate title="Trace" aside={<span className="mono">{fmtTime(s.simulationTimeMs)}</span>} className="mt">
            <p style={{ marginTop: 0, fontSize: 13 }}>The trace records the seed, setpoints and every command with its tick (passwords redacted). Replaying it rebuilds the identical session and checks the logical hash.</p>
            <div className="btn-row">
              <Btn label="Save trace (JSON)" icon={<Download size={13} aria-hidden />} onClick={() => exportTrace('json')} testId="save-trace" />
              <Btn label="Events (CSV)" icon={<Download size={13} aria-hidden />} onClick={() => exportTrace('csv')} />
              <Btn label="Load and replay" icon={<Upload size={13} aria-hidden />} onClick={() => file.current?.click()} />
              <input ref={file} type="file" accept="application/json,.json" hidden onChange={(e) => void onFile(e.target.files?.[0])} aria-label="Trace file" />
            </div>
            {loadMsg ? <div className="reason">{loadMsg}</div> : null}
          </Plate>
          <Plate title="Display" className="mt">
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
