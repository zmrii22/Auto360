import { useSyncExternalStore } from 'react';
import { runtime, type UiState } from './runtime.ts';
import { prefs, type Prefs } from './prefs.ts';
import { dialogs, type DialogState } from './dialogs.ts';

export function useUi(): UiState {
  return useSyncExternalStore(runtime.ui.subscribe, runtime.ui.get);
}

export function usePrefs(): Prefs {
  return useSyncExternalStore(prefs.subscribe, prefs.get);
}

export function useDialogs(): DialogState {
  return useSyncExternalStore(dialogs.subscribe, dialogs.get);
}