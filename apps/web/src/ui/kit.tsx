import type { ReactNode } from 'react';
import { ChevronsDown, Circle, CircleCheck, Clock3, Hand, Loader, OctagonAlert, OctagonX, Pause, Play, RotateCcw, Square, Wrench, Factory } from 'lucide-react';
import type { AlarmSeverity, MachineMode, PackMLState } from '@autoline/contracts';
import { DISPLAY_EPOCH_MS } from '@autoline/simulation';

export function Plate(props: { title: string; aside?: ReactNode; children: ReactNode; flush?: boolean; id?: string; className?: string }) {
  const headId = props.id ? `${props.id}-h` : undefined;
  return (
    <section className={`plate ${props.className ?? ''}`} aria-labelledby={headId} id={props.id}>
      <header className="plate-head">
        <h2 id={headId}>{props.title}</h2>
        {props.aside ? <div className="aside">{props.aside}</div> : null}
      </header>
      <div className={`plate-body${props.flush ? ' flush' : ''}`}>{props.children}</div>
    </section>
  );
}

export function Fields(props: { cols?: number; children: ReactNode }) {
  return (
    <div className="fields" style={{ ['--cols' as string]: props.cols ?? 2 }}>
      {props.children}
    </div>
  );
}

export function Field(props: { k: string; v: ReactNode; u?: string; big?: boolean; title?: string }) {
  return (
    <div className="field" title={props.title}>
      <span className="k">{props.k}</span>
      <span className={`v${props.big ? ' big' : ''}`}>
        {props.v}
        {props.u ? <span className="u">{props.u}</span> : null}
      </span>
    </div>
  );
}

export interface BtnProps {
  label: string;
  onClick: () => void;
  icon?: ReactNode;
  variant?: 'primary' | 'start' | 'stop' | 'estop' | 'ghost' | '';
  size?: 'big' | 'sm' | '';
  /** When set, the control is disabled and the reason is announced. */
  disabledReason?: string | null;
  className?: string;
  keyHint?: string;
  testId?: string;
}

/** Disabled controls stay focusable and say why (aria-disabled, struck label). */
export function Btn(p: BtnProps) {
  const disabled = Boolean(p.disabledReason);
  return (
    <button
      type="button"
      className={`btn ${p.variant ?? ''} ${p.size ?? ''} ${p.className ?? ''}`}
      aria-disabled={disabled || undefined}
      title={disabled ? `${p.label}: ${p.disabledReason}` : p.keyHint ? `${p.label} (${p.keyHint})` : undefined}
      data-testid={p.testId}
      onClick={() => {
        if (!disabled) p.onClick();
      }}
    >
      {p.icon}
      <span className="lbl">{p.label}</span>
      {disabled ? <span className="sr-only">, unavailable: {p.disabledReason}</span> : null}
    </button>
  );
}

type Tone = 't-run' | 't-warn' | 't-fault' | 't-idle';

/** PackML state → tone (colour) and icon (shape). The state name is always shown as text. */
export const STATE_TONE: Record<PackMLState, Tone> = {
  STOPPED: 't-idle',
  RESETTING: 't-warn',
  IDLE: 't-idle',
  STARTING: 't-warn',
  EXECUTE: 't-run',
  HOLDING: 't-warn',
  HELD: 't-warn',
  UNHOLDING: 't-warn',
  SUSPENDED: 't-warn',
  COMPLETING: 't-run',
  COMPLETE: 't-idle',
  STOPPING: 't-warn',
  ABORTING: 't-fault',
  ABORTED: 't-fault',
  CLEARING: 't-warn',
};

const STATE_ICON: Record<PackMLState, ReactNode> = {
  STOPPED: <Square size={13} strokeWidth={2.4} aria-hidden />,
  RESETTING: <RotateCcw size={13} strokeWidth={2.4} aria-hidden />,
  IDLE: <Circle size={13} strokeWidth={2.4} aria-hidden />,
  STARTING: <Clock3 size={13} strokeWidth={2.4} aria-hidden />,
  EXECUTE: <Play size={13} strokeWidth={2.4} aria-hidden />,
  HOLDING: <Pause size={13} strokeWidth={2.4} aria-hidden />,
  HELD: <Pause size={13} strokeWidth={2.4} aria-hidden />,
  UNHOLDING: <Clock3 size={13} strokeWidth={2.4} aria-hidden />,
  SUSPENDED: <Hand size={13} strokeWidth={2.4} aria-hidden />,
  COMPLETING: <ChevronsDown size={13} strokeWidth={2.4} aria-hidden />,
  COMPLETE: <CircleCheck size={13} strokeWidth={2.4} aria-hidden />,
  STOPPING: <ChevronsDown size={13} strokeWidth={2.4} aria-hidden />,
  ABORTING: <OctagonX size={13} strokeWidth={2.4} aria-hidden />,
  ABORTED: <OctagonAlert size={13} strokeWidth={2.4} aria-hidden />,
  CLEARING: <Loader size={13} strokeWidth={2.4} aria-hidden />,
};

