import { useMemo, useState } from 'react';
import { Download, ShieldAlert, ShieldCheck } from 'lucide-react';
import { csvEscape, type AuditEntry, type AuditOutcome } from '@autoline/contracts';
import { runtime } from '../runtime/runtime.ts';
import { useUi } from '../runtime/hooks.ts';
import { Btn, Plate, download, fmtStamp } from '../ui/kit.tsx';

function auditCsv(rows: readonly AuditEntry[]): string {
  const head = 'seq,timestamp,user,role,action,detail,old_value,new_value,reason,outcome,batch_no,prev_hash,hash,scope';
  const body = rows.map((e) =>
    [e.seq, fmtStamp(e.tMs), e.user, e.role, e.action, e.detail, e.oldValue ?? '', e.newValue ?? '', e.reason ?? '', e.outcome, e.batchNo ?? '', e.prevHash, e.hash, 'SIMULATION_DEMO_NOT_A_GMP_RECORD'].map((v) => csvEscape(String(v))).join(','),
  );
  return [head, ...body].join('\n') + '\n';
}

const OUTCOMES: Array<AuditOutcome | 'ALL'> = ['ALL', 'OK', 'DENIED', 'FAILED'];

export function AuditTrail() {
  const { snap: s } = useUi();
  const [q, setQ] = useState('');
  const [outcome, setOutcome] = useState<AuditOutcome | 'ALL'>('ALL');
  const [check, setCheck] = useState<{ ok: boolean; brokenAt: number | null; n: number } | null>(null);
  const count = s.gmp.auditCount;
  const rows = useMemo(() => {
    void count;
    const all = runtime.auditTrail();
    const needle = q.toLowerCase();
    return all.filter((e) => (outcome === 'ALL' || e.outcome === outcome) && (!needle || `${e.user} ${e.action} ${e.detail} ${e.batchNo ?? ''} ${e.reason ?? ''}`.toLowerCase().includes(needle))).slice(-500).reverse();
  }, [q, outcome, count]);
  const chain = s.gmp.chain;
  return (
    <div className="page">
      <div className="page-head">
        <h1>Audit trail</h1>
        <span className={`state ${chain.ok ? 't-run' : 't-fault'}`} data-testid="chain-status">
          {chain.ok ? <ShieldCheck size={13} aria-hidden /> : <ShieldAlert size={13} aria-hidden />}
          {chain.ok ? 'CHAIN INTACT' : `CHAIN BROKEN AT ${chain.brokenAt}`}
        </span>
        <p>
          Append-only. Each entry stores the SHA-256 of the previous entry, so any edit or deletion breaks the chain from that point on. Who, what, when, old and new values, and why. Passwords are never recorded.
        </p>
      </div>
      <div className="btn-row" style={{ marginBottom: 12, alignItems: 'center' }}>
        <Btn
          label="Verify whole chain"
          variant="primary"
          icon={<ShieldCheck size={14} aria-hidden />}
          onClick={() => {
            const r = runtime.verifyAudit();
            setCheck({ ...r, n: runtime.auditTrail().length });
          }}
          testId="verify-chain"
        />
        <Btn label="Export CSV" icon={<Download size={13} aria-hidden />} onClick={() => download('olf4_audit_trail.csv', auditCsv(runtime.auditTrail()), 'text/csv')} />
        {check ? (
          <span className={`reason ${check.ok ? 'ok' : 'err'}`} data-testid="verify-result" style={{ margin: 0 }}>
            {check.ok ? `All ${check.n} entries verified.` : `Hash mismatch at entry ${check.brokenAt}.`}
          </span>
        ) : null}
      </div>
      <Plate title="Entries" aside={<span className="mono">{count} total · showing {rows.length}</span>} flush>
        <div style={{ display: 'flex', gap: 12, padding: '8px 12px', borderBottom: '1px solid var(--rule)', flexWrap: 'wrap', alignItems: 'center' }}>
          <label className="sr-only" htmlFor="audit-q">
            Filter entries
          </label>
          <input id="audit-q" type="search" placeholder="Filter user, action, batch, text…" value={q} onChange={(e) => setQ(e.target.value)} style={{ maxWidth: 320 }} />
          <div className="seg" role="group" aria-label="Outcome">
            {OUTCOMES.map((o) => (
              <button key={o} type="button" aria-pressed={outcome === o} onClick={() => setOutcome(o)}>
                {o}
              </button>
            ))}
          </div>
        </div>
        <div style={{ maxHeight: 'calc(100vh - 330px)', overflow: 'auto' }}>
          <table className="grid" data-testid="audit-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Time</th>
                <th>User</th>
                <th>Action</th>
                <th>Detail</th>
                <th>Outcome</th>
                <th>Hash</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={7}>
                    <div className="empty">No entries match.</div>
                  </td>
                </tr>
              ) : (
                rows.map((e) => (
                  <tr key={e.seq}>
                    <td className="num">{e.seq}</td>
                    <td className="mono" style={{ whiteSpace: 'nowrap' }}>
                      {fmtStamp(e.tMs)}
                    </td>
                    <td>
                      <span className="mono">{e.user}</span>
                      <div style={{ fontSize: 11, color: 'var(--label)' }}>{e.role}</div>
                    </td>
                    <td className="mono">{e.action}</td>
                    <td>
                      {e.detail}
                      {e.oldValue !== undefined || e.newValue !== undefined ? (
                        <div className="mono" style={{ fontSize: 12 }}>
                          {e.oldValue ?? '—'} → {e.newValue ?? '—'}
                        </div>
                      ) : null}
                      {e.reason ? <div style={{ fontSize: 12, color: 'var(--label)' }}>Reason: {e.reason}</div> : null}
                    </td>
                    <td style={{ fontWeight: 700, color: e.outcome === 'OK' ? 'var(--ink-2)' : 'var(--fault)' }}>{e.outcome}</td>
                    <td className="mono" style={{ fontSize: 11, color: 'var(--label)' }} title={`prev ${e.prevHash}\nthis ${e.hash}`}>
                      {e.hash.slice(0, 10)}…
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Plate>
    </div>
  );
}
