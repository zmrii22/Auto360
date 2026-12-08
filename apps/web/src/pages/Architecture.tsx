import { IO_DICTIONARY, type MachineState } from '@autoline/contracts';
import { useUi } from '../runtime/hooks.ts';
import { Plate } from '../ui/kit.tsx';

const NODES: Record<MachineState, { x: number; y: number }> = {
  IDLE: { x: 70, y: 110 },
  PRECHECK: { x: 260, y: 40 },
  RUNNING: { x: 470, y: 110 },
  STOPPING: { x: 260, y: 180 },
  FAULT: { x: 260, y: 300 },
};

function StateDiagram({ current }: { current: MachineState }) {
  const box = (s: MachineState) => {
    const n = NODES[s];
    const on = s === current;
    const col = s === 'FAULT' ? '#a5231b' : s === 'RUNNING' ? '#1d7238' : s === 'IDLE' ? '#353d45' : '#8f5600';
    return (
      <g key={s}>
        <rect x={n.x - 60} y={n.y - 18} width={120} height={36} fill={on ? col : '#f4f6f7'} stroke={col} strokeWidth={on ? 2 : 1.2} />
        <text x={n.x} y={n.y + 5} textAnchor="middle" fontSize="13" fontWeight={700} fill={on ? '#fff' : col} letterSpacing="1">
          {s}
          {on ? ' ●' : ''}
        </text>
      </g>
    );
  };
  const arrow = (d: string, label: string, lx: number, ly: number, key: string) => (
    <g key={key}>
      <path d={d} fill="none" stroke="#4d5761" strokeWidth={1.2} markerEnd="url(#ah)" />
      <text x={lx} y={ly} fontSize="10.5" fill="#353d45" textAnchor="middle">
        {label}
      </text>
    </g>
  );
  return (
    <svg viewBox="0 0 560 340" width="100%" role="img" aria-label={`Machine state diagram, current state ${current}`} className="svg-diagram">
      <defs>
        <marker id="ah" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M0 0 10 5 0 10z" fill="#4d5761" />
        </marker>
      </defs>
      {arrow('M110 92 L200 52', 'START edge · AUTO · permissives', 118, 60, 'a')}
      {arrow('M320 52 L420 92', 'checks stable 600 ms', 400, 60, 'b')}
      {arrow('M430 128 L320 172', 'STOP · batch done · lane PAUSE', 420, 168, 'c')}
      {arrow('M200 172 L110 128', 'belt at standstill', 120, 168, 'd')}
      {arrow('M230 58 Q150 30 110 92', 'STOP', 150, 30, 'e')}
      {arrow('M470 128 Q470 300 320 300', 'tripping alarm (any state)', 470, 250, 'f')}
      {arrow('M200 300 Q70 300 70 128', 'RESET (acked, clear) — no start', 90, 250, 'g')}
      {(Object.keys(NODES) as MachineState[]).map(box)}
    </svg>
  );
}

