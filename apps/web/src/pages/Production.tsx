import { useMemo } from 'react';
import { runtime, type HistorySample } from '../runtime/runtime.ts';
import { useUi } from '../runtime/hooks.ts';
import { throughput } from '../hmi/panels.tsx';
import { Btn, Field, Fields, Plate, fmtTime } from '../ui/kit.tsx';

const SERIES = [
  { key: 'a' as const, label: 'Lane A', color: '#2a62a8' },
  { key: 'b' as const, label: 'Lane B', color: '#7a4ea3' },
  { key: 'rej' as const, label: 'Reject', color: '#8f5600' },
];

function niceStep(raw: number): number {
  const mag = 10 ** Math.floor(Math.log10(Math.max(1, raw)));
  const n = raw / mag;
  return Math.max(1, (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * mag);
}

/** Push direct labels apart so they never overlap (min gap in px). */
function spreadLabels(ys: number[], gap: number): number[] {
  // Lowest label keeps its place; the others move up, away from the time axis.
  const order = ys.map((v, i) => ({ v, i })).sort((a, b) => b.v - a.v);
  for (let k = 1; k < order.length; k++) order[k]!.v = Math.min(order[k]!.v, order[k - 1]!.v - gap);
  const out: number[] = [];
  for (const o of order) out[o.i] = o.v;
  return out;
}

/** Cumulative counts vs sim time, with FAULT periods shaded and direct labels. */
function TrendChart({ data }: { data: HistorySample[] }) {
  const W = 900;
  const H = 260;
  const P = { l: 44, r: 70, t: 14, b: 30 };
  const lastS = data.at(-1);
  if (data.length < 2 || !lastS || lastS.a + lastS.b + lastS.rej === 0) {
    return (
      <div className="empty">
        <strong>No confirmed output yet</strong>
        The trend samples once per simulated second and plots exit-confirmed counts. Start the machine to see them accumulate.
      </div>
    );
  }
  const t0 = data[0]!.t;
  const t1 = data.at(-1)!.t;
  const ticks = 4;
  const peak = Math.max(4, ...data.map((d) => Math.max(d.a, d.b, d.rej)));
  const step = niceStep(peak / ticks);
  const maxY = step * Math.ceil(peak / step);
  const x = (t: number) => P.l + ((t - t0) / Math.max(1, t1 - t0)) * (W - P.l - P.r);
  const y = (v: number) => H - P.b - (v / maxY) * (H - P.t - P.b);
  const faults: Array<[number, number]> = [];
  let start: number | null = null;
  for (const d of data) {
    if (d.state === 'FAULT' && start === null) start = d.t;
    if (d.state !== 'FAULT' && start !== null) {
      faults.push([start, d.t]);
      start = null;
    }
  }
  if (start !== null) faults.push([start, t1]);
  const last = data.at(-1)!;
  const labelY = spreadLabels(SERIES.map((s) => y(last[s.key]) + 4), 13);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label={`Cumulative counts: A ${last.a}, B ${last.b}, reject ${last.rej}`} className="svg-diagram">
      {faults.map(([a, b]) => (
        <g key={a}>
          <rect x={x(a)} y={P.t} width={Math.max(2, x(b) - x(a))} height={H - P.t - P.b} fill="#f5d6d2" />
          <text x={x(a) + 3} y={P.t + 11} fontSize="10" fill="#a5231b" fontWeight={700}>
            FAULT
          </text>
        </g>
      ))}
      {Array.from({ length: Math.round(maxY / step) + 1 }, (_, i) => {
        const v = step * i;
        return (
          <g key={i}>
            <line x1={P.l} x2={W - P.r} y1={y(v)} y2={y(v)} stroke="#c9cfd5" />
            <text x={P.l - 6} y={y(v) + 4} fontSize="10.5" textAnchor="end" fill="#4d5761">
              {v}
            </text>
          </g>
        );
      })}
      <line x1={P.l} x2={W - P.r} y1={H - P.b} y2={H - P.b} stroke="#6d767f" />
      <text x={P.l} y={H - 10} fontSize="10.5" fill="#4d5761">
        {fmtTime(t0)}
      </text>
      <text x={W - P.r} y={H - 10} fontSize="10.5" fill="#4d5761" textAnchor="end">
        {fmtTime(t1)} sim time
      </text>
      {SERIES.map((s, i) => (
        <g key={s.key}>
          <polyline fill="none" stroke={s.color} strokeWidth={2} points={data.map((d) => `${x(d.t).toFixed(1)},${y(d[s.key]).toFixed(1)}`).join(' ')} />
          <text x={W - P.r + 6} y={labelY[i]} fontSize="11" fill={s.color} fontWeight={700}>
            {s.label} {last[s.key]}
          </text>
        </g>
      ))}
    </svg>
  );
}

