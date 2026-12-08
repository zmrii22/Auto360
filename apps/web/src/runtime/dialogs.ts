/** Which modal dialog is open. UI state only; never machine state. */
import type { SignMeaning } from '@autoline/contracts';
import { Store } from './store.ts';

export interface DialogState {
  login: boolean;
  sign: { batchNo: string; meaning: SignMeaning } | null;
}

export const dialogs = new Store<DialogState>({ login: false, sign: null });

export const openLogin = (): void => dialogs.set({ ...dialogs.get(), login: true });
export const openSign = (batchNo: string, meaning: SignMeaning): void => dialogs.set({ ...dialogs.get(), sign: { batchNo, meaning } });
export const closeDialogs = (): void => dialogs.set({ login: false, sign: null });