const XREF: Array<[string, string, string]> = [
  ['plc/codesys/DUT_MachineState.st', 'contracts/snapshot.ts · MachineState', 'State enumeration'],
  ['plc/codesys/DUT_AlarmCode.st', 'contracts/alarms.ts · AlarmId', 'Alarm codes ALM-001…014'],
  ['plc/codesys/DUT_ProductType.st', 'contracts/commands.ts · ProductClass', 'A / B / UNKNOWN / AMBIGUOUS'],
  ['plc/codesys/GVL_IO.st', 'contracts/io.ts · InputImage, OutputImage', 'Logical I/O image'],
  ['plc/codesys/GVL_HMI.st', 'controller/controller.ts · HmiTags, applyCommand', 'One-scan HMI pulses'],
  ['plc/codesys/GVL_Config.st', 'contracts/config.ts · CONTROL_PARAMS, LIMITS', 'Timers and limits'],
  ['plc/codesys/FB_MachineSequence.st', 'controller/controller.ts · sequence()', 'IDLE…FAULT lifecycle'],
  ['plc/codesys/FB_ConveyorDrive.st', 'controller/controller.ts · writeOutputs() + stall TON', 'Drive command, stall supervision'],
  ['plc/codesys/FB_ProductTracker.st', 'controller/tracker.ts · ProductTracker', 'FIFO, classify, encoder positions'],
  ['plc/codesys/FB_Diverter.st', 'controller/diverter.ts · Diverter', 'Extend/hold/retract with timeout'],
  ['plc/codesys/FB_AlarmManager.st', 'controller/alarm-manager.ts · AlarmManager', 'Raise, ack, latch, reset'],
  ['plc/codesys/FB_Counter.st', 'controller/tracker.ts · ExitDebounce, confirmLane()', 'Exit confirmation, dedupe'],
  ['plc/codesys/PRG_Main.st', 'controller/controller.ts · scan()', 'Deterministic scan order'],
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
      <div className="cols" style={{ ['--n' as string]: 2 }}>
        <Plate title="Machine state model" aside={<span className="mono">live: {s.machineState}</span>}>
          <StateDiagram current={s.machineState} />
        </Plate>
        <Plate title="Data flow · one 20 ms tick">
          <svg viewBox="0 0 520 300" width="100%" className="svg-diagram" role="img" aria-label="Simulation pipeline">
            {[
              ['HMI command (validated)', 20, '#1d5c9e'],
              ['Plant.sense() → InputImage', 80, '#353d45'],
              ['VirtualController.scan() → OutputImage', 140, '#1d7238'],
              ['Plant.actuate(outputs, 20 ms)', 200, '#353d45'],
              ['Snapshot → HMI (12 Hz) and 3D (every frame)', 260, '#8f5600'],
            ].map(([t, y, c]) => (
              <g key={String(t)}>
                <rect x={60} y={Number(y)} width={400} height={34} fill="#f4f6f7" stroke={String(c)} strokeWidth={1.5} />
                <text x={260} y={Number(y) + 22} textAnchor="middle" fontSize="13" fontWeight={600} fill={String(c)}>
                  {String(t)}
                </text>
                {Number(y) < 260 ? <path d={`M260 ${Number(y) + 34} L260 ${Number(y) + 58}`} stroke="#4d5761" markerEnd="url(#ah2)" /> : null}
              </g>
            ))}
            <defs>
              <marker id="ah2" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto">
                <path d="M0 0 10 5 0 10z" fill="#4d5761" />
              </marker>
            </defs>
          </svg>
          <p style={{ fontSize: 12.5, margin: '6px 0 0', color: 'var(--ink-2)' }}>
            One writer per variable, one evaluation order. Render rate and time scale change how many ticks run per frame, never the tick itself. {counts} logical points.
          </p>
        </Plate>
      </div>
      <div className="cols" style={{ ['--n' as string]: 2, marginTop: 12 }}>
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
                <td>IEC 61131-3 ST on CODESYS / OpenPLC / TwinCAT</td>
              </tr>
              <tr>
                <td>Link</td>
                <td>In-process, simulated heartbeat (ALM-009 test)</td>
                <td>Loopback-only bridge, disabled by default</td>
              </tr>
              <tr>
                <td>Hardware</td>
                <td>None. Simulated plant only.</td>
                <td>None until a qualified engineer approves</td>
              </tr>
              <tr>
                <td>Validation</td>
                <td>Unit tests + 18 virtual FAT scenarios</td>
                <td>
                  <b>PLC_RUNTIME_VALIDATION=NOT_VERIFIED</b>
                </td>
              </tr>
            </tbody>
          </table>
        </Plate>
        <Plate title="ST ↔ TypeScript cross-reference" flush>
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
      </div>
      <div style={{ marginTop: 12 }} />
      <Plate title="Limits of this demonstration">
        <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13, lineHeight: 1.6 }}>
          <li>Simulation only. It controls no equipment, scans no network and exposes no control endpoint.</li>
          <li>The ST sources have not been compiled or run on any PLC runtime. Their status stays NOT_VERIFIED until real toolchain evidence exists.</li>
          <li>The E-stop and guard signals are functional illustrations. Real safety functions need rated hardware and a risk assessment (ISO 13849-1 / IEC 62061).</li>
          <li>I/O tags are logical names. Hardware selection, voltages, protective devices and wiring are for a qualified engineer to decide.</li>
          <li>Virtual FAT results are not evidence of live-equipment FAT or SAT.</li>
        </ul>
      </Plate>
    </div>
  );
}
