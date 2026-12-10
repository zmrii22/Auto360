import { Component, useMemo, useRef, useState, type ReactNode } from 'react';
import { Pause, Play, StepForward } from 'lucide-react';
import { IO_DICTIONARY, type SimSnapshot } from '@autoline/contracts';
import { runtime } from '../runtime/runtime.ts';
import { setPref, type Prefs } from '../runtime/prefs.ts';
import { useUi } from '../runtime/hooks.ts';
import { CellScene, recipeOf, type CameraPreset } from '../scene/CellScene.tsx';
import { COMPONENTS, type ComponentId } from '../scene/components.ts';
import { ActiveAlarms, BatchPanel, CommandPanel, PermissivesPanel } from '../hmi/panels.tsx';
import { ComponentDrawer } from '../hmi/drawers.tsx';
import { GuidancePanel } from '../hmi/guidance.tsx';
import { fmtTime, fmtVal } from '../ui/kit.tsx';

function webglAvailable(): boolean {
  try {
    const c = document.createElement('canvas');
    return Boolean(c.getContext('webgl2') ?? c.getContext('webgl'));
  } catch {
    return false;
  }
}

class SceneBoundary extends Component<{ children: ReactNode }, { error: string | null }> {
  override state = { error: null as string | null };
  static getDerivedStateFromError(e: unknown) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
  override render() {
    if (this.state.error) return <NoScene reason={`3D view failed: ${this.state.error}`} />;
    return this.props.children;
  }
}

function NoScene({ reason }: { reason: string }) {
  return (
    <div className="empty" style={{ paddingTop: 80 }}>
      <strong>3D view unavailable</strong>
      {reason}. The controller and every HMI page still work. Use the Line page for the station schematic.
    </div>
  );
}

const LAYERS: Array<{ key: keyof Prefs; label: string }> = [
  { key: 'showLabels', label: 'Labels' },
  { key: 'showIoOverlay', label: 'I/O' },
  { key: 'showTracking', label: 'Register' },
  { key: 'showGuards', label: 'Guards' },
];

