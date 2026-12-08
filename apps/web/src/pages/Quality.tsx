import { HEAD_LIST, REJECT_REASONS, REJECT_REASON_LABEL, nominalNetG, type Head, type NozzleStatus, type WeightSample } from '@autoline/contracts';
import { useUi } from '../runtime/hooks.ts';
import { recipeOf } from '../scene/CellScene.tsx';
import { outputRate } from '../hmi/panels.tsx';
import { Field, Fields, Plate, fmtTime, pct } from '../ui/kit.tsx';

const HEAD_INK: Record<Head, string> = { 1: '#1d5c9e', 2: '#7a4a12', 3: '#5b3d86', 4: '#2f6b5a' };

/** One marker shape per nozzle so the chart reads without colour. */
function Mark({ head, x, y, r = 3.2, bad }: { head: Head; x: number; y: number; r?: number; bad?: boolean }) {
  const fill = bad ? '#fff' : HEAD_INK[head];
  const stroke = bad ? '#a5231b' : HEAD_INK[head];
  const sw = bad ? 1.6 : 1;
  switch (head) {
    case 1:
      return <circle cx={x} cy={y} r={r} fill={fill} stroke={stroke} strokeWidth={sw} />;
    case 2:
      return <rect x={x - r} y={y - r} width={r * 2} height={r * 2} fill={fill} stroke={stroke} strokeWidth={sw} />;
    case 3:
      return <path d={`M${x} ${y - r * 1.2}L${x + r * 1.1} ${y + r * 0.9}H${x - r * 1.1}Z`} fill={fill} stroke={stroke} strokeWidth={sw} />;
    case 4:
      return <path d={`M${x} ${y - r * 1.25}L${x + r * 1.25} ${y}L${x} ${y + r * 1.25}L${x - r * 1.25} ${y}Z`} fill={fill} stroke={stroke} strokeWidth={sw} />;
  }
}

function sd(n: NozzleStatus): number | null {
  return n.stats.n > 1 ? Math.sqrt(n.stats.m2 / (n.stats.n - 1)) : null;
}

function WeightChart({ log, nominal, tolPct }: { log: WeightSample[]; nominal: number; tolPct: number }) {
  const W = 1200;
  const H = 280;
  const pad = { l: 56, r: 12, t: 10, b: 24 };
  const tol = (nominal * tolPct) / 100;
  const span = tol * 2.2;
  const lo = nominal - span;
  const hi = nominal + span;
  const pts = log.slice(-160);
  const xOf = (i: number) => pad.l + (i / Math.max(1, 159)) * (W - pad.l - pad.r);
  const yOf = (g: number) => pad.t + (1 - (Math.min(hi, Math.max(lo, g)) - lo) / (hi - lo)) * (H - pad.t - pad.b);
  const grid = [nominal - tol, nominal, nominal + tol];
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label={`Net fill weight of the last ${pts.length} bottles against nominal ${nominal.toFixed(1)} g and ±${tolPct} % limits`} className="svg-diagram" data-testid="weight-chart">
      <rect x={pad.l} y={yOf(nominal + tol)} width={W - pad.l - pad.r} height={yOf(nominal - tol) - yOf(nominal + tol)} fill="#d7eadb" opacity={0.55} />
      {grid.map((g, i) => (
        <g key={g}>
          <line x1={pad.l} x2={W - pad.r} y1={yOf(g)} y2={yOf(g)} stroke={i === 1 ? '#353d45' : '#a5231b'} strokeDasharray={i === 1 ? '' : '5 4'} strokeWidth={1} />
          <text x={pad.l - 6} y={yOf(g) + 4} textAnchor="end" fontSize={11} fill="#353d45">
            {g.toFixed(1)}
          </text>
        </g>
      ))}
      <text x={W - pad.r} y={yOf(nominal + tol) - 4} textAnchor="end" fontSize={10.5} fill="#a5231b">
        upper limit +{tolPct} %
      </text>
      <text x={W - pad.r} y={yOf(nominal - tol) + 13} textAnchor="end" fontSize={10.5} fill="#a5231b">
        lower limit −{tolPct} %
      </text>
      <line x1={pad.l} x2={pad.l} y1={pad.t} y2={H - pad.b} stroke="#6d767f" />
      <text x={12} y={H / 2} fontSize={11} fill="#4d5761" transform={`rotate(-90 12 ${H / 2})`} textAnchor="middle">
        net g
      </text>
      {pts.map((p, i) => (
        <Mark key={p.seq} head={p.head} x={xOf(i)} y={yOf(p.netG)} bad={!p.ok} />
      ))}
      {pts.length === 0 ? (
        <text x={W / 2} y={H / 2} textAnchor="middle" fontSize={13} fill="#4d5761">
          No weighed bottles yet
        </text>
      ) : null}
    </svg>
  );
}

