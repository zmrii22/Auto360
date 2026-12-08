/** Operator display preferences, persisted locally (never machine state). */
import { Store } from './store.ts';

export interface Prefs {
  reducedMotion: boolean;
  testMode: boolean;
  showLabels: boolean;
  showBeams: boolean;
  showTracking: boolean;
  showIoOverlay: boolean;
  showBounds: boolean;
  dockOpen: boolean;
}

const KEY = 'autoline360.prefs.v1';

function initial(): Prefs {
  const sysReduced = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const base: Prefs = {
    reducedMotion: sysReduced,
    testMode: false,
    showLabels: true,
    showBeams: true,
    showTracking: false,
    showIoOverlay: false,
    showBounds: false,
    dockOpen: true,
  };
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { ...base, ...(JSON.parse(raw) as Partial<Prefs>) };
  } catch {
    /* storage unavailable: defaults */
  }
  return base;
}

export const prefs = new Store<Prefs>(initial());

export function setPref<K extends keyof Prefs>(key: K, value: Prefs[K]): void {
  prefs.update((p) => ({ ...p, [key]: value }));
  try {
    localStorage.setItem(KEY, JSON.stringify(prefs.get()));
  } catch {
    /* ignore */
  }
}