export function Production() {
  const { snap: s, version } = useUi();
  const k = s.counters;
  const done = k.acceptedA + k.acceptedB + k.rejected;
  const total = s.uptimeMs + s.downtimeMs;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const data = useMemo(() => [...runtime.history], [version]);
  return (
    <div className="page">
      <div className="page-head">
        <h1>Production</h1>
        <p>Counts are committed only on exit-sensor confirmation. Times are simulated time, not wall-clock time.</p>
        <span className="spacer" />
        <Btn label="Reset counters" size="sm" onClick={() => runtime.send({ type: 'RESET_COUNTERS' })} disabledReason={['RUNNING', 'PRECHECK', 'STOPPING'].includes(s.machineState) ? 'stop the machine first' : null} />
      </div>
      <Plate title="Shift summary" flush>
        <Fields cols={6}>
          <Field k="Accepted A" v={k.acceptedA} big />
          <Field k="Accepted B" v={k.acceptedB} big />
          <Field k="Rejected" v={k.rejected} big />
          <Field k="Yield" v={done ? (((k.acceptedA + k.acceptedB) / done) * 100).toFixed(1) : '—'} u="%" big />
          <Field k="Throughput" v={throughput(s).toFixed(1)} u="/min" big />
          <Field k="Availability" v={total ? ((s.uptimeMs / total) * 100).toFixed(1) : '—'} u="%" big />
          <Field k="Uptime (RUNNING)" v={fmtTime(s.uptimeMs)} />
          <Field k="Downtime (FAULT)" v={fmtTime(s.downtimeMs)} />
          <Field k="Rerouted (lane full)" v={k.rerouted} />
          <Field k="Ambiguous" v={k.ambiguous} />
          <Field k="Purged slots" v={k.purged} />
          <Field k="Untracked exits" v={k.untrackedExits} />
        </Fields>
      </Plate>
      <Plate title="Cumulative output" aside={<span>{data.length} samples · 1 Hz</span>} className="mt">
        <TrendChart data={data} />
      </Plate>
      <div className="cols mt" style={{ ['--n' as string]: 3, marginTop: 12 }}>
        {(['A', 'B', 'REJECT'] as const).map((lane) => {
          const n = s.plant.bins[lane];
          const cap = lane === 'A' ? s.config.laneCapacityA : lane === 'B' ? s.config.laneCapacityB : null;
          return (
            <Plate key={lane} title={`Bin ${lane}`} aside={<span className="mono">{cap ? `${n}/${cap}` : n}</span>}>
              <div className="bar" aria-label={`Bin ${lane} level`}>
                <i style={{ width: cap ? `${Math.min(100, (n / cap) * 100)}%` : `${Math.min(100, n * 2.5)}%`, background: cap && n >= cap ? 'var(--fault-fill)' : undefined }} />
              </div>
              <div className="btn-row" style={{ marginTop: 10 }}>
                <Btn size="sm" label={`Empty bin ${lane}`} onClick={() => runtime.send({ type: 'EMPTY_BIN', lane })} disabledReason={n === 0 ? 'bin empty' : null} />
              </div>
            </Plate>
          );
        })}
      </div>
    </div>
  );
}
