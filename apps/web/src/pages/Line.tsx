import { CircleCheck, TriangleAlert } from 'lucide-react';
import { HEAD_LIST, MECHANICS, REJECT_REASON_LABEL, STATIONS, STATION_LABEL, nominalNetG, type BottleRecord, type CycleStep, type SimSnapshot, type StationStep } from '@autoline/contracts';
import { useUi } from '../runtime/hooks.ts';
import { recipeOf } from '../scene/CellScene.tsx';
import { Field, Fields, Plate, StateMark, fmtTime } from '../ui/kit.tsx';

const STEPS: CycleStep[] = ['WAIT', 'INDEX', 'SETTLE', 'WORK'];
const STEP_TEXT: Record<CycleStep, string> = {
  WAIT: 'Wait for permissives, infeed and rate limit',
  INDEX: 'Index servo moves 4 pitches',
  SETTLE: 'Load cells settle, register shifts',
  WORK: 'Fill, cap, weigh, inspect and reject in parallel',
};

function StepMark({ v }: { v: StationStep }) {
  return <span className={`step-mark s-${v}`}>{v}</span>;
}

function Cell({ b, nominal, tol }: { b: BottleRecord | null; nominal: number; tol: number }) {
  if (!b) return <td className="reg-cell empty-slot">empty</td>;
  const err = b.netG === null ? null : ((b.netG - nominal) / nominal) * 100;
  return (
    <td className={`reg-cell${b.reject ? ' rej' : ''}`} title={`Bottle ${b.id}, head ${b.head}`}>
      <div className="reg-top">
        <span className="mono">#{b.id}</span>
        {b.reject ? (
          <span className="reg-rej">
            <TriangleAlert size={11} aria-hidden /> {b.reject}
          </span>
        ) : (
          <CircleCheck size={11} aria-label="good so far" color="var(--run)" />
        )}
      </div>
      <dl>
        <dt>tare</dt>
        <dd>{b.tareG === null ? '—' : `${b.tareG.toFixed(1)} g`}</dd>
        <dt>dose</dt>
        <dd>{b.doseMl === null ? (b.filled ? 'filled' : '—') : `${b.doseMl.toFixed(1)} mL`}</dd>
        <dt>net</dt>
        <dd className={err !== null && Math.abs(err) > tol ? 'bad' : ''}>{b.netG === null ? '—' : `${b.netG.toFixed(2)} g`}</dd>
        <dt>torque</dt>
        <dd>{b.capTorque === null ? '—' : `${b.capTorque.toFixed(0)} N·cm`}</dd>
        <dt>vision</dt>
        <dd>{b.visionOk === null ? '—' : b.visionOk ? 'OK' : 'NOK'}</dd>
      </dl>
    </td>
  );
}

function stationStep(s: SimSnapshot, i: number): StationStep | null {
  const st = STATIONS[i];
  if (st === 'FILL') return s.stations.fill;
  if (st === 'CAP') return s.stations.cap;
  if (st === 'DISCHARGE') return s.stations.reject;
  return null;
}

/** Station schematic: the shift register as the controller believes it, one column per station. */
export function Line() {
  const { snap: s } = useUi();
  const r = recipeOf(s);
  const nominal = nominalNetG(r);
  const inStep = s.simulationTimeMs - s.stepEnteredMs;
  return (
    <div className="page">
      <div className="page-head">
        <h1>Line · shift register</h1>
        <StateMark state={s.state} />
        <p>
          Seven station groups of four slots. Each index advances every group one station. The table shows what the controller believes about each bottle; the plant may differ only where a fault was injected.
        </p>
      </div>

      <Plate title="Machine cycle" aside={<span className="mono">{s.lastCycleMs === null ? 'no cycle yet' : `last cycle ${s.lastCycleMs} ms`}</span>}>
        <ol className="cycle-steps" aria-label="Cycle step">
          {STEPS.map((st) => (
            <li key={st} aria-current={s.step === st ? 'step' : undefined}>
              <b>{st}</b>
              <span>{STEP_TEXT[st]}</span>
              {s.step === st ? <span className="mono">{fmtTime(inStep)}</span> : null}
            </li>
          ))}
        </ol>
        <Fields cols={5}>
          <Field k="Cycles" v={s.counters.cycles} />
          <Field k="Rate limit" v={s.setpoints.cycleRateLimit} u="cyc/min" />
          <Field k="Index move" v={MECHANICS.indexMoveMs} u="ms" />
          <Field k="In machine" v={s.plant.bottlesInMachine} />
          <Field k="Skipped doses" v={s.counters.skippedDoses} title="No bottle, no fill" />
        </Fields>
      </Plate>

      <Plate title="Shift register" aside={<span className="mono">{r.id} · nominal net {nominal.toFixed(1)} g ± {r.tolerancePct} %</span>} flush className="mt">
        <div style={{ overflowX: 'auto' }}>
          <table className="grid reg-table" data-testid="register-table">
            <thead>
              <tr>
                <th>Head</th>
                {STATIONS.map((st, i) => {
                  const step = stationStep(s, i);
                  return (
                    <th key={st}>
                      <span className="mono" style={{ color: 'var(--label)' }}>
                        G{i}
                      </span>{' '}
                      {STATION_LABEL[st]}
                      {step ? (
                        <div>
                          <StepMark v={step} />
                        </div>
                      ) : null}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {HEAD_LIST.map((h) => (
                <tr key={h}>
                  <th scope="row" className="mono">
                    {h}
                  </th>
                  {STATIONS.map((st, g) => (
                    <Cell key={st} b={s.register[g]?.[h - 1] ?? null} nominal={nominal} tol={r.tolerancePct} />
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Plate>

      <div className="cols mt" style={{ ['--n' as string]: 2 }}>
        <Plate title="Discharge verification">
          <Fields cols={2}>
            <Field k="Good awaiting outfeed count" v={s.pendingGood} />
            <Field k="Outfeed photoeye" v={s.inputs.DI_OutfeedCount ? 'BLOCKED' : 'clear'} />
            <Field k="Reject chute sensor" v={s.inputs.DI_RejectConfirm ? 'BLOCKED' : 'clear'} />
            <Field k="Reject tray" v={s.plant.rejectTray} u="bottles" />
          </Fields>
          <p style={{ fontSize: 12.5, color: 'var(--label)', marginBottom: 0 }}>
            A reject not seen by the chute sensor within 800 ms aborts the line (ALM-008). A good bottle not counted at the outfeed within 1.5 s raises ALM-009.
          </p>
        </Plate>
        <Plate title="Reject reasons this batch" flush>
          <table className="grid">
            <tbody>
              {Object.entries(s.counters.rejectsByReason).map(([k, v]) => (
                <tr key={k}>
                  <td className="mono">{k}</td>
                  <td>{REJECT_REASON_LABEL[k as keyof typeof REJECT_REASON_LABEL]}</td>
                  <td className="num">{v}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Plate>
      </div>
    </div>
  );
}
