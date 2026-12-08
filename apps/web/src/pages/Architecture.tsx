import { IO_DICTIONARY, type PackMLState } from '@autoline/contracts';
import { useUi } from '../runtime/hooks.ts';
import { STATE_TONE } from '../ui/kit.tsx';
import { Plate } from '../ui/kit.tsx';

const BW = 104;
const BH = 28;

const NODES: Record<PackMLState, { x: number; y: number }> = {
  IDLE: { x: 70, y: 50 },
  STARTING: { x: 215, y: 50 },
  EXECUTE: { x: 360, y: 50 },
  COMPLETING: { x: 505, y: 50 },
  COMPLETE: { x: 640, y: 50 },
  RESETTING: { x: 70, y: 150 },
  SUSPENDED: { x: 215, y: 150 },
  HOLDING: { x: 360, y: 150 },
  HELD: { x: 505, y: 150 },
  UNHOLDING: { x: 640, y: 150 },
  STOPPED: { x: 70, y: 270 },
  STOPPING: { x: 215, y: 270 },
  CLEARING: { x: 360, y: 270 },
  ABORTED: { x: 505, y: 270 },
  ABORTING: { x: 640, y: 270 },
};

const EDGES: Array<[PackMLState, PackMLState, number?]> = [
  ['IDLE', 'STARTING'],
  ['STARTING', 'EXECUTE'],
  ['EXECUTE', 'COMPLETING'],
  ['COMPLETING', 'COMPLETE'],
  ['RESETTING', 'IDLE'],
  ['STOPPED', 'RESETTING'],
  ['EXECUTE', 'HOLDING'],
  ['HOLDING', 'HELD'],
  ['HELD', 'UNHOLDING'],
  ['UNHOLDING', 'EXECUTE'],
  ['EXECUTE', 'SUSPENDED', -5],
  ['SUSPENDED', 'EXECUTE', 5],
  ['STOPPING', 'STOPPED'],
  ['ABORTING', 'ABORTED'],
  ['ABORTED', 'CLEARING'],
  ['CLEARING', 'STOPPING'],
];

const TONE_INK: Record<string, string> = { 't-run': '#1d7238', 't-warn': '#8f5600', 't-fault': '#a5231b', 't-idle': '#353d45' };

/** Line from box a to box b, trimmed to the box edges. */
function edge(a: { x: number; y: number }, b: { x: number; y: number }, off = 0): string {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  const nx = (-dy / len) * off;
  const ny = (dx / len) * off;
  const t = Math.min(dx ? BW / 2 / Math.abs(dx) : Infinity, dy ? BH / 2 / Math.abs(dy) : Infinity);
  const t2 = t + 6 / len;
  return `M${a.x + dx * t + nx} ${a.y + dy * t + ny} L${b.x - dx * t2 + nx} ${b.y - dy * t2 + ny}`;
}

function PackMLDiagram({ current }: { current: PackMLState }) {
  return (
    <svg viewBox="0 0 710 330" width="100%" style={{ maxWidth: 960, display: 'block', margin: '0 auto' }} role="img" aria-label={`PackML state model, current state ${current}`} className="svg-diagram">
      <defs>
        <marker id="ah" viewBox="0 0 10 10" refX="1" refY="5" markerWidth="7" markerHeight="7" orient="auto">
          <path d="M0 0 10 5 0 10z" fill="#4d5761" />
        </marker>
      </defs>
      {EDGES.map(([a, b, off]) => (
        <path key={`${a}-${b}`} d={edge(NODES[a], NODES[b], off)} fill="none" stroke="#4d5761" strokeWidth={1.2} markerEnd="url(#ah)" />
      ))}
      <path d="M692 50 H704 V208 H6 V150 H10" fill="none" stroke="#4d5761" strokeWidth={1.2} strokeDasharray="4 3" markerEnd="url(#ah)" />
      <text x={360} y={202} fontSize={10.5} fill="#353d45" textAnchor="middle">
        RESET from COMPLETE
      </text>
      {(Object.keys(NODES) as PackMLState[]).map((s) => {
        const n = NODES[s];
        const on = s === current;
        const col = TONE_INK[STATE_TONE[s]]!;
        return (
          <g key={s}>
            <rect x={n.x - BW / 2} y={n.y - BH / 2} width={BW} height={BH} fill={on ? col : '#f4f6f7'} stroke={col} strokeWidth={on ? 2.2 : 1.2} />
            <text x={n.x} y={n.y + 4.5} textAnchor="middle" fontSize={12} fontWeight={700} fill={on ? '#fff' : col} letterSpacing={0.6}>
              {on ? '▶ ' : ''}
              {s}
            </text>
          </g>
        );
      })}
      <text x={10} y={318} fontSize={11} fill="#353d45">
        STOP from any running state → STOPPING. An abort alarm from any state → ABORTING. Acting states (…ING) finish by themselves.
      </text>
    </svg>
  );
}

