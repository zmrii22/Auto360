import { useSyncExternalStore } from 'react';
import { runtime, type UiState } from './runtime.ts';
import { prefs, type Prefs } from './prefs.ts';

export function useUi(): UiState {
  return useSyncExternalStore(runtime.ui.subscribe, runtime.ui.get);
}

export function usePrefs(): Prefs {
  return useSyncExternalStore(prefs.subscribe, prefs.get);
}
