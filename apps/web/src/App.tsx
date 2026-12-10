import {
  Activity,
  BellRing,
  Binary,
  ClipboardCheck,
  ClipboardList,
  Cpu,
  FileLock2,
  FlaskConical,
  Gauge,
  LayoutDashboard,
  LogIn,
  LogOut,
  Network,
  PanelBottomClose,
  PanelBottomOpen,
  Pill,
  Settings,
  UserRound,
  Wrench,
  X,
  type LucideIcon,
} from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { ROLE_LABEL } from '@autoline/contracts';
import { EventTrace, IoQuick } from './hmi/panels.tsx';
import { FaultPanel } from './hmi/drawers.tsx';
import { Dialogs } from './hmi/dialogs.tsx';
import { Alarms } from './pages/Alarms.tsx';
import { Architecture } from './pages/Architecture.tsx';
import { AuditTrail } from './pages/AuditTrail.tsx';
import { Batch } from './pages/Batch.tsx';
import { FatRunner } from './pages/FatRunner.tsx';
import { IoDiagnostics } from './pages/IoDiagnostics.tsx';
import { Line } from './pages/Line.tsx';
import { Maintenance } from './pages/Maintenance.tsx';
import { Operator } from './pages/Operator.tsx';
import { Overview } from './pages/Overview.tsx';
import { PlcOnline } from './pages/PlcOnline.tsx';
import { Quality } from './pages/Quality.tsx';
import { SettingsPage } from './pages/Settings.tsx';
import { openLogin } from './runtime/dialogs.ts';
import { usePrefs, useUi } from './runtime/hooks.ts';
import { setPref } from './runtime/prefs.ts';
import { runtime } from './runtime/runtime.ts';
import { ModeMark, StateMark, fmtTime } from './ui/kit.tsx';

type PageId = 'operator' | 'overview' | 'plc' | 'line' | 'batch' | 'quality' | 'maintenance' | 'io' | 'alarms' | 'audit' | 'settings' | 'fat' | 'arch';

const PAGES: Array<{ id: PageId; label: string; icon: LucideIcon }> = [
  { id: 'operator', label: 'Operator', icon: UserRound },
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'line', label: 'Line', icon: Activity },
  { id: 'batch', label: 'Batch', icon: ClipboardList },
  { id: 'quality', label: 'Quality', icon: Gauge },
  { id: 'maintenance', label: 'Maint.', icon: Wrench },
  { id: 'io', label: 'I/O', icon: Cpu },
  { id: 'plc', label: 'PLC', icon: Binary },
  { id: 'alarms', label: 'Alarms', icon: BellRing },
  { id: 'audit', label: 'Audit', icon: FileLock2 },
  { id: 'settings', label: 'Settings', icon: Settings },
  { id: 'fat', label: 'FAT', icon: ClipboardCheck },
  { id: 'arch', label: 'Architecture', icon: Network },
];