const XREF: Array<[string, string, string]> = [
  ['plc/codesys/DUT_*.st', 'contracts/snapshot.ts, alarms.ts', 'PackML state, cycle step, alarm and reject enums'],
  ['plc/codesys/GVL_IO.st', 'contracts/io.ts', 'Logical I/O image (DI/DO/AI/AO)'],
  ['plc/codesys/GVL_Config.st', 'contracts/config.ts · CONTROL_PARAMS', 'Timers and control constants'],
  ['plc/codesys/FB_PackMLState.st', 'controller.ts · state machine', '15-state PackML lifecycle'],
  ['plc/codesys/FB_IndexServo.st', 'controller.ts · cycle INDEX', 'Index move with timeout'],
  ['plc/codesys/FB_FillStation.st', 'controller.ts · fill station', 'Dive, dose, no-bottle-no-fill'],
  ['plc/codesys/FB_CapStation.st', 'controller.ts · cap station', 'Lower, spin, torque check'],
  ['plc/codesys/FB_CheckWeigher.st', 'controller.ts · weigh + weight control', 'Tare, net, per-nozzle correction'],
  ['plc/codesys/FB_ShiftRegister.st', 'controller.ts · register shift', '7 × 4 bottle records'],
  ['plc/codesys/FB_RejectVerify.st', 'controller.ts · reject / outfeed verify', 'Confirm windows'],
  ['plc/codesys/FB_AlarmManager.st', 'alarm-manager.ts', 'Raise, ack, latch, action'],
  ['plc/codesys/PRG_Main.st', 'controller.ts · scan()', 'Deterministic scan order'],
];

