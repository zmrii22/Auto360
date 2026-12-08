import { FlaskConical, X } from 'lucide-react';
import { ALARMS, FAULT_KINDS, FAULT_LABELS, IO_DICTIONARY, type FaultKind, type ProductClass, type SimSnapshot } from '@autoline/contracts';
import { runtime } from '../runtime/runtime.ts';
import { COMPONENTS, type ComponentId } from '../scene/components.ts';
import { Bool, Btn, Field, Fields, Sev, fmtTime, fmtVal } from '../ui/kit.tsx';

function tagValue(s: SimSnapshot, tag: string): boolean | number {
  if (tag in s.inputs) return s.inputs[tag as keyof SimSnapshot['inputs']];
  return s.outputs[tag as keyof SimSnapshot['outputs']];
}

/** The rating plate: a component's identity, live I/O, alarms and fault hooks. */
export function ComponentDrawer({ id, s, testMode, onClose }: { id: ComponentId; s: SimSnapshot; testMode: boolean; onClose: () => void }) {
  const c = COMPONENTS[id];
  const related = s.alarms.filter((a) => c.alarms.includes(a.id));
  return (
    <aside className="drawer" aria-label={`${c.name} diagnostics`} data-testid="component-drawer">
      <div className="drawer-head">
        <h2>{c.name}</h2>
        <button className="btn sm" type="button" onClick={onClose} aria-label="Close diagnostics">
          <X size={14} aria-hidden />
        </button>
      </div>
      <div className="drawer-body">
        <div className="rating-plate">
          <div className="maker">
            <span>AutoLine 360 · Sim cell</span>
            <span>{c.designation.split(' · ')[0]}</span>
          </div>
          <h3>{c.name}</h3>
          <Fields cols={2}>
            <Field k="Designation" v={c.designation} />
            <Field k="ST block" v={c.st} />
          </Fields>
        </div>
        <p style={{ fontSize: 13, color: 'var(--ink-2)', margin: '12px 0' }}>{c.description}</p>

        <table className="grid" aria-label="Signals">
          <thead>
            <tr>
              <th>Tag</th>
              <th>Value</th>
              <th style={{ textAlign: 'right' }}>Last change</th>
            </tr>
          </thead>
          <tbody>
            {c.tags.map((t) => {
              const v = tagValue(s, t);
              const last = s.lastTransitionMs[t];
              const def = IO_DICTIONARY.find((d) => d.tag === t);
              return (
                <tr key={t} title={def?.meaning}>
                  <td>
                    <span className="tag">{t}</span>
                    <div style={{ fontSize: 11.5, color: 'var(--label)' }}>{def?.meaning}</div>
                  </td>
                  <td>{typeof v === 'boolean' ? <Bool v={v} /> : <span className="mono">{fmtVal(v)}</span>}</td>
                  <td className="num">{last === undefined ? 'no change' : fmtTime(last)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>

        <h3 style={{ fontFamily: 'var(--font-label)', fontSize: 12, letterSpacing: '.08em', textTransform: 'uppercase', margin: '16px 0 6px' }}>Related alarms</h3>
        {c.alarms.length === 0 ? (
          <p style={{ fontSize: 13, color: 'var(--label)' }}>No alarms are associated with this component.</p>
        ) : (
          <table className="grid">
            <tbody>
              {c.alarms.map((aid) => {
                const live = related.find((a) => a.id === aid);
                return (
                  <tr key={aid}>
                    <td>
                      <Sev sev={ALARMS[aid].severity} />
                    </td>
                    <td>
                      <span className="mono">{aid}</span> {ALARMS[aid].title}
                    </td>
                    <td style={{ fontWeight: 600, color: live ? 'var(--fault)' : 'var(--label)' }}>{live ? (live.active ? 'ACTIVE' : 'LATCHED') : 'normal'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}

        {testMode && c.faults.length ? (
          <>
            <h3 style={{ fontFamily: 'var(--font-label)', fontSize: 12, letterSpacing: '.08em', textTransform: 'uppercase', margin: '16px 0 6px' }}>Fault injection</h3>
            <div className="btn-row">
              {c.faults.map((f) => (
                <FaultToggle key={f} f={f} s={s} />
              ))}
            </div>
          </>
        ) : null}
      </div>
    </aside>
  );
}

function FaultToggle({ f, s }: { f: FaultKind; s: SimSnapshot }) {
  const active = s.plant.activeFaults.includes(f);
  return (
    <Btn
      size="sm"
      variant={active ? 'estop' : ''}
      label={`${active ? 'Clear' : 'Inject'} ${FAULT_LABELS[f].label}`}
      onClick={() => runtime.send(active ? { type: 'CLEAR_FAULT', fault: f } : { type: 'INJECT_FAULT', fault: f })}
      testId={`fault-${f}`}
    />
  );
}

/** Dedicated test panel: hidden by default in operator view (spec §10). */
export function FaultPanel({ s, onClose }: { s: SimSnapshot; onClose: () => void }) {
  const feed = (cls?: ProductClass) => runtime.send(cls ? { type: 'FEED_ONE_PRODUCT', productClass: cls } : { type: 'FEED_ONE_PRODUCT' });
  return (
    <aside className="drawer test-panel" aria-label="Fault injection and test panel" data-testid="fault-panel">
      <div className="drawer-head" style={{ background: '#5a3a0c' }}>
        <FlaskConical size={16} aria-hidden />
        <h2>Test panel · simulation only</h2>
        <button className="btn sm" type="button" onClick={onClose} aria-label="Close test panel">
          <X size={14} aria-hidden />
        </button>
      </div>
      <div className="drawer-body">
        <p className="note warn" style={{ marginTop: 0 }}>
          Injected faults act on the virtual plant. The controller only sees them through its inputs, as it would on a real machine.
        </p>
        <table className="grid">
          <thead>
            <tr>
              <th>Fault</th>
              <th>Expect</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {FAULT_KINDS.map((f) => {
              const active = s.plant.activeFaults.includes(f);
              return (
                <tr key={f}>
                  <td>
                    <b>{FAULT_LABELS[f].label}</b>
                    {active ? <span style={{ color: 'var(--fault)', fontWeight: 700, marginLeft: 6, fontSize: 11 }}>ACTIVE</span> : null}
                    <div style={{ fontSize: 11.5, color: 'var(--label)' }}>{FAULT_LABELS[f].detail}</div>
                  </td>
                  <td className="mono">{FAULT_LABELS[f].expectAlarm}</td>
                  <td style={{ textAlign: 'right' }}>
                    <FaultToggle f={f} s={s} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>

        <h3 style={{ fontFamily: 'var(--font-label)', fontSize: 12, letterSpacing: '.08em', textTransform: 'uppercase', margin: '16px 0 6px' }}>Plant actions</h3>
        <div className="btn-row">
          <Btn size="sm" label="Feed random" onClick={() => feed()} testId="feed-random" />
          <Btn size="sm" label="Feed A" onClick={() => feed('A')} testId="feed-a" />
          <Btn size="sm" label="Feed B" onClick={() => feed('B')} />
          <Btn size="sm" label="Feed unknown" onClick={() => feed('UNKNOWN')} />
          <Btn size="sm" label="Clear line" onClick={() => runtime.send({ type: 'CLEAR_LINE' })} disabledReason={s.plant.beltSpeed > 0.01 ? 'belt moving' : null} />
          <Btn size="sm" label="Empty bin A" onClick={() => runtime.send({ type: 'EMPTY_BIN', lane: 'A' })} />
          <Btn size="sm" label="Empty bin B" onClick={() => runtime.send({ type: 'EMPTY_BIN', lane: 'B' })} />
          <Btn size="sm" label="Empty reject" onClick={() => runtime.send({ type: 'EMPTY_BIN', lane: 'REJECT' })} />
          <Btn size="sm" label="Hold START PB 5 s" onClick={() => runtime.send({ type: 'HOLD_PUSHBUTTON', button: 'START', durationMs: 5000 })} />
        </div>
      </div>
    </aside>
  );
}