export function Overview({ prefs, onOpenAlarms, onOpenBatch }: { prefs: Prefs; onOpenAlarms: () => void; onOpenBatch: () => void }) {
  const ui = useUi();
  const s = ui.snap;
  const [preset, setPreset] = useState<CameraPreset>('iso');
  const [nonce, setNonce] = useState(0);
  const [selected, setSelected] = useState<ComponentId | null>(null);
  const [hover, setHover] = useState<ComponentId | null>(null);
  const [mouse, setMouse] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const wrap = useRef<HTMLDivElement>(null);
  const gl = useMemo(() => webglAvailable(), []);

  const view = (p: CameraPreset) => {
    setPreset(p);
    setNonce((n) => n + 1);
  };

  return (
    <div className="overview">
      <div
        className="scene-wrap"
        ref={wrap}
        onPointerMove={(e) => {
          const r = wrap.current?.getBoundingClientRect();
          if (r) setMouse({ x: e.clientX - r.left, y: e.clientY - r.top });
        }}
      >
        <div className="scene-toolbar">
          <div className="group" role="group" aria-label="Camera view">
            <span>View</span>
            {(['iso', 'top', 'operator', 'maintenance'] as CameraPreset[]).map((p) => (
              <button key={p} type="button" className="tbtn" aria-pressed={preset === p} onClick={() => view(p)}>
                {p === 'iso' ? 'Iso' : p === 'maintenance' ? 'Maint' : p[0]!.toUpperCase() + p.slice(1)}
              </button>
            ))}
            <button type="button" className="tbtn" onClick={() => view(preset)} title="Reset camera to the selected view">
              Reset
            </button>
          </div>
          <div className="group" role="group" aria-label="Overlay layers">
            <span>Layers</span>
            {LAYERS.map((l) => (
              <button key={l.key} type="button" className="tbtn" aria-pressed={Boolean(prefs[l.key])} onClick={() => setPref(l.key, !prefs[l.key])}>
                {l.label}
              </button>
            ))}
          </div>
          <div className="group" role="group" aria-label="Simulation time">
            <span>Sim</span>
            <button type="button" className="tbtn" aria-pressed={ui.paused} onClick={() => runtime.setPaused(!ui.paused)} data-testid="sim-pause">
              {ui.paused ? <Play size={13} aria-hidden /> : <Pause size={13} aria-hidden />}
              {ui.paused ? 'Resume' : 'Pause'}
            </button>
            <button
              type="button"
              className="tbtn"
              onClick={() => ui.paused && runtime.stepOnce()}
              title={ui.paused ? 'Execute one 20 ms control tick' : 'Pause the simulation to single-step'}
              aria-disabled={!ui.paused}
              data-testid="sim-step"
            >
              <StepForward size={13} aria-hidden /> Tick
            </button>
            {[0.25, 1, 2, 4].map((k) => (
              <button key={k} type="button" className="tbtn" aria-pressed={ui.timeScale === k} onClick={() => runtime.setTimeScale(k)}>
                {k}×
              </button>
            ))}
          </div>
        </div>

        {gl ? (
          <SceneBoundary>
            <CellScene preset={preset} presetNonce={nonce} prefs={prefs} selected={selected} onSelect={setSelected} onHover={setHover} snap={s} />
          </SceneBoundary>
        ) : (
          <NoScene reason="This browser has WebGL disabled" />
        )}

        {hover && !selected ? <Tooltip id={hover} s={s} x={mouse.x} y={mouse.y} /> : null}

        <div className="scene-legend" aria-label="Legend">
          <span>
            <i style={{ background: recipeOf(s).liquidColor }} />
            {recipeOf(s).id} product
          </span>
          {prefs.showTracking ? (
            <>
              <span>
                <i style={{ background: '#1d7238' }} />
                Tracked, good so far
              </span>
              <span>
                <i style={{ background: '#c62e24', clipPath: 'polygon(50% 0, 100% 100%, 0 100%)' }} />
                Marked reject
              </span>
            </>
          ) : null}
        </div>
        <div className="scene-state-overlay" aria-hidden>
          t {fmtTime(s.simulationTimeMs)} · tick {s.tick} · step {s.step} · index {(s.plant.indexProgress * 100).toFixed(0)} %{ui.paused ? ' · PAUSED' : ''}
        </div>
        {selected ? <ComponentDrawer id={selected} s={s} testMode={prefs.testMode} onClose={() => setSelected(null)} /> : null}
      </div>

      <div className="rail" aria-label="Operator controls">
        <CommandPanel s={s} />
        <GuidancePanel s={s} />
        <PermissivesPanel s={s} />
        <BatchPanel s={s} onOpenBatch={onOpenBatch} />
        <ActiveAlarms s={s} compact onOpen={onOpenAlarms} />
      </div>
    </div>
  );
}

function Tooltip({ id, s, x, y }: { id: ComponentId; s: SimSnapshot; x: number; y: number }) {
  const c = COMPONENTS[id];
  return (
    <div className="scene-tip" style={{ left: Math.min(x + 14, 9999), top: y + 14 }} role="tooltip">
      <b>{c.name}</b> <span className="mono" style={{ color: 'var(--label)' }}>{c.designation}</span>
      <table>
        <tbody>
          {c.tags.map((t) => {
            const v = t in s.inputs ? s.inputs[t as keyof SimSnapshot['inputs']] : s.outputs[t as keyof SimSnapshot['outputs']];
            const last = s.lastTransitionMs[t];
            return (
              <tr key={t} title={IO_DICTIONARY.find((d) => d.tag === t)?.meaning}>
                <td>{t}</td>
                <td>{fmtVal(v, 2)}</td>
                <td style={{ color: 'var(--label)' }}>{last === undefined ? '—' : `Δ ${fmtTime(last)}`}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <div style={{ fontSize: 11, color: 'var(--label)', marginTop: 3 }}>Click for diagnostics</div>
    </div>
  );
}
