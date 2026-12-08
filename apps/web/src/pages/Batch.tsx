import { useState, type FormEvent } from 'react';
import { Download, FilePlus2, FlagOff, PenLine, ShieldCheck } from 'lucide-react';
import { ALARMS, RECIPES, RECIPE_IDS, REJECT_REASON_LABEL, ROLE_LABEL, csvEscape, nominalNetG, type BatchRecord, type RecipeId } from '@autoline/contracts';
import { runtime } from '../runtime/runtime.ts';
import { openLogin, openSign } from '../runtime/dialogs.ts';
import { useUi } from '../runtime/hooks.ts';
import { MEANING_TEXT } from '../hmi/dialogs.tsx';
import { Btn, Field, Fields, Plate, download, fmtStamp, pct } from '../ui/kit.tsx';

/** Every export says what it is: a simulation, not a GMP record. */
const EXPORT_SCOPE = 'SIMULATION_DEMO_NOT_A_GMP_RECORD';

const STATUS_TONE: Record<BatchRecord['status'], string> = { IN_PROGRESS: 't-run', COMPLETE: 't-warn', CLOSED: 't-warn', RELEASED: 't-idle' };

function ebrCsv(b: BatchRecord): string {
  const rows: Array<[string, string | number]> = [
    ['scope', EXPORT_SCOPE],
    ['batch_no', b.batchNo],
    ['recipe', b.recipeId],
    ['product', b.product],
    ['presentation', b.presentation],
    ['status', b.status],
    ['target', b.target],
    ['created_by', b.createdBy],
    ['created_at', fmtStamp(b.createdAtMs)],
    ['started_at', b.startedAtMs === null ? '' : fmtStamp(b.startedAtMs)],
    ['completed_at', b.completedAtMs === null ? '' : fmtStamp(b.completedAtMs)],
    ['end_reason', b.endReason ?? ''],
    ['loaded', b.reconciliation.loaded],
    ['good', b.reconciliation.good],
    ['rejected', b.reconciliation.rejected],
    ['cleared', b.reconciliation.cleared],
    ['in_machine', b.reconciliation.inMachine],
    ['unaccounted', b.reconciliation.unaccounted],
    ['balanced', String(b.reconciliation.balanced)],
    ['oee', b.oee.oee.toFixed(4)],
    ...b.nozzles.map((n): [string, string | number] => [`nozzle_${n.head}_mean_g`, n.stats.n ? n.stats.mean.toFixed(3) : '']),
    ...b.deviations.map((d): [string, string | number] => [`deviation_${d.id}`, `${fmtStamp(d.tMs)} ${d.description}`]),
    ...b.setpointChanges.map((c, i): [string, string | number] => [`setpoint_change_${i + 1}`, `${fmtStamp(c.tMs)} ${c.user} ${c.key} ${c.oldValue}->${c.newValue}: ${c.reason}`]),
    ...b.signatures.map((s, i): [string, string | number] => [`signature_${i + 1}`, `${s.meaning} by ${s.username} (${s.fullName}) at ${fmtStamp(s.tMs)} record ${s.recordHash}`]),
  ];
  return ['field,value', ...rows.map(([k, v]) => `${k},${csvEscape(String(v))}`)].join('\n') + '\n';
}