export function StateMark({ state, big }: { state: PackMLState; big?: boolean }) {
  if (big) {
    return (
      <span className={`big-state ${STATE_TONE[state]}`} data-testid="machine-state">
        {STATE_ICON[state]}
        {state}
      </span>
    );
  }
  return (
    <span className={`state ${STATE_TONE[state]}`}>
      {STATE_ICON[state]}
      {state}
    </span>
  );
}

export function ModeMark({ mode }: { mode: MachineMode }) {
  return (
    <span className={`state ${mode === 'MAINTENANCE' ? 't-maint' : 't-idle'}`} data-testid="machine-mode">
      {mode === 'MAINTENANCE' ? <Wrench size={13} aria-hidden /> : <Factory size={13} aria-hidden />}
      {mode}
    </span>
  );
}

/** Fixed shape ramp: diamond critical, triangle high, square medium, circle warning. */
export function SevShape({ sev, size = 12 }: { sev: AlarmSeverity; size?: number }) {
  const s = size;
  const fill = sev === 'CRITICAL' ? '#c62e24' : sev === 'HIGH' ? '#c2541b' : sev === 'MEDIUM' ? '#d9901c' : '#4f6f93';
  const stroke = '#14181c';
  return (
    <svg width={s} height={s} viewBox="0 0 12 12" aria-hidden focusable="false">
      {sev === 'CRITICAL' && <path d="M6 0.6 11.4 6 6 11.4 0.6 6Z" fill={fill} stroke={stroke} strokeWidth="0.8" />}
      {sev === 'HIGH' && <path d="M6 0.8 11.3 11H0.7Z" fill={fill} stroke={stroke} strokeWidth="0.8" />}
      {sev === 'MEDIUM' && <rect x="1.2" y="1.2" width="9.6" height="9.6" fill={fill} stroke={stroke} strokeWidth="0.8" />}
      {sev === 'WARNING' && <circle cx="6" cy="6" r="4.8" fill={fill} stroke={stroke} strokeWidth="0.8" />}
    </svg>
  );
}

export function Sev({ sev }: { sev: AlarmSeverity }) {
  return (
    <span className={`sev ${sev}`}>
      <SevShape sev={sev} />
      {sev}
    </span>
  );
}

/** Boolean signal value: filled square = TRUE, hollow = FALSE, always with text. */
export function Bool({ v, good, bad }: { v: boolean; good?: boolean; bad?: boolean }) {
  return (
    <span className={`bool ${v ? 'on' : 'off'} ${good ? 'good' : ''} ${bad ? 'bad' : ''}`}>
      <i aria-hidden />
      {v ? 'TRUE' : 'FALSE'}
    </span>
  );
}

export function Dot({ on }: { on: boolean }) {
  return <Circle size={9} fill={on ? 'currentColor' : 'none'} aria-hidden />;
}

/** Elapsed simulation time, hh:mm:ss.t */
export function fmtTime(ms: number): string {
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const frac = Math.floor((ms % 1000) / 100);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}.${frac}`;
}

/** Record timestamp on the simulated clock: YYYY-MM-DD hh:mm:ss (UTC, display only). */
export function fmtStamp(ms: number): string {
  return new Date(DISPLAY_EPOCH_MS + ms).toISOString().replace('T', ' ').slice(0, 19);
}

export function fmtVal(v: boolean | number, digits = 3): string {
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
  return Number.isInteger(v) ? String(v) : v.toFixed(digits);
}

export function pct(v: number, digits = 1): string {
  return `${(v * 100).toFixed(digits)} %`;
}

export function download(name: string, content: string, type: string): void {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
