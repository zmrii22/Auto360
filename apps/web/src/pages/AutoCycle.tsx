import { LAYOUT, type SimSnapshot } from '@autoline/contracts';
import { useUi } from '../runtime/hooks.ts';
import { CommandPanel, CountersPanel, throughput } from '../hmi/panels.tsx';
import { Field, Fields, Plate, StateMark } from '../ui/kit.tsx';

const SX = 150; // px per metre
const OX = 40;
const OY = 150;

/** Top-view line schematic drawn from the snapshot: plant truth and controller belief side by side. */
export function LineSchematic({ s }: { s: SimSnapshot }) {
  const x = (m: number) => OX + m * SX;
  const sensor = (m: number, on: boolean, label: string, y = OY) => (
    <g key={label}>
      <line x1={x(m)} y1={y - 42} x2={x(m)} y2={y + 42} stroke={on ? '#d9901c' : '#a5231b'} strokeWidth={on ? 3 : 1} strokeDasharray={on ? undefined : '4 3'} />
      <rect x={x(m) - 6} y={y - 52} width={12} height={10} fill={on ? '#d9901c' : '#e9ecef'} stroke="#14181c" />
      <text x={x(m)} y={y - 58} textAnchor="middle" fontSize="11" fontWeight={600}>
        {label}
      </text>
      <text x={x(m)} y={y + 58} textAnchor="middle" fontSize="10" fill="#4d5761">
        {on ? 'TRUE' : 'FALSE'}
      </text>
    </g>
  );
  const laneY = (s2: number) => OY + 34 + s2 * 120;
  const cls: Record<string, string> = { A: '#2a62a8', B: '#7a4ea3', UNKNOWN: '#b58c5c', AMBIGUOUS: '#6b7178' };
  const W = x(LAYOUT.conveyorEnd) + 110;

  return (
    <svg viewBox={`0 0 ${W} 320`} width="100%" role="img" aria-label="Line schematic, top view" className="svg-diagram" style={{ background: '#f4f6f7', border: '1px solid var(--rule)' }}>
      {/* belt */}
      <rect x={x(0)} y={OY - 30} width={LAYOUT.conveyorEnd * SX} height={60} fill={s.outputs.DO_ConveyorRun ? '#3a4147' : '#4d555d'} />
      <text x={x(0)} y={OY - 70} fontSize="11" fill="#4d5761">
        CV1 · {s.inputs.AI_ActualSpeed.toFixed(2)} m/s · ref {s.outputs.AO_SpeedRef.toFixed(2)}
      </text>
      {/* lanes */}
      {(['A', 'B'] as const).map((l) => {
        const m = l === 'A' ? LAYOUT.diverterAX : LAYOUT.diverterBX;
        const full = l === 'A' ? s.inputs.DI_LaneA_Full : s.inputs.DI_LaneB_Full;
        const ext = l === 'A' ? s.plant.cylA : s.plant.cylB;
        return (
          <g key={l}>
            <rect x={x(m) - 26} y={OY + 30} width={52} height={120} fill="#c9ced3" stroke="#6d767f" />
            <rect x={x(m) - 34} y={OY + 152} width={68} height={22} fill={full ? '#f5d6d2' : '#e9ecef'} stroke={full ? '#a5231b' : '#6d767f'} />
            <text x={x(m)} y={OY + 167} textAnchor="middle" fontSize="11" fontWeight={600}>
              BIN {l} {s.plant.bins[l]}/{l === 'A' ? s.config.laneCapacityA : s.config.laneCapacityB}
              {full ? ' FULL' : ''}
            </text>
            {/* pusher */}
            <rect x={x(m) - 24} y={OY - 44 + ext * 60} width={48} height={6} fill="#14181c" />
            <text x={x(m)} y={OY - 70} textAnchor="middle" fontSize="11" fontWeight={600}>
              DIV {l} {ext > 0.95 ? 'EXT' : ext < 0.05 ? 'HOME' : 'MOVING'}
            </text>
            <line x1={x(m) - 30} x2={x(m) + 30} y1={laneY(LAYOUT.laneExitSensorAt / LAYOUT.laneLength)} y2={laneY(LAYOUT.laneExitSensorAt / LAYOUT.laneLength)} stroke={(l === 'A' ? s.inputs.DI_PE_ExitA : s.inputs.DI_PE_ExitB) ? '#d9901c' : '#a5231b'} strokeDasharray="4 3" />
          </g>
        );
      })}
      {sensor(LAYOUT.peEntryX, s.inputs.DI_PE_Entry, 'PE_IN')}
      {sensor(LAYOUT.classifyX, s.inputs.DI_PE_Classify, 'CLASSIFY')}
      {sensor(LAYOUT.peRejectX, s.inputs.DI_PE_Reject, 'PE_REJ')}
      {/* reject */}
      <rect x={x(LAYOUT.conveyorEnd) + 10} y={OY - 30} width={70} height={60} fill="#e9ecef" stroke="#6d767f" />
      <text x={x(LAYOUT.conveyorEnd) + 45} y={OY + 4} textAnchor="middle" fontSize="11" fontWeight={600}>
        REJ {s.plant.bins.REJECT}
      </text>
      {/* controller belief */}
      {s.tracking
        .filter((t) => t.phase === 'MAIN')
        .map((t) => (
          <rect
            key={`t${t.slotId}`}
            x={x(t.positionM - LAYOUT.productLength)}
            y={OY - 27}
            width={LAYOUT.productLength * SX}
            height={54}
            fill="none"
            stroke={t.destination === 'A' ? '#2a62a8' : t.destination === 'B' ? '#7a4ea3' : t.destination === 'REJECT' ? '#a5231b' : '#e9ecef'}
            strokeWidth={1.5}
            strokeDasharray="3 2"
          />
        ))}
      {/* plant truth */}
      {s.plant.products.map((p) => {
        let px = x(p.x - LAYOUT.productLength);
        let py = OY - 12;
        if (p.lane === 'A' || p.lane === 'B') {
          px = x(p.x - LAYOUT.productLength);
          py = p.push < 1 ? OY - 12 + p.push * 40 : laneY(Math.min(1, p.laneS / LAYOUT.laneLength)) - 12;
        } else if (p.lane === 'REJECT') {
          px = x(LAYOUT.conveyorEnd) + 20 + p.laneS * 60;
        }
        return (
          <g key={p.id}>
            <rect x={px} y={py} width={LAYOUT.productLength * SX} height={24} fill="#b58c5c" stroke={p.status === 'WEDGED' ? '#a5231b' : '#5b4630'} strokeWidth={p.status === 'WEDGED' ? 3 : 1} />
            <rect x={px + 8} y={py + 6} width={LAYOUT.productLength * SX - 16} height={12} fill={cls[p.cls]} />
          </g>
        );
      })}
      <g transform={`translate(${x(0)}, 300)`} fontSize="11" fill="#4d5761">
        <rect width="14" height="10" fill="#b58c5c" stroke="#5b4630" y={-9} />
        <text x={20}>product (plant)</text>
        <rect x={130} width="14" height="10" fill="none" stroke="#2a62a8" strokeDasharray="3 2" y={-9} />
        <text x={150}>tracking slot (controller encoder estimate)</text>
        <line x1={420} x2={440} y1={-4} y2={-4} stroke="#d9901c" strokeWidth={3} />
        <text x={446}>beam blocked</text>
      </g>
    </svg>
  );
}