function CreateBatch() {
  const { snap: s } = useUi();
  const [batchNo, setBatchNo] = useState(`OLF-${26001 + s.gmp.history.length + (s.gmp.batch ? 1 : 0)}`);
  const [recipeId, setRecipeId] = useState<RecipeId>('R-100');
  const [target, setTarget] = useState('400');
  const [msg, setMsg] = useState<string | null>(null);
  const blocked = !s.gmp.session ? 'log in first' : s.gmp.batch?.status === 'IN_PROGRESS' ? 'a batch is in progress' : null;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (blocked) return;
    const r = runtime.send({ type: 'CREATE_BATCH', batchNo: batchNo.trim().toUpperCase(), recipeId, target: Number(target) });
    setMsg(r.accepted ? null : (r.reason ?? 'refused'));
  };
  const rec = RECIPES[recipeId];
  return (
    <Plate title="Create batch" aside={<FilePlus2 size={14} aria-hidden />}>
      <form onSubmit={submit} className="modal-form" data-testid="create-batch">
        <label htmlFor="b-no">Batch number</label>
        <input id="b-no" type="text" value={batchNo} onChange={(e) => setBatchNo(e.target.value)} pattern="[A-Za-z0-9\-]{3,24}" data-testid="batch-input" />
        <label htmlFor="b-recipe">Recipe (approved master data)</label>
        <select id="b-recipe" value={recipeId} onChange={(e) => setRecipeId(e.target.value as RecipeId)} data-testid="recipe-select">
          {RECIPE_IDS.map((id) => (
            <option key={id} value={id}>
              {id} · {RECIPES[id].product} · {RECIPES[id].presentation}
            </option>
          ))}
        </select>
        <label htmlFor="b-target">Target, good bottles (0 = unlimited)</label>
        <input id="b-target" type="number" min={0} max={20000} step={1} value={target} onChange={(e) => setTarget(e.target.value)} data-testid="target-input" />
        <Fields cols={3}>
          <Field k="Fill" v={rec.fillVolumeMl} u="mL" />
          <Field k="Nominal net" v={nominalNetG(rec).toFixed(1)} u="g" />
          <Field k="Tolerance" v={`± ${rec.tolerancePct}`} u="%" />
          <Field k="Tare window" v={`${rec.tareMinG}–${rec.tareMaxG}`} u="g" />
          <Field k="Torque" v={`${rec.torqueMinNcm}–${rec.torqueMaxNcm}`} u="N·cm" />
          <Field k="Ideal rate" v={rec.idealBpm} u="bpm" />
        </Fields>
        {msg ? <div className="reason err">{msg}</div> : null}
        <div className="btn-row">
          {s.gmp.session ? (
            <button type="submit" className="btn primary" aria-disabled={Boolean(blocked) || undefined} title={blocked ?? undefined} data-testid="create-batch-submit">
              Create batch
            </button>
          ) : (
            <Btn label="Log in to create a batch" onClick={openLogin} />
          )}
        </div>
      </form>
    </Plate>
  );
}

function EndBatch({ b }: { b: BatchRecord }) {
  const { snap: s } = useUi();
  const [reason, setReason] = useState('');
  const producing = !['STOPPED', 'IDLE', 'COMPLETE', 'ABORTED'].includes(s.state);
  const blocked = !s.gmp.session ? 'log in first' : producing ? `stop the machine first (now ${s.state})` : reason.trim().length < 5 ? 'enter a reason (5+ characters)' : null;
  if (b.status !== 'IN_PROGRESS') return null;
  return (
    <div className="inline-form" style={{ gridTemplateColumns: 'minmax(0,1fr) auto', borderBottom: 0 }}>
      <input type="text" placeholder="Reason for ending the batch early…" value={reason} onChange={(e) => setReason(e.target.value)} aria-label="End batch reason" maxLength={200} />
      <Btn label="End batch" icon={<FlagOff size={14} aria-hidden />} onClick={() => runtime.send({ type: 'END_BATCH', reason: reason.trim() })} disabledReason={blocked} testId="end-batch" />
    </div>
  );
}

