import { useState } from 'react';
import { BellOff, Eraser, Play, RotateCcw } from 'lucide-react';
import { ALARMS, ALARM_IDS, type AlarmId } from '@autoline/contracts';
import { runtime } from '../runtime/runtime.ts';
import { useUi } from '../runtime/hooks.ts';
import { resetBlocker } from '../hmi/panels.tsx';
import { Btn, Plate, Sev, StateMark, fmtTime } from '../ui/kit.tsx';

const ACTION_TEXT = {
  ABORT: 'Aborts the machine: outputs safe, motion stops. Needs acknowledge, CLEAR, line clearance and RESET.',
  HOLD: 'Holds the machine at the end of the cycle. Needs acknowledge, then UNHOLD.',
  SUSPEND: 'Suspends production while the condition lasts. Resumes by itself 1 s after it clears.',
  NONE: 'Information only. The machine keeps running.',
} as const;

export function Alarms() {
  const { snap: s, events } = useUi();
  const [focus, setFocus] = useState<AlarmId | null>(null);
  const history = events.filter((e) => e.kind === 'ALARM' || e.kind === 'ACK' || (e.kind === 'STATE' && /ABORT|HELD|SUSPENDED|CLEAR/.test(e.message))).slice(-120).reverse();
  const detail = focus ?? s.alarms[0]?.id ?? null;
  const d = detail ? ALARMS[detail] : null;
  const unacked = s.alarms.filter((a) => !a.acknowledged).length;
  return (
    <div className="page">
      <div className="page-head">
        <h1>Alarm centre</h1>
        <StateMark state={s.state} />
        <span className="spacer" />
        <div className="btn-row">
          <Btn label={`Acknowledge all (${unacked})`} icon={<BellOff size={14} aria-hidden />} onClick={() => runtime.send({ type: 'ACKNOWLEDGE_ALARM' })} disabledReason={unacked ? null : 'nothing unacknowledged'} />
          {s.state === 'HELD' ? (
            <Btn label="Unhold" icon={<Play size={14} aria-hidden />} onClick={() => runtime.send({ type: 'UNHOLD' })} />
          ) : s.state === 'ABORTED' ? (
            <Btn label="Clear" icon={<Eraser size={14} aria-hidden />} onClick={() => runtime.send({ type: 'CLEAR' })} disabledReason={resetBlocker(s)} />
          ) : (
            <Btn label="Reset" icon={<RotateCcw size={14} aria-hidden />} onClick={() => runtime.send({ type: 'RESET' })} disabledReason={resetBlocker(s)} />
          )}
        </div>
      </div>
      <div className="cols" style={{ ['--n' as string]: 2, gridTemplateColumns: 'minmax(0,1.3fr) minmax(0,1fr)' }}>
        <div>
          <Plate title="Active" aside={<span className="mono">{s.alarms.length}</span>} flush>
            {s.alarms.length === 0 ? (
              <div className="empty">
                <strong>No active alarms</strong>
                Alarms appear here with severity, cause and recovery steps.
              </div>
            ) : (
              <table className="grid" data-testid="active-alarms">
                <thead>
                  <tr>
                    <th>Severity</th>
                    <th>ID</th>
                    <th>Alarm</th>
                    <th>State</th>
                    <th style={{ textAlign: 'right' }}>Raised</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {s.alarms.map((a) => (
                    <tr key={a.id} className={detail === a.id ? 'sel' : ''} onClick={() => setFocus(a.id)} style={{ cursor: 'pointer' }}>
                      <td>
                        <Sev sev={ALARMS[a.id].severity} />
                      </td>
                      <td className="mono">{a.id}</td>
                      <td>
                        <b>{ALARMS[a.id].title}</b>
                        <div style={{ fontSize: 12, color: 'var(--label)' }}>{a.detail}</div>
                      </td>
                      <td style={{ fontSize: 12, fontWeight: 600, whiteSpace: 'nowrap' }}>
                        {a.active ? 'ACTIVE' : 'CLEARED'}
                        <br />
                        <span style={{ color: a.acknowledged ? 'var(--label)' : 'var(--fault)' }}>{a.acknowledged ? 'ACKED' : 'UNACKED'}</span>
                        <div style={{ color: 'var(--label)', fontWeight: 400 }}>
                          {ALARMS[a.id].action === 'NONE' ? 'info' : ALARMS[a.id].action.toLowerCase()}
                          {ALARMS[a.id].latching ? ' · latched' : ''}
                        </div>
                      </td>
                      <td className="num">
                        {fmtTime(a.raisedAtMs)}
                        {a.occurrences > 1 ? <div>×{a.occurrences}</div> : null}
                      </td>
                      <td>
                        <Btn size="sm" label="Ack" onClick={() => runtime.send({ type: 'ACKNOWLEDGE_ALARM', alarmId: a.id })} disabledReason={a.acknowledged ? 'acknowledged' : null} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Plate>
          <Plate title="History" aside={<span>alarm transitions, newest first</span>} flush className="mt">
            <div style={{ maxHeight: 300, overflow: 'auto' }}>
              {history.length === 0 ? (
                <div className="empty">No alarm history in this session.</div>
              ) : (
                history.map((e) => (
                  <div key={e.seq} className="trace-row">
                    <span className="t">{fmtTime(e.tMs)}</span>
                    <span className={`k k-${e.kind}`}>{e.kind}</span>
                    <span>{e.message}</span>
                  </div>
                ))
              )}
            </div>
          </Plate>
        </div>
        <div>
          {d ? (
            <Plate title={`${d.id} · recovery`} aside={<Sev sev={d.severity} />}>
              <h3 style={{ fontFamily: 'var(--font-label)', fontSize: 18, marginBottom: 8 }}>{d.title}</h3>
              <dl className="alarm-dl">
                <dt>Trigger</dt>
                <dd className="mono">{d.trigger}</dd>
                <dt>Source</dt>
                <dd className="mono">{d.sourceTag}</dd>
                <dt>Probable cause</dt>
                <dd>{d.probableCause}</dd>
                <dt>Operator action</dt>
                <dd>{d.operatorAction}</dd>
                                <dt>Effect</dt>
                <dd>
                  <b>{d.action}.</b> {ACTION_TEXT[d.action]} {d.latching ? 'Stays listed until acknowledged and recovered.' : 'Leaves the list when it clears and is acknowledged.'} Every occurrence during a batch is written to the batch record as a deviation.
                </dd>
              </dl>
              <h4 style={{ fontFamily: 'var(--font-label)', letterSpacing: '.08em', textTransform: 'uppercase', fontSize: 12, margin: '12px 0 4px' }}>Recovery steps</h4>
              <ol style={{ margin: 0, paddingLeft: 20 }}>
                {d.recoverySteps.map((st) => (
                  <li key={st} style={{ marginBottom: 3 }}>
                    {st}
                  </li>
                ))}
              </ol>
              <p style={{ fontSize: 12, color: 'var(--label)', marginBottom: 0 }}>RESET and CLEAR never start the machine. START always needs a fresh command from a logged-in operator.</p>
            </Plate>
          ) : (
            <Plate title="Recovery">
              <div className="empty">Select an alarm, or pick one from the catalogue below.</div>
            </Plate>
          )}
          <Plate title="Alarm catalogue" aside={<span className="mono">{ALARM_IDS.length}</span>} flush className="mt">
            <table className="grid">
              <tbody>
                {ALARM_IDS.map((id) => (
                  <tr key={id} className={detail === id ? 'sel' : ''} onClick={() => setFocus(id)} style={{ cursor: 'pointer' }}>
                    <td>
                      <Sev sev={ALARMS[id].severity} />
                    </td>
                    <td className="mono">{id}</td>
                    <td>
                      <button type="button" className="btn ghost sm" style={{ padding: 0, minHeight: 0 }} onClick={() => setFocus(id)}>
                        {ALARMS[id].title}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Plate>
        </div>
      </div>
    </div>
  );
}
