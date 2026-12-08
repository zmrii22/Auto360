import { useRef, useState } from 'react';
import { CircleCheck, CircleX, Download, ListChecks, Play } from 'lucide-react';
import { FAT_SCENARIOS, fatReportJson, fatResultsToCsv, runFatScenario, type FatResult } from '@autoline/simulation';
import { Btn, Plate, download, fmtTime } from '../ui/kit.tsx';

const BUILD = `web-${import.meta.env.MODE}`;

function StatusMark({ r }: { r: FatResult | undefined }) {
  if (!r) return <span style={{ color: 'var(--label)', fontFamily: 'var(--font-label)', fontWeight: 700, letterSpacing: '.06em' }}>NOT RUN</span>;
  const pass = r.status === 'PASS';
  return (
    <span style={{ color: pass ? 'var(--run)' : 'var(--fault)', fontFamily: 'var(--font-label)', fontWeight: 700, letterSpacing: '.06em', display: 'inline-flex', gap: 4, alignItems: 'center' }}>
      {pass ? <CircleCheck size={14} aria-hidden /> : <CircleX size={14} aria-hidden />}
      {r.status}
    </span>
  );
}

/**
 * Runs the 18 scenarios in their own seeded simulations (independent of the
 * live session), one per macrotask so the page stays responsive.
 */
export function FatRunner() {
  const [results, setResults] = useState<Record<string, FatResult>>({});
  const [running, setRunning] = useState<string | null>(null);
  const [focus, setFocus] = useState<string>(FAT_SCENARIOS[0]!.id);
  const [executedAt, setExecutedAt] = useState<string | null>(null);
  const cancel = useRef(false);

  const runQueue = (ids: string[]) => {
    cancel.current = false;
    setExecutedAt(new Date().toISOString());
    const next = (i: number) => {
      if (i >= ids.length || cancel.current) {
        setRunning(null);
        return;
      }
      const id = ids[i]!;
      setRunning(id);
      setTimeout(() => {
        const scn = FAT_SCENARIOS.find((x) => x.id === id)!;
        const r = runFatScenario(scn);
        setResults((prev) => ({ ...prev, [id]: r }));
        next(i + 1);
      }, 16);
    };
    next(0);
  };

  const list = FAT_SCENARIOS.map((s) => results[s.id]).filter((r): r is FatResult => Boolean(r));
  const pass = list.filter((r) => r.status === 'PASS').length;
  const scn = FAT_SCENARIOS.find((x) => x.id === focus)!;
  const res = results[focus];
  const stamp = executedAt ?? new Date().toISOString();

  return (
    <div className="page">
      <div className="page-head">
        <h1>FAT runner</h1>
        <span className="state IDLE">
          <ListChecks size={13} aria-hidden />
          VIRTUAL ONLY
        </span>
        <p>Each scenario runs in its own seeded simulation and passes only if every recorded assertion passed. This is not a live-equipment FAT or SAT. PLC_RUNTIME_VALIDATION=NOT_VERIFIED.</p>
      </div>
      <div className="btn-row" style={{ marginBottom: 12, alignItems: 'center' }}>
        <Btn label={running ? `Running ${running}…` : 'Run all 18'} variant="primary" icon={<Play size={14} aria-hidden />} onClick={() => runQueue(FAT_SCENARIOS.map((s) => s.id))} disabledReason={running ? 'run in progress' : null} testId="fat-run-all" />
        <Btn label="Stop" onClick={() => (cancel.current = true)} disabledReason={running ? null : 'nothing running'} />
        <Btn label="Export CSV" icon={<Download size={13} aria-hidden />} onClick={() => download('autoline360_fat_results.csv', fatResultsToCsv(list, stamp), 'text/csv')} disabledReason={list.length ? null : 'run scenarios first'} />
        <Btn label="Export JSON" icon={<Download size={13} aria-hidden />} onClick={() => download('autoline360_fat_report.json', JSON.stringify(fatReportJson(list, stamp, BUILD), null, 1), 'application/json')} disabledReason={list.length ? null : 'run scenarios first'} />
        <span className="mono" data-testid="fat-summary" style={{ marginLeft: 8 }}>
          {list.length ? `${pass}/${list.length} PASS · ${list.length - pass} not passed` : '0/18 executed'}
        </span>
      </div>
      <div className="cols" style={{ ['--n' as string]: 2, gridTemplateColumns: 'minmax(0,1fr) minmax(0,1.1fr)' }}>
        <Plate title="Scenarios" flush>
          <table className="grid" data-testid="fat-table">
            <thead>
              <tr>
                <th>ID</th>
                <th>Scenario</th>
                <th>Result</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {FAT_SCENARIOS.map((s) => (
                <tr key={s.id} className={focus === s.id ? 'sel' : ''} onClick={() => setFocus(s.id)} style={{ cursor: 'pointer' }}>
                  <td className="mono">{s.id}</td>
                  <td>
                    <b>{s.title}</b>
                    <div style={{ fontSize: 12, color: 'var(--label)' }}>{s.expected}</div>
                  </td>
                  <td>{running === s.id ? <span className="mono">running…</span> : <StatusMark r={results[s.id]} />}</td>
                  <td>
                    <Btn size="sm" label="Run" onClick={() => runQueue([s.id])} disabledReason={running ? 'run in progress' : null} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Plate>
        <Plate title={`${scn.id} · ${scn.title}`} aside={<StatusMark r={res} />}>
          <dl className="alarm-dl">
            <dt>Requirement</dt>
            <dd>{scn.requirement}</dd>
            <dt>Precondition</dt>
            <dd>{scn.precondition}</dd>
            <dt>Steps</dt>
            <dd>
              <ol style={{ margin: 0, paddingLeft: 18 }}>
                {scn.steps.map((st) => (
                  <li key={st}>{st}</li>
                ))}
              </ol>
            </dd>
            <dt>Expected</dt>
            <dd>{scn.expected}</dd>
            <dt>Actual</dt>
            <dd>{res ? res.actual : 'Not executed in this session.'}</dd>
            {res ? (
              <>
                <dt>Evidence</dt>
                <dd className="mono">
                  {res.evidenceId} · trace {res.traceHash} · seed {res.seed} · {fmtTime(res.simDurationMs)} sim
                </dd>
                <dt>State sequence</dt>
                <dd className="mono" style={{ fontSize: 11.5 }}>
                  {res.stateSequence.join(' → ')}
                </dd>
              </>
            ) : null}
          </dl>
          {res ? (
            <table className="grid" style={{ marginTop: 10 }} data-testid="fat-assertions">
              <thead>
                <tr>
                  <th>Assertion</th>
                  <th>Detail</th>
                  <th>Result</th>
                </tr>
              </thead>
              <tbody>
                {res.assertions.map((a, i) => (
                  <tr key={i}>
                    <td>{a.label}</td>
                    <td className="mono" style={{ fontSize: 11, color: 'var(--label)', wordBreak: 'break-word' }}>
                      {a.detail}
                    </td>
                    <td style={{ color: a.pass ? 'var(--run)' : 'var(--fault)', fontWeight: 700 }}>{a.pass ? 'PASS' : 'FAIL'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : null}
        </Plate>
      </div>
    </div>
  );
}