function Ebr({ b, live }: { b: BatchRecord; live: boolean }) {
  const { snap: s } = useUi();
  const rec = RECIPES[b.recipeId];
  const nominal = nominalNetG(rec);
  const performed = b.signatures.find((x) => x.meaning === 'PERFORMED');
  const released = b.signatures.find((x) => x.meaning === 'RELEASED');
  const signable = b.status === 'CLOSED';
  const signBlock = (m: 'PERFORMED' | 'RELEASED'): string | null => {
    if (!s.gmp.session) return 'log in first';
    if (b.status === 'IN_PROGRESS') return 'batch still in progress';
    if (b.status === 'RELEASED') return 'batch already released';
    if (m === 'PERFORMED' && performed) return 'already signed as performed';
    if (m === 'RELEASED' && s.gmp.session.role !== 'SUPERVISOR') return 'release needs the Supervisor role';
    if (m === 'RELEASED' && !performed) return 'needs the PERFORMED signature first';
    if (m === 'RELEASED' && performed?.username === s.gmp.session.username) return 'a different person must release';
    if (!b.reconciliation.balanced) return 'reconciliation does not balance';
    return null;
  };
  return (
    <>
      <Plate
        title={`Batch record · ${b.batchNo}`}
        aside={
          <span className={`state ${STATUS_TONE[b.status]}`} data-testid="ebr-status">
            {b.status === 'RELEASED' ? <ShieldCheck size={13} aria-hidden /> : null}
            {b.status.replace('_', ' ')}
          </span>
        }
        flush
      >
        <Fields cols={3}>
          <Field k="Product" v={`${b.product} · ${b.presentation}`} />
          <Field k="Recipe" v={b.recipeId} />
          <Field k="Target" v={b.target || 'unlimited'} />
          <Field k="Created" v={`${fmtStamp(b.createdAtMs)} · ${b.createdBy}`} />
          <Field k="Started" v={b.startedAtMs === null ? '—' : fmtStamp(b.startedAtMs)} />
          <Field k="Completed" v={b.completedAtMs === null ? '—' : fmtStamp(b.completedAtMs)} />
        </Fields>
        {b.endReason ? <div className="note" style={{ margin: 8 }}>End reason: {b.endReason}</div> : null}
        {live ? <EndBatch b={b} /> : null}
      </Plate>

      <div className="cols mt" style={{ ['--n' as string]: 2 }}>
        <Plate title="Reconciliation" aside={<span className={`state ${b.reconciliation.balanced ? 't-run' : 't-fault'}`} data-testid="recon-status">{b.reconciliation.balanced ? 'BALANCED' : 'NOT BALANCED'}</span>} flush>
          <table className="grid">
            <tbody>
              <tr>
                <td>Bottles loaded into the machine</td>
                <td className="num">{b.reconciliation.loaded}</td>
              </tr>
              <tr>
                <td>Good, counted at outfeed</td>
                <td className="num">{b.reconciliation.good}</td>
              </tr>
              <tr>
                <td>Rejected, confirmed in chute</td>
                <td className="num">{b.reconciliation.rejected}</td>
              </tr>
              <tr>
                <td>Removed at line clearance</td>
                <td className="num">{b.reconciliation.cleared}</td>
              </tr>
              <tr>
                <td>Still in the machine</td>
                <td className="num">{b.reconciliation.inMachine}</td>
              </tr>
              <tr>
                <td>
                  <b>Unaccounted</b>
                </td>
                <td className="num" style={{ fontWeight: 700, color: b.reconciliation.unaccounted ? 'var(--fault)' : undefined }}>
                  {b.reconciliation.unaccounted}
                </td>
              </tr>
            </tbody>
          </table>
        </Plate>
        <Plate title="Fill weight by nozzle" aside={<span className="mono">nominal {nominal.toFixed(1)} g</span>} flush>
          <table className="grid">
            <thead>
              <tr>
                <th>Nozzle</th>
                <th style={{ textAlign: 'right' }}>n</th>
                <th style={{ textAlign: 'right' }}>Mean g</th>
                <th style={{ textAlign: 'right' }}>SD g</th>
                <th style={{ textAlign: 'right' }}>Corr.</th>
              </tr>
            </thead>
            <tbody>
              {b.nozzles.map((n) => (
                <tr key={n.head}>
                  <td className="mono">{n.head}</td>
                  <td className="num">{n.stats.n}</td>
                  <td className="num">{n.stats.n ? n.stats.mean.toFixed(2) : '—'}</td>
                  <td className="num">{n.stats.n > 1 ? Math.sqrt(n.stats.m2 / (n.stats.n - 1)).toFixed(3) : '—'}</td>
                  <td className="num">{((n.correction - 1) * 100).toFixed(2)} %</td>
                </tr>
              ))}
            </tbody>
          </table>
          <Fields cols={3}>
            {Object.entries(b.counters.rejectsByReason).map(([k, v]) => (
              <Field key={k} k={REJECT_REASON_LABEL[k as keyof typeof REJECT_REASON_LABEL]} v={v} />
            ))}
            <Field k="OEE" v={pct(b.oee.oee)} />
          </Fields>
        </Plate>
      </div>

      <div className="cols mt" style={{ ['--n' as string]: 2 }}>
        <Plate title="Deviations and alarms" aside={<span className="mono">{b.deviations.length}</span>} flush>
          {b.deviations.length === 0 ? (
            <div className="empty">No deviations recorded.</div>
          ) : (
            <table className="grid" data-testid="deviations">
              <tbody>
                {b.deviations.map((d) => (
                  <tr key={d.id}>
                    <td className="mono">{d.id}</td>
                    <td className="mono" style={{ whiteSpace: 'nowrap' }}>
                      {fmtStamp(d.tMs).slice(11)}
                    </td>
                    <td>
                      {d.alarmId ? <b>{d.alarmId} {ALARMS[d.alarmId].title}. </b> : null}
                      {d.description}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Plate>
        <Plate title="Setpoint changes" aside={<span className="mono">{b.setpointChanges.length}</span>} flush>
          {b.setpointChanges.length === 0 ? (
            <div className="empty">No setpoint changes during this batch.</div>
          ) : (
            <table className="grid">
              <tbody>
                {b.setpointChanges.map((c, i) => (
                  <tr key={i}>
                    <td className="mono">{fmtStamp(c.tMs).slice(11)}</td>
                    <td>
                      <b>{c.key}</b> {c.oldValue} → {c.newValue}
                      <div style={{ fontSize: 12, color: 'var(--label)' }}>
                        {c.user}: {c.reason}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Plate>
      </div>

      <Plate
        title="Electronic signatures"
        className="mt"
        aside={
          <div className="btn-row">
            <Btn size="sm" label="Sign: performed" icon={<PenLine size={13} aria-hidden />} onClick={() => openSign(b.batchNo, 'PERFORMED')} disabledReason={signBlock('PERFORMED')} testId="sign-performed" />
            <Btn size="sm" variant={signable && performed ? 'primary' : ''} label="Sign: release" icon={<ShieldCheck size={13} aria-hidden />} onClick={() => openSign(b.batchNo, 'RELEASED')} disabledReason={signBlock('RELEASED')} testId="sign-released" />
          </div>
        }
        flush
      >
        <table className="grid" data-testid="signatures">
          <thead>
            <tr>
              <th>Meaning</th>
              <th>Signed by</th>
              <th>Time</th>
              <th>Record hash</th>
            </tr>
          </thead>
          <tbody>
            {(['PERFORMED', 'RELEASED'] as const).map((m) => {
              const sig = m === 'PERFORMED' ? performed : released;
              return (
                <tr key={m}>
                  <td>
                    <b>{m}</b>
                    <div style={{ fontSize: 11.5, color: 'var(--label)' }}>{MEANING_TEXT[m]}</div>
                  </td>
                  <td>
                    {sig ? (
                      <>
                        {sig.fullName} <span className="mono">({sig.username}, {ROLE_LABEL[sig.role]})</span>
                        {sig.comment ? <div style={{ fontSize: 12, color: 'var(--label)' }}>“{sig.comment}”</div> : null}
                      </>
                    ) : (
                      <span style={{ color: 'var(--label)' }}>not signed</span>
                    )}
                  </td>
                  <td className="mono">{sig ? fmtStamp(sig.tMs) : '—'}</td>
                  <td className="mono" style={{ fontSize: 11 }}>
                    {sig ? `${sig.recordHash.slice(0, 16)}…` : '—'}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <p style={{ fontSize: 12, color: 'var(--label)', margin: 8 }}>The releasing signer must be a different person from the one who signed as performed. Release needs the Supervisor role.</p>
      </Plate>

      <div className="btn-row" style={{ marginTop: 12 }}>
        <Btn label="Export record (JSON)" icon={<Download size={13} aria-hidden />} onClick={() => download(`olf4_ebr_${b.batchNo}.json`, JSON.stringify({ scope: EXPORT_SCOPE, ...b }, null, 1), 'application/json')} />
        <Btn label="Export record (CSV)" icon={<Download size={13} aria-hidden />} onClick={() => download(`olf4_ebr_${b.batchNo}.csv`, ebrCsv(b), 'text/csv')} />
      </div>
    </>
  );
}

export function Batch() {
  const { snap: s } = useUi();
  const [view, setView] = useState<string | null>(null);
  const current = s.gmp.batch;
  const shown = view ? (s.gmp.history.find((h) => h.batchNo === view) ?? current) : current;
  return (
    <div className="page">
      <div className="page-head">
        <h1>Batch · electronic batch record</h1>
        <p>A demonstration of an EBR workflow modelled on 21 CFR Part 11 and EU GMP Annex 11. Not a validated computerised system.</p>
      </div>
      <div className="cols" style={{ ['--n' as string]: 2, gridTemplateColumns: 'minmax(0,1fr) minmax(0,2.2fr)' }}>
        <div>
          {!current || current.status !== 'IN_PROGRESS' ? <CreateBatch /> : null}
          <Plate title="Batches this session" flush className={!current || current.status !== 'IN_PROGRESS' ? 'mt' : ''}>
            {s.gmp.history.length === 0 && !current ? (
              <div className="empty">No batches yet.</div>
            ) : (
              <table className="grid">
                <tbody>
                  {[...(current ? [current] : []), ...s.gmp.history.filter((h) => h.batchNo !== current?.batchNo)].map((h) => (
                    <tr key={h.batchNo} className={shown?.batchNo === h.batchNo ? 'sel' : ''} onClick={() => setView(h.batchNo === current?.batchNo ? null : h.batchNo)} style={{ cursor: 'pointer' }}>
                      <td className="mono">{h.batchNo}</td>
                      <td>{h.recipeId}</td>
                      <td>
                        <span className={`state ${STATUS_TONE[h.status]}`}>{h.status.replace('_', ' ')}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Plate>
        </div>
        <div>{shown ? <Ebr b={shown} live={shown.batchNo === current?.batchNo} /> : <Plate title="Batch record"><div className="empty"><strong>No batch</strong>Create a batch to load a recipe into the controller.</div></Plate>}</div>
      </div>
    </div>
  );
}