export function AutoCycle() {
  const { snap: s } = useUi();
  const k = s.counters;
  const done = k.acceptedA + k.acceptedB + k.rejected;
  return (
    <div className="page">
      <div className="page-head">
        <h1>Auto cycle</h1>
        <StateMark state={s.machineState} />
        <p>The line schematic is drawn from the same snapshot as the 3D cell. Solid boxes are physical products. Dashed outlines are the controller's encoder-tracked slots.</p>
      </div>
      <div className="cols" style={{ ['--n' as string]: 1 }}>
        <Plate title="Line schematic" flush>
          <LineSchematic s={s} />
        </Plate>
      </div>
      <div className="cols" style={{ ['--n' as string]: 3, marginTop: 12 }}>
        <CountersPanel s={s} />
        <Plate title="Drive and flow" flush>
          <Fields cols={2}>
            <Field k="Speed setpoint" v={s.config.speedSetpoint.toFixed(2)} u="m/s" />
            <Field k="Actual speed" v={s.inputs.AI_ActualSpeed.toFixed(2)} u="m/s" />
            <Field k="Encoder" v={s.inputs.AI_EncoderPulses} u="pulses" />
            <Field k="Feed interval" v={s.config.feedIntervalMs} u="ms" />
            <Field k="Throughput" v={throughput(s).toFixed(1)} u="/min" />
            <Field k="Yield (A+B)" v={done ? `${(((k.acceptedA + k.acceptedB) / done) * 100).toFixed(1)}` : '—'} u="%" />
            <Field k="Missed diverts" v={k.missedDiverts} />
            <Field k="Untracked exits" v={k.untrackedExits} />
          </Fields>
        </Plate>
        <CommandPanel s={s} />
      </div>
      <Plate title="Tracking FIFO" aside={<span className="mono">{s.tracking.length} slots</span>} flush className="mt">
        {s.tracking.length === 0 ? (
          <div className="empty">
            <strong>FIFO empty</strong>
            Slots are created on each rising edge of DI_PE_Entry.
          </div>
        ) : (
          <table className="grid">
            <thead>
              <tr>
                <th>Slot</th>
                <th>Class</th>
                <th>Destination</th>
                <th>Phase</th>
                <th style={{ textAlign: 'right' }}>Position (m)</th>
                <th style={{ textAlign: 'right' }}>Age (ms)</th>
                <th style={{ textAlign: 'right' }}>Watchdog (ms)</th>
              </tr>
            </thead>
            <tbody>
              {s.tracking.map((t) => (
                <tr key={t.slotId}>
                  <td className="mono">#{t.slotId}</td>
                  <td>{t.cls}</td>
                  <td>{t.destination ?? '—'}</td>
                  <td>{t.phase}</td>
                  <td className="num">{t.phase === 'MAIN' ? t.positionM.toFixed(3) : '—'}</td>
                  <td className="num">{t.ageRunMs}</td>
                  <td className="num">{t.maxTravelMs}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Plate>
    </div>
  );
}
