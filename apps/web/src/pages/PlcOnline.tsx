import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Binary, Braces, CircleDot, FileCode2, ListTree, Plus, Table2, X } from 'lucide-react';
import type { SimSnapshot } from '@autoline/contracts';
import { runtime } from '../runtime/runtime.ts';
import { POUS, POU_GROUPS } from '../plc/sources.ts';
import { caseLabel, tokenize, type Tok } from '../plc/st.ts';
import { SOURCE_LABEL, knownNames, qualify, resolve, type MonValue } from '../plc/monitor.ts';
import { RUNGS, closed, type Contact, type Elem, type Rung } from '../plc/ladder.ts';
import { fmtTime } from '../ui/kit.tsx';

/** Online values refresh at 5 Hz, like an IDE monitor, not every frame. */
const read = () => ({ s: runtime.latest(), paused: runtime.ui.get().paused });

function useSampled(ms = 200): { s: SimSnapshot; paused: boolean } {
  const [v, setV] = useState(read);
  useEffect(() => {
    const id = window.setInterval(() => setV(read()), ms);
    return () => window.clearInterval(id);
  }, [ms]);
  return v;
}

const TOKEN_CACHE = new Map<string, Tok[][]>();
function linesOf(name: string, text: string): Tok[][] {
  let l = TOKEN_CACHE.get(name);
  if (!l) {
    l = tokenize(text);
    TOKEN_CACHE.set(name, l);
  }
  return l;
}

const DEFAULT_WATCH = [
  'GVL_HMI.eState',
  'eStep',
  'xBasicOk',
  'xHomed',
  'GVL_IO.DO_IndexStart',
  'GVL_IO.DI_IndexInPosition',
  'GVL_IO.DO_NozzleDive',
  'GVL_IO.AO_PumpVolume_1',
  'GVL_HMI.astNozzle[1].rCorrection',
  'GVL_HMI.stCounters.udiGood',
  'GVL_IO.AI_TankLevel',
  'GVL_IO.DO_TankInletValve',
];

function MonBox({ v }: { v: MonValue }) {
  return (
    <span className={`mon mon-${v.source}${v.bool === true ? ' on' : v.bool === false ? ' off' : ''}`} title={`${v.type} · ${SOURCE_LABEL[v.source]}`}>
      {v.text}
    </span>
  );
}

/** Which value a CASE selector has, for highlighting the active branch. */
function activeCase(enumLit: string, s: SimSnapshot): boolean {
  const [type, val] = enumLit.split('.');
  if (type === 'E_PackMLState') return s.state === val;
  if (type === 'E_CycleStep') return s.step === val;
  return false;
}