export function Architecture() {
  const { snap: s } = useUi();
  const counts = ['DI', 'DO', 'AI', 'AO'].map((c) => `${IO_DICTIONARY.filter((d) => d.signalClass === c).length} ${c}`).join(' · ');
  return (
    <div className="page">
      <div className="page-head">
        <h1>Architecture</h1>
        <p>A read-only reference for how the simulation is built and what has, and has not, been validated.</p>
      </div>
      <Plate title="PackML state model (ISA-TR88.00.02)" aside={<span className="mono">live: {s.state}</span>}>
        <PackMLDiagram current={s.state} />
      </Plate>
      <div className="cols mt" style={{ ['--n' as string]: 2 }}>
        <Plate title="Layers · one 20 ms tick">
          <svg viewBox="0 0 520 330" width="100%" style={{ maxWidth: 620, display: 'block', margin: '0 auto' }} className="svg-diagram" role="img" aria-label="Simulation layers">
            {[
              ['HMI command → role check (GMP layer)', 20, '#1d5c9e'],
              ['Plant.sense() → input image', 80, '#353d45'],
              ['VirtualController.scan() → output image', 140, '#1d7238'],
              ['Plant.actuate(outputs, 20 ms)', 200, '#353d45'],
              ['GMP layer: audit trail, batch record, OEE', 260, '#8f5600'],
            ].map(([t, y, c]) => (
              <g key={String(t)}>
                <rect x={40} y={Number(y)} width={440} height={34} fill="#f4f6f7" stroke={String(c)} strokeWidth={1.5} />
                <text x={260} y={Number(y) + 22} textAnchor="middle" fontSize="13" fontWeight={600} fill={String(c)}>
                  {String(t)}
                </text>
                {Number(y) < 260 ? <path d={`M260 ${Number(y) + 34} L260 ${Number(y) + 52}`} stroke="#4d5761" markerEnd="url(#ah2)" /> : null}
              </g>
            ))}
            <text x={260} y={318} textAnchor="middle" fontSize={11.5} fill="#353d45">
              Snapshot → HMI at 12 Hz, 3D view every frame
            </text>
            <defs>
              <marker id="ah2" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto">
                <path d="M0 0 10 5 0 10z" fill="#4d5761" />
              </marker>
            </defs>
          </svg>
          <p style={{ fontSize: 12.5, margin: '6px 0 0', color: 'var(--ink-2)' }}>
            The controller is ISA-88 equipment-module style: a PackML state machine, a four-step machine cycle and one function block per station. Render rate and time scale change how many ticks run per frame, never the tick itself. {counts} logical points.
          </p>
        </Plate>
        <Plate title="Execution modes" flush>
          <table className="grid">
            <thead>
              <tr>
                <th />
                <th>Mode A · browser simulation</th>
                <th>Mode B · PLC integration</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>Status</td>
                <td style={{ color: 'var(--run)', fontWeight: 600 }}>Implemented. This page.</td>
                <td style={{ color: 'var(--warn)', fontWeight: 600 }}>Not built. Optional.</td>
              </tr>
              <tr>
                <td>Controller</td>
                <td>TypeScript VirtualController (deterministic)</td>
                <td>IEC 61131-3 ST on a soft PLC (CODESYS Control Win, OpenPLC)</td>
              </tr>
              <tr>
                <td>Link</td>
                <td>In-process</td>
                <td>Loopback-only Modbus TCP / OPC UA bridge, disabled by default</td>
              </tr>
              <tr>
                <td>Hardware</td>
                <td>None. Simulated plant only.</td>
                <td>None until a qualified engineer approves</td>
              </tr>
              <tr>
                <td>Validation</td>
                <td>Unit tests + virtual FAT scenarios</td>
                <td>
                  <b>PLC_RUNTIME_VALIDATION=NOT_VERIFIED</b>
                </td>
              </tr>
            </tbody>
          </table>
        </Plate>
      </div>
      <Plate title="ST ↔ TypeScript cross-reference" flush className="mt">
        <table className="grid">
          <thead>
            <tr>
              <th>ST source (not compiled)</th>
              <th>TypeScript counterpart</th>
              <th>Role</th>
            </tr>
          </thead>
          <tbody>
            {XREF.map(([a, b, c]) => (
              <tr key={a}>
                <td className="tag">{a}</td>
                <td className="tag">{b}</td>
                <td>{c}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Plate>
      <Plate title="Limits of this demonstration" className="mt">
        <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13, lineHeight: 1.6 }}>
          <li>Simulation only. It controls no equipment, scans no network and exposes no control endpoint.</li>
          <li>The ST sources have not been compiled or run on any PLC runtime. Their status stays NOT_VERIFIED until real toolchain evidence exists.</li>
          <li>The audit trail, e-signatures and batch record illustrate 21 CFR Part 11 / EU GMP Annex 11 concepts. This is not a validated computerised system (GAMP 5), and the published demo passwords are not access control.</li>
          <li>The E-stop and guard signals are status feedback. Real safety functions need rated hardware and a risk assessment (ISO 13849-1 / IEC 62061).</li>
          <li>I/O tags are logical names. Hardware selection, voltages, protective devices and wiring are for a qualified engineer to decide.</li>
          <li>Recipes, weights and timings are plausible demonstration values, not data for any real product or machine.</li>
          <li>Virtual FAT results are not evidence of live-equipment FAT or SAT.</li>
        </ul>
      </Plate>
    </div>
  );
}
