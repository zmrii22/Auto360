import type { ReactNode } from 'react';
import { ArrowRightFromLine, ArrowRightToLine, Disc3, Droplets, ScanEye, Scale } from 'lucide-react';
import { ALARMS, HEAD_LIST, STATIONS, type SimSnapshot, type Station } from '@autoline/contracts';
import { useUi } from '../runtime/hooks.ts';
import { BatchPanel, CommandPanel } from '../hmi/panels.tsx';
import { GuidancePanel, PLAIN_STATE } from '../hmi/guidance.tsx';
import { Plate, STATE_TONE, Sev, StateMark } from '../ui/kit.tsx';

/** Plain station names and pictograms for the operator strip. */
const STATION_UI: Record<Station, { name: string; does: string; icon: ReactNode }> = {
  INFEED: { name: 'Bottles in', does: 'Empty bottles enter', icon: <ArrowRightToLine size={26} aria-hidden /> },
  TARE_IN: { name: 'Empty weight', does: 'Each empty bottle is weighed', icon: <Scale size={26} aria-hidden /> },
  FILL: { name: 'Fill', does: 'Pumps fill the medicine', icon: <Droplets size={26} aria-hidden /> },
  CAP: { name: 'Cap', does: 'Caps are screwed on', icon: <Disc3 size={26} aria-hidden /> },
  TARE_OUT: { name: 'Full weight', does: 'Checks the fill weight', icon: <Scale size={26} aria-hidden /> },
  VISION: { name: 'Camera', does: 'Checks the cap is straight', icon: <ScanEye size={26} aria-hidden /> },
  DISCHARGE: { name: 'Out / reject', does: 'Good out, bad to reject chute', icon: <ArrowRightFromLine size={26} aria-hidden /> },
};

function busy(s: SimSnapshot, st: Station): boolean {
  if (st === 'FILL') return s.stations.fill === 'BUSY';
  if (st === 'CAP') return s.stations.cap === 'BUSY';
  if (st === 'DISCHARGE') return s.stations.reject === 'BUSY';
  if (st === 'INFEED') return s.step === 'INDEX' && s.outputs.DO_InfeedEnable;
  return false;
}

function StationStrip({ s }: { s: SimSnapshot }) {
  return (
    <Plate title="Where the bottles are" aside={<span>Each station holds 4 bottles · moves left to right</span>} flush>
      <ol className="station-strip" data-testid="station-strip">
        {STATIONS.map((st, g) => {
          const u = STATION_UI[st];
          const slots = s.register[g] ?? [];
          const rej = slots.filter((b) => b?.reject).length;
          const active = busy(s, st);
          return (
            <li key={st} className={`${active ? 'busy' : ''}${rej ? ' has-rej' : ''}`}>
              <span className="pict">{u.icon}</span>
              <b>{u.name}</b>
              <span className="does">{u.does}</span>
              <span className="slots" aria-label={`${slots.filter(Boolean).length} bottles, ${rej} marked reject`}>
                {HEAD_LIST.map((h) => {
                  const b = slots[h - 1];
                  return <i key={h} className={!b ? 'slot-empty' : b.reject ? 'slot-rej' : 'slot-good'} title={!b ? 'empty' : b.reject ? `bottle ${b.id}: reject (${b.reject})` : `bottle ${b.id}: good so far`} />;
                })}
              </span>
              <span className="st-status">{active ? 'WORKING' : slots.some(Boolean) ? 'waiting' : 'empty'}</span>
            </li>
          );
        })}
      </ol>
      <p className="strip-legend">
        <i className="slot-good" /> good bottle <i className="slot-rej" /> will be rejected <i className="slot-empty" /> no bottle
      </p>
    </Plate>
  );
}

function AlarmsPlain({ s }: { s: SimSnapshot }) {
  return (
    <Plate title="Problems" aside={<span className="mono">{s.alarms.length}</span>} flush>
      {s.alarms.length === 0 ? (
        <div className="empty">
          <strong>No problems</strong>
          Everything the machine checks is normal.
        </div>
      ) : (
        <ul className="alarms-plain" data-testid="alarms-plain">
          {s.alarms.map((a) => {
            const d = ALARMS[a.id];
            return (
              <li key={a.id} className={a.acknowledged ? '' : 'unack'}>
                <Sev sev={d.severity} />
                <div>
                  <b>{d.title}</b>
                  <span>What to do: {d.operatorAction}</span>
                  <small className="mono">
                    {a.id} · {a.active ? 'still present' : 'gone'} · {a.acknowledged ? 'acknowledged' : 'NOT acknowledged'}
                  </small>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Plate>
  );
}

/** Operator home: plain words, big buttons, one thing to do at a time. */
export function Operator() {
  const { snap: s } = useUi();
  const plain = PLAIN_STATE[s.state];
  const b = s.gmp.batch;
  return (
    <div className="page operator">
      <div className="page-head">
        <h1>Operator</h1>
        <p>The machine in plain words. Engineering detail is on the other pages.</p>
      </div>
      <div className={`op-banner ${STATE_TONE[s.state]}`} role="status" aria-live="polite" data-testid="op-banner">
        <StateMark state={s.state} />
        <div>
          <b>{plain.title}</b>
          <span>{plain.line}</span>
        </div>
        <div className="op-batch">
          {b ? (
            <>
              <span className="mono">{b.batchNo}</span>
              <span>{b.product}</span>
            </>
          ) : (
            <span>No batch loaded</span>
          )}
        </div>
      </div>
      <div className="op-grid">
        <div>
          <GuidancePanel s={s} big />
          <StationStrip s={s} />
          <AlarmsPlain s={s} />
        </div>
        <div>
          <CommandPanel s={s} />
          <BatchPanel s={s} />
        </div>
      </div>
    </div>
  );
}