export function Quality() {
  const { snap: s } = useUi();
  const r = recipeOf(s);
  const nominal = nominalNetG(r);
  const tol = (nominal * r.tolerancePct) / 100;
  const k = s.counters;
  const rejTotal = REJECT_REASONS.reduce((a, x) => a + k.rejectsByReason[x], 0);
  const pareto = [...REJECT_REASONS].sort((a, b) => k.rejectsByReason[b] - k.rejectsByReason[a]);
  const o = s.oee;
  return (
    <div className="page">
      <div className="page-head">
        <h1>Quality · fill weight and OEE</h1>
        <p>
          Every bottle is weighed empty and full. Net = gross − tare − nominal cap mass ({r.capMassG} g). In-tolerance results feed closed-loop weight control per nozzle; out-of-tolerance bottles are rejected.
        </p>
      </div>

      <Plate
        title="Net fill weight · last 160 bottles"
        aside={
          <span className="chart-legend">
            {HEAD_LIST.map((h) => (
              <span key={h}>
                <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden>
                  <Mark head={h} x={6} y={6} r={3.6} />
                </svg>
                N{h}
              </span>
            ))}
            <span>
              <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden>
                <Mark head={1} x={6} y={6} r={3.6} bad />
              </svg>
              hollow = rejected
            </span>
          </span>
        }
      >
        <WeightChart log={s.weightLog} nominal={nominal} tolPct={r.tolerancePct} />
      </Plate>

      <div className="cols mt" style={{ ['--n' as string]: 2 }}>
        <Plate title="Nozzles" aside={<span className="mono">weight control {s.setpoints.weightControl ? 'ON' : 'OFF'}</span>} flush>
          <table className="grid" data-testid="nozzle-table">
            <thead>
              <tr>
                <th>Nozzle</th>
                <th style={{ textAlign: 'right' }}>n</th>
                <th style={{ textAlign: 'right' }}>Mean g</th>
                <th style={{ textAlign: 'right' }}>SD g</th>
                <th style={{ textAlign: 'right' }}>Cpk</th>
                <th style={{ textAlign: 'right' }}>Correction</th>
                <th style={{ textAlign: 'right' }}>Rej. in a row</th>
              </tr>
            </thead>
            <tbody>
              {s.nozzles.map((n) => {
                const sigma = sd(n);
                const cpk = sigma && sigma > 0 ? Math.min(nominal + tol - n.stats.mean, n.stats.mean - (nominal - tol)) / (3 * sigma) : null;
                return (
                  <tr key={n.head}>
                    <td>
                      <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden style={{ marginRight: 6 }}>
                        <Mark head={n.head} x={6} y={6} r={3.6} />
                      </svg>
                      N{n.head}
                    </td>
                    <td className="num">{n.stats.n}</td>
                    <td className="num">{n.stats.n ? n.stats.mean.toFixed(2) : '—'}</td>
                    <td className="num">{sigma === null ? '—' : sigma.toFixed(3)}</td>
                    <td className="num" style={{ fontWeight: 600, color: cpk !== null && cpk < 1.33 ? 'var(--warn)' : undefined }}>
                      {cpk === null ? '—' : cpk.toFixed(2)}
                      {cpk !== null && cpk < 1.33 ? ' low' : ''}
                    </td>
                    <td className="num">
                      {n.correction >= 1 ? '+' : ''}
                      {((n.correction - 1) * 100).toFixed(2)} %
                    </td>
                    <td className="num" style={{ color: n.consecutiveRejects ? 'var(--fault)' : undefined }}>
                      {n.consecutiveRejects}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p style={{ fontSize: 12, color: 'var(--label)', margin: 8 }}>
            Correction is clamped at ±6 %; reaching the clamp holds the line (ALM-011). Four rejects in a row on one nozzle also hold it (ALM-010). Cpk below 1.33 is flagged.
          </p>
        </Plate>
        <div>
          <Plate title="OEE · this batch" aside={<span className="mono">{pct(o.oee)}</span>}>
            <Fields cols={3}>
              <Field k="Availability" v={pct(o.availability)} big />
              <Field k="Performance" v={pct(o.performance)} big />
              <Field k="Quality" v={pct(o.quality)} big />
              <Field k="Running" v={fmtTime(o.runMs)} />
              <Field k="Held" v={fmtTime(o.heldMs)} />
              <Field k="Suspended" v={fmtTime(o.suspendedMs)} />
              <Field k="Down" v={fmtTime(o.downMs)} />
              <Field k="Planned" v={fmtTime(o.plannedMs)} />
              <Field k="Rate" v={outputRate(s).toFixed(0)} u={`/ ${r.idealBpm} bpm`} />
            </Fields>
          </Plate>
          <Plate title="Reject pareto" aside={<span className="mono">{rejTotal} total</span>} flush className="mt">
            <table className="grid" data-testid="pareto">
              <tbody>
                {pareto.map((x) => {
                  const v = k.rejectsByReason[x];
                  return (
                    <tr key={x}>
                      <td style={{ width: '38%' }}>{REJECT_REASON_LABEL[x]}</td>
                      <td>
                        <div className="bar" aria-hidden>
                          <i style={{ width: rejTotal ? `${(v / rejTotal) * 100}%` : '0%' }} />
                        </div>
                      </td>
                      <td className="num" style={{ width: 60 }}>
                        {v}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </Plate>
        </div>
      </div>
    </div>
  );
}