function CodeView({ pou, s, onWatch }: { pou: (typeof POUS)[number]; s: SimSnapshot; onWatch: (name: string) => void }) {
  const lines = linesOf(pou.name, pou.text);
  return (
    <div className="st-code" role="region" aria-label={`${pou.name} source with online values`} data-testid="st-code">
      {lines.map((line, n) => {
        const label = caseLabel(line);
        const active = label !== null && activeCase(label, s);
        return (
          <div key={n} className={`st-line${active ? ' active' : ''}`}>
            <span className="ln">{n + 1}</span>
            <span className="src">
              {line.map((t, k) => {
                if (t.k !== 'id') return t.s ? <span key={k} className={`t-${t.k}`}>{t.s}</span> : null;
                const v = resolve(t.s, pou.name, s);
                return (
                  <span key={k}>
                    <button type="button" className={`t-id${v ? ' known' : ''}`} onClick={() => v && onWatch(qualify(t.s, pou.name))} title={v ? 'Add to watch list' : undefined} tabIndex={v ? 0 : -1}>
                      {t.s}
                    </button>
                    {v ? <MonBox v={v} /> : null}
                  </span>
                );
              })}
              {active ? <span className="case-flag">◀ active</span> : null}
            </span>
          </div>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------- ladder

const CW = 118;
const RH = 62;
const TOP = 30;

function widthOf(e: Elem): number {
  return e.kind === 'par' ? Math.max(...e.branches.map((b) => b.length)) : 1;
}

function rowsOf(r: Rung): number {
  return Math.max(1, ...r.elems.map((e) => (e.kind === 'par' ? e.branches.length : 1)));
}

function Wire({ x1, y1, x2, y2, on }: { x1: number; y1: number; x2: number; y2: number; on: boolean }) {
  return <line x1={x1} y1={y1} x2={x2} y2={y2} className={on ? 'w on' : 'w'} />;
}

function ContactSym({ c, x, y, pin, s }: { c: Contact; x: number; y: number; pin: boolean; s: SimSnapshot }) {
  const isClosed = closed(c, s);
  const pout = pin && isClosed;
  const cx = x + CW / 2;
  const out: ReactNode[] = [];
  if (c.kind === 'cmp') {
    out.push(<Wire key="l" x1={x} y1={y} x2={cx - 56} y2={y} on={pin} />, <Wire key="r" x1={cx + 56} y1={y} x2={x + CW} y2={y} on={pout} />);
    out.push(<rect key="b" x={cx - 56} y={y - 13} width={112} height={26} className={isClosed ? 'cmp on' : 'cmp'} />);
    out.push(
      <text key="t" x={cx} y={y + 4} className="cmp-t" textAnchor="middle">
        {c.label}
      </text>,
    );
  } else {
    out.push(<Wire key="l" x1={x} y1={y} x2={cx - 9} y2={y} on={pin} />, <Wire key="r" x1={cx + 9} y1={y} x2={x + CW} y2={y} on={pout} />);
    if (isClosed) out.push(<rect key="f" x={cx - 9} y={y - 12} width={18} height={24} className="fill" />);
    out.push(<line key="a" x1={cx - 9} y1={y - 13} x2={cx - 9} y2={y + 13} className="bar" />, <line key="b" x1={cx + 9} y1={y - 13} x2={cx + 9} y2={y + 13} className="bar" />);
    if (c.kind === 'nc') out.push(<line key="n" x1={cx - 13} y1={y + 13} x2={cx + 13} y2={y - 13} className="bar" />);
    out.push(
      <text key="t" x={cx} y={y - 19} className="lbl" textAnchor="middle">
        {c.label}
      </text>,
    );
  }
  out.push(
    <text key="v" x={cx} y={y + 27} className={isClosed ? 'val on' : 'val'} textAnchor="middle">
      {c.kind === 'cmp' ? (isClosed ? 'TRUE' : 'FALSE') : c.get(s) ? 'TRUE' : 'FALSE'}
      {c.kind === 'nc' ? ' (NC)' : ''}
    </text>,
  );
  return <g>{out}</g>;
}

function LadderRung({ r, n, s }: { r: Rung; n: number; s: SimSnapshot }) {
  const cols = r.elems.reduce((a, e) => a + widthOf(e), 0);
  const rows = rowsOf(r);
  const W = 20 + (cols + 1) * CW + 20;
  const H = TOP + rows * RH;
  const y0 = TOP + 14;
  const parts: ReactNode[] = [];
  let x = 20;
  let p = true;
  r.elems.forEach((e, i) => {
    if (e.kind !== 'par') {
      parts.push(<ContactSym key={i} c={e} x={x} y={y0} pin={p} s={s} />);
      p = p && closed(e, s);
      x += CW;
      return;
    }
    const w = widthOf(e) * CW;
    const yLast = y0 + (e.branches.length - 1) * RH;
    parts.push(<Wire key={`${i}-vl`} x1={x} y1={y0} x2={x} y2={yLast} on={p} />);
    let any = false;
    e.branches.forEach((b, bi) => {
      const y = y0 + bi * RH;
      let pb = p;
      b.forEach((c, ci) => {
        parts.push(<ContactSym key={`${i}-${bi}-${ci}`} c={c} x={x + ci * CW} y={y} pin={pb} s={s} />);
        pb = pb && closed(c, s);
      });
      if (b.length * CW < w) parts.push(<Wire key={`${i}-${bi}-pad`} x1={x + b.length * CW} y1={y} x2={x + w} y2={y} on={pb} />);
      any = any || pb;
    });
    parts.push(<Wire key={`${i}-vr`} x1={x + w} y1={y0} x2={x + w} y2={yLast} on={any} />);
    p = any;
    x += w;
  });
  const coil = r.coil.get(s);
  const cx = x + CW / 2;
  parts.push(<Wire key="cw" x1={x} y1={y0} x2={cx - 14} y2={y0} on={p} />);
  parts.push(<path key="c1" d={`M ${cx - 6} ${y0 - 14} A 16 16 0 0 0 ${cx - 6} ${y0 + 14}`} className={coil ? 'coil on' : 'coil'} />);
  parts.push(<path key="c2" d={`M ${cx + 6} ${y0 - 14} A 16 16 0 0 1 ${cx + 6} ${y0 + 14}`} className={coil ? 'coil on' : 'coil'} />);
  parts.push(
    <text key="cl" x={cx} y={y0 - 19} className="lbl" textAnchor="middle">
      {r.coil.label}
    </text>,
    <text key="cv" x={cx} y={y0 + 27} className={coil ? 'val on' : 'val'} textAnchor="middle">
      {coil ? 'TRUE' : 'FALSE'}
    </text>,
    <Wire key="cr" x1={cx + 14} y1={y0} x2={W - 20} y2={y0} on={false} />,
  );
  return (
    <section className="rung" aria-label={`Network ${n}: ${r.title}`}>
      <header>
        <b>Network {n}</b> {r.title} <span className="mono">{r.st}</span>
        {r.coil.internal ? <span className="mono"> · internal flag</span> : null}
      </header>
      <p>{r.comment}</p>
      <div className="rung-scroll">
      <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} role="img" aria-label={`${r.coil.label} is ${coil ? 'TRUE' : 'FALSE'}`}>
        <line x1={20} y1={TOP - 6} x2={20} y2={H - 4} className="rail" />
        <line x1={W - 20} y1={TOP - 6} x2={W - 20} y2={H - 4} className="rail" />
        {parts}
      </svg>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- page

export function PlcOnline() {
  const { s, paused } = useSampled();
  const [file, setFile] = useState('PRG_Main');
  const [view, setView] = useState<'st' | 'ld'>('st');
  const [watch, setWatch] = useState<string[]>(DEFAULT_WATCH);
  const [pick, setPick] = useState('');
  const pou = POUS.find((p) => p.name === file) ?? POUS[0]!;
  const names = useMemo(() => knownNames().filter((n) => !watch.includes(n)), [watch]);
  const addWatch = (n: string) => setWatch((w) => (w.includes(n) ? w : [...w, n]));

  return (
    <div className="page plc-page">
      <div className="page-head">
        <h1>PLC online</h1>
        <p>
          The project as a PLC programmer sees it: the real Structured Text from <code>plc/codesys</code>, a ladder view of key rungs, and live values.
        </p>
      </div>
      <div className="note warn" role="note" data-testid="plc-disclaimer">
        <b>Simulated online view, not connected to a PLC.</b> The ST code is shown, not executed. Values come from the TypeScript controller and are matched to ST names; names without a value box have no equivalent in the snapshot. PLC_RUNTIME_VALIDATION=NOT_VERIFIED.
      </div>

      <div className="plc-bar" aria-label="Controller status">
        <span>
          <CircleDot size={13} aria-hidden /> Device <b>OLF-4 virtual controller</b>
        </span>
        <span>
          Application <b>Application</b>
        </span>
        <span className={paused ? 'plc-run stop' : 'plc-run'} data-testid="plc-run">
          {paused ? '■ STOP (sim paused)' : '▶ RUN'}
        </span>
        <span>
          Task <b>MainTask</b> · cyclic <b className="mono">T#20MS</b> · <b>PRG_Main</b>
        </span>
        <span>
          Cycle count <b className="mono">{s.tick}</b>
        </span>
        <span>
          Up time <b className="mono">{fmtTime(s.simulationTimeMs)}</b>
        </span>
        <span>
          Machine cycle <b className="mono">{s.lastCycleMs === null ? '—' : `${s.lastCycleMs} ms`}</b>
        </span>
      </div>

      <div className="plc-grid">
        <nav className="plate pou-tree" aria-label="POUs">
          <header className="plate-head">
            <h2>
              <ListTree size={13} aria-hidden /> Devices · POUs
            </h2>
          </header>
          {POU_GROUPS.map((g) => (
            <div key={g}>
              <div className="pou-group">{g}</div>
              {POUS.filter((p) => p.group === g).map((p) => (
                <button key={p.name} type="button" className="pou" aria-current={p.name === file ? 'true' : undefined} onClick={() => setFile(p.name)} data-testid={`pou-${p.name}`}>
                  {p.group === 'Programs' ? <FileCode2 size={13} aria-hidden /> : p.group === 'Function blocks' ? <Braces size={13} aria-hidden /> : p.group === 'Global variables' ? <Table2 size={13} aria-hidden /> : <Binary size={13} aria-hidden />}
                  {p.name}
                </button>
              ))}
            </div>
          ))}
        </nav>

        <section className="plate plc-editor" aria-label="Editor">
          <header className="plate-head">
            <div className="seg" role="group" aria-label="Editor view">
              <button type="button" aria-pressed={view === 'st'} onClick={() => setView('st')} data-testid="view-st">
                Structured Text
              </button>
              <button type="button" aria-pressed={view === 'ld'} onClick={() => setView('ld')} data-testid="view-ld">
                Ladder (key rungs)
              </button>
            </div>
            <div className="aside mono">{view === 'st' ? `${pou.name}.st · ${linesOf(pou.name, pou.text).length} lines` : `${RUNGS.length} networks`}</div>
          </header>
          {view === 'st' ? (
            <CodeView pou={pou} s={s} onWatch={addWatch} />
          ) : (
            <div className="ladder" data-testid="ladder">
              <p className="ladder-legend">
                Thick line = power flow. Filled contact = closed. The coil shows the controller's actual output, so a rung that did not match the code would contradict its own power flow.
              </p>
              {RUNGS.map((r, i) => (
                <LadderRung key={r.id} r={r} n={i + 1} s={s} />
              ))}
            </div>
          )}
        </section>

        <section className="plate watch" aria-label="Watch list">
          <header className="plate-head">
            <h2>Watch 1</h2>
            <span className="aside mono">{watch.length} vars</span>
          </header>
          <div className="watch-add">
            <select value={pick} onChange={(e) => setPick(e.target.value)} aria-label="Variable to add">
              <option value="">Add variable…</option>
              {names.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="btn sm"
              onClick={() => {
                if (pick) addWatch(pick);
                setPick('');
              }}
              aria-label="Add to watch list"
            >
              <Plus size={13} aria-hidden />
            </button>
          </div>
          <table className="grid watch-table" data-testid="watch-table">
            <thead>
              <tr>
                <th>Expression</th>
                <th>Type</th>
                <th>Value</th>
                <th aria-label="Remove" />
              </tr>
            </thead>
            <tbody>
              {watch.map((n) => {
                const v = resolve(n, 'PRG_Main', s);
                return (
                  <tr key={n}>
                    <td className="mono">{n}</td>
                    <td className="mono">{v?.type ?? '?'}</td>
                    <td>{v ? <MonBox v={v} /> : <span className="mono">—</span>}</td>
                    <td>
                      <button type="button" className="btn sm ghost" onClick={() => setWatch((w) => w.filter((x) => x !== n))} aria-label={`Remove ${n}`}>
                        <X size={12} aria-hidden />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="watch-note">Click any underlined variable in the code to add it. Value box borders: solid = I/O image, dashed = controller variable, dotted = derived.</p>
        </section>
      </div>
    </div>
  );
}
