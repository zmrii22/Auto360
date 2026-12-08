import { useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import { FAULT_LABELS, IO_DICTIONARY, ioDictionaryCsv, type FaultKind, type IoTag, type SignalClass, type SimSnapshot } from '@autoline/contracts';
import { useUi } from '../runtime/hooks.ts';
import { COMPONENTS } from '../scene/components.ts';
import { Bool, Btn, Plate, download, fmtTime, fmtVal } from '../ui/kit.tsx';

/** Which injected faults currently distort a given tag. */
function faultsFor(tag: IoTag, active: FaultKind[]): string[] {
  return Object.values(COMPONENTS)
    .filter((c) => c.tags.includes(tag))
    .flatMap((c) => c.faults)
    .filter((f, i, a) => active.includes(f) && a.indexOf(f) === i)
    .map((f) => FAULT_LABELS[f].label);
}

type SortKey = 'tag' | 'class' | 'last';

export function IoDiagnostics() {
  const { snap: s } = useUi();
  const [q, setQ] = useState('');
  const [cls, setCls] = useState<SignalClass | 'ALL'>('ALL');
  const [onlyTrue, setOnlyTrue] = useState(false);
  const [sort, setSort] = useState<SortKey>('tag');

  const rows = useMemo(() => {
    const val = (t: IoTag) => (t in s.inputs ? s.inputs[t as keyof SimSnapshot['inputs']] : s.outputs[t as keyof SimSnapshot['outputs']]);
    const list = IO_DICTIONARY.filter((d) => (cls === 'ALL' || d.signalClass === cls) && (q === '' || `${d.tag} ${d.meaning}`.toLowerCase().includes(q.toLowerCase())))
      .map((d) => ({ d, v: val(d.tag), last: s.lastTransitionMs[d.tag] }))
      .filter((r) => !onlyTrue || r.v === true || (typeof r.v === 'number' && r.v !== 0));
    if (sort === 'last') list.sort((a, b) => (b.last ?? -1) - (a.last ?? -1));
    else if (sort === 'class') list.sort((a, b) => a.d.signalClass.localeCompare(b.d.signalClass));
    return list;
  }, [s, q, cls, onlyTrue, sort]);

  const th = (k: SortKey, label: string) => (
    <th aria-sort={sort === k ? 'descending' : 'none'}>
      <button type="button" onClick={() => setSort(k)}>
        {label}
        {sort === k ? ' ▾' : ''}
      </button>
    </th>
  );

  return (
    <div className="page">
      <div className="page-head">
        <h1>I/O diagnostics</h1>
        <p>Logical tags only. These are not rack addresses or validated wiring. Every value is read from the current controller snapshot.</p>
        <span className="spacer" />
        <Btn label="Export CSV" size="sm" icon={<Download size={13} aria-hidden />} onClick={() => download('autoline360_io_dictionary.csv', ioDictionaryCsv(), 'text/csv')} />
      </div>
      <Plate
        title="Signals"
        aside={
          <span className="mono">
            {rows.length}/{IO_DICTIONARY.length}
          </span>
        }
        flush
      >
        <div style={{ display: 'flex', gap: 12, padding: '8px 12px', borderBottom: '1px solid var(--rule)', flexWrap: 'wrap', alignItems: 'center' }}>
          <label className="sr-only" htmlFor="io-q">
            Filter tags
          </label>
          <input id="io-q" type="search" placeholder="Filter tag or meaning…" value={q} onChange={(e) => setQ(e.target.value)} style={{ maxWidth: 280 }} data-testid="io-filter" />
          <div className="seg" role="group" aria-label="Signal class">
            {(['ALL', 'DI', 'DO', 'AI', 'AO'] as const).map((c) => (
              <button key={c} type="button" aria-pressed={cls === c} onClick={() => setCls(c)}>
                {c}
              </button>
            ))}
          </div>
          <label className="check">
            <input type="checkbox" checked={onlyTrue} onChange={(e) => setOnlyTrue(e.target.checked)} /> Only TRUE / non-zero
          </label>
        </div>
        <div style={{ maxHeight: 'calc(100vh - 290px)', overflow: 'auto' }}>
          <table className="grid" data-testid="io-table">
            <thead>
              <tr>
                {th('tag', 'Tag')}
                {th('class', 'Class')}
                <th>Type</th>
                <th>Value</th>
                <th>Meaning</th>
                <th>Simulated source</th>
                {th('last', 'Last change')}
                <th>Forced / fault</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={8}>
                    <div className="empty">No tags match this filter.</div>
                  </td>
                </tr>
              ) : (
                rows.map(({ d, v, last }) => {
                  const f = faultsFor(d.tag, s.plant.activeFaults);
                  return (
                    <tr key={d.tag}>
                      <td className="tag">{d.tag}</td>
                      <td className="mono">{d.signalClass}</td>
                      <td className="mono">{d.iecType}</td>
                      <td>{typeof v === 'boolean' ? <Bool v={v} /> : <span className="mono">{fmtVal(v)}{d.unit ? ` ${d.unit}` : ''}</span>}</td>
                      <td>{d.meaning}</td>
                      <td style={{ color: 'var(--label)' }}>{d.simulatedSource}</td>
                      <td className="num">{last === undefined ? '—' : fmtTime(last)}</td>
                      <td style={{ color: f.length ? 'var(--fault)' : 'var(--label)', fontWeight: f.length ? 600 : 400 }}>{f.length ? f.join(', ') : 'none'}</td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </Plate>
    </div>
  );
}