function readHash(): PageId {
  const h = window.location.hash.replace(/^#\/?/, '') as PageId;
  return PAGES.some((p) => p.id === h) ? h : 'overview';
}

export function App() {
  const [page, setPage] = useState<PageId>(readHash);
  const [testOpen, setTestOpen] = useState(true);
  const ui = useUi();
  const prefs = usePrefs();
  const s = ui.snap;

  useEffect(() => {
    const on = () => setPage(readHash());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);

  useEffect(() => {
    const title = PAGES.find((p) => p.id === page)?.label ?? '';
    document.title = `${title} · AutoLine 360 (simulation)`;
  }, [page]);

  // Function-key shortcuts, as on panel HMIs. F2 start, F3 stop, F4 ack, F5 reset.
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA' || t.closest('dialog'))) return;
      const map: Record<string, () => void> = {
        F2: () => runtime.send({ type: 'START' }),
        F3: () => runtime.send({ type: 'STOP' }),
        F4: () => runtime.send({ type: 'ACKNOWLEDGE_ALARM' }),
        F5: () => runtime.send({ type: runtime.latest().state === 'ABORTED' ? 'CLEAR' : 'RESET' }),
      };
      const fn = map[e.key];
      if (fn) {
        e.preventDefault();
        fn();
      }
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, []);

  // Rejections raise a toast that stays until dismissed or replaced; accepted
  // commands show only in the rail's result line, which fades.
  const r = ui.lastResult;
  useEffect(() => {
    if (!r || !r.accepted) return;
    const id = window.setTimeout(() => runtime.clearResult(), 2200);
    return () => window.clearTimeout(id);
  }, [r]);

  const unacked = s.alarms.filter((a) => !a.acknowledged).length;
  const toSign = s.gmp.batch && (s.gmp.batch.status === 'COMPLETE' || s.gmp.batch.status === 'CLOSED') ? 1 : 0;
  const go = (id: PageId) => {
    window.location.hash = `/${id}`;
  };

  let body: ReactNode;
  switch (page) {
    case 'operator':
      body = <Operator />;
      break;
    case 'plc':
      body = <PlcOnline />;
      break;
    case 'overview':
      body = <Overview prefs={prefs} onOpenAlarms={() => go('alarms')} onOpenBatch={() => go('batch')} />;
      break;
    case 'line':
      body = <Line />;
      break;
    case 'batch':
      body = <Batch />;
      break;
    case 'quality':
      body = <Quality />;
      break;
    case 'maintenance':
      body = <Maintenance />;
      break;
    case 'io':
      body = <IoDiagnostics />;
      break;
    case 'alarms':
      body = <Alarms />;
      break;
    case 'audit':
      body = <AuditTrail />;
      break;
    case 'settings':
      body = <SettingsPage prefs={prefs} />;
      break;
    case 'fat':
      body = <FatRunner />;
      break;
    case 'arch':
      body = <Architecture />;
      break;
  }

  return (
    <div className={`app${prefs.reducedMotion ? ' reduced' : ''}`}>
      <header className="header">
        <div className="header-title">
          <Pill size={18} aria-hidden />
          <span>
            AUTOLINE 360 <small>· OLF-4 ORAL LIQUID LINE · SIMULATION</small>
          </span>
        </div>
        <div className="sim-badge" role="note" data-testid="sim-badge">
          <FlaskConical size={14} aria-hidden />
          <span>
            SIMULATED MACHINE<span className="long"> — NOT CONNECTED TO INDUSTRIAL HARDWARE</span>
          </span>
        </div>
        <div className="header-cells">
          <div className="hcell">
            <span className="k">State</span>
            <span className="v">
              <StateMark state={s.state} />
            </span>
          </div>
          <div className="hcell hide-md">
            <span className="k">Mode</span>
            <span className="v">
              <ModeMark mode={s.mode} />
            </span>
          </div>
          <div className="hcell hide-md">
            <span className="k">Batch</span>
            <span className="v mono">{s.gmp.batch ? `${s.gmp.batch.batchNo} · ${s.gmp.batch.recipeId}` : 'none'}</span>
          </div>
          <div className="hcell">
            <span className="k">Sim clock</span>
            <span className="v" data-testid="sim-clock">
              {fmtTime(s.simulationTimeMs)}
              {ui.paused ? ' ‖' : ui.timeScale !== 1 ? ` ×${ui.timeScale}` : ''}
            </span>
          </div>
          <div className="hcell hide-lg">
            <span className="k">Scenario</span>
            <span className="v">{ui.scenario.name}</span>
          </div>
          <div className="hcell user-cell">
            <span className="k">User</span>
            {s.gmp.session ? (
              <span className="v">
                <span data-testid="session-user">
                  {s.gmp.session.username} · {ROLE_LABEL[s.gmp.session.role]}
                </span>
                <button type="button" className="hbtn" onClick={() => runtime.send({ type: 'LOGOUT' })} data-testid="logout" aria-label="Log out">
                  <LogOut size={13} aria-hidden />
                </button>
              </span>
            ) : (
              <span className="v">
                <button type="button" className="hbtn" onClick={openLogin} data-testid="login">
                  <LogIn size={13} aria-hidden /> Log in
                </button>
              </span>
            )}
          </div>
        </div>
      </header>

      <nav className="nav" aria-label="Screens">
        {PAGES.map((p) => {
          const Icon = p.icon;
          return (
            <a key={p.id} href={`#/${p.id}`} aria-current={page === p.id ? 'page' : undefined} data-testid={`nav-${p.id}`}>
              <Icon size={18} aria-hidden />
              {p.label}
              {p.id === 'alarms' && unacked > 0 ? (
                <span className="badge" aria-label={`${unacked} unacknowledged`}>
                  {unacked}
                </span>
              ) : null}
              {p.id === 'batch' && toSign ? (
                <span className="badge warn" aria-label="Batch record awaiting signature">
                  !
                </span>
              ) : null}
            </a>
          );
        })}
        <div className="nav-spacer" />
        <a
          href="#"
          role="button"
          onClick={(e) => {
            e.preventDefault();
            setPref('dockOpen', !prefs.dockOpen);
          }}
          aria-pressed={prefs.dockOpen}
        >
          {prefs.dockOpen ? <PanelBottomClose size={18} aria-hidden /> : <PanelBottomOpen size={18} aria-hidden />}
          Dock
        </a>
      </nav>

      <main className="main" id="main">
        {body}
        {prefs.testMode && testOpen ? <FaultPanel s={s} onClose={() => setTestOpen(false)} /> : null}
        {prefs.testMode && !testOpen ? (
          <button type="button" className="btn sm" style={{ position: 'absolute', right: 12, bottom: 12, zIndex: 25 }} onClick={() => setTestOpen(true)}>
            <FlaskConical size={14} aria-hidden /> Test panel
          </button>
        ) : null}
        {r && !r.accepted ? (
          <div className="toast err" role="alert" data-testid="toast">
            <span>
              <b>Rejected:</b> {r.type} — {r.reason ?? 'not allowed'}
            </span>
            <button type="button" className="btn sm" aria-label="Dismiss" onClick={() => runtime.clearResult()}>
              <X size={12} aria-hidden />
            </button>
          </div>
        ) : null}
        {!s.gmp.chain.ok ? (
          <div className="toast err" role="alert" style={{ top: 56 }}>
            <span>
              <b>Audit trail integrity failure</b> at entry {s.gmp.chain.brokenAt}. Records after this point cannot be trusted.
            </span>
          </div>
        ) : null}
      </main>
      <Dialogs />

      {prefs.dockOpen ? (
        <section className="dock" aria-label="Event and I/O dock">
          <div className="dock-pane">
            <EventTrace events={ui.events} />
          </div>
          <div className="dock-pane">
            <IoQuick s={s} />
          </div>
        </section>
      ) : null}
    </div>
  );
}
