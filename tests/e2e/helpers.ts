import { expect, type Page } from '@playwright/test';

/** Where screenshots go. The live config redirects them away from committed evidence. */
export const SHOTS = process.env.SHOTS_DIR ?? 'docs/evidence/screenshots';

export interface Snap {
  state: string;
  mode: string;
  step: string;
  tick: number;
  simulationTimeMs: number;
  setpoints: Record<string, number>;
  outputs: Record<string, boolean | number>;
  inputs: Record<string, boolean | number>;
  activeAlarmIds: string[];
  alarms: Array<{ id: string; acknowledged: boolean; active: boolean }>;
  counters: { loaded: number; good: number; rejected: number; cleared: number; cycles: number; rejectsByReason: Record<string, number> };
  plant: { bottlesInMachine: number; activeFaults: string[] };
  lineClearancePending: boolean;
  gmp: {
    session: { username: string; role: string } | null;
    batch: { batchNo: string; status: string; reconciliation: { balanced: boolean; unaccounted: number }; signatures: Array<{ meaning: string; username: string }> } | null;
    auditCount: number;
    chain: { ok: boolean; brokenAt: number | null };
  };
}

/** Opens the app with clean preferences and collects page and console errors. */
export async function open(page: Page, hash = '/overview'): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await page.addInitScript(() => window.localStorage.clear());
  await page.goto(`./#${hash}`);
  await expect(page.getByTestId('sim-badge')).toBeVisible();
  return errors;
}

/** Read-only view of the latest controller snapshot (exposed by main.tsx). */
export function snap(page: Page): Promise<Snap> {
  return page.evaluate(() => (window as unknown as { __autoline: { latest(): unknown } }).__autoline.latest() as never);
}

/** Messages of all trace events of one kind, in order. */
export function traceMessages(page: Page, kind: string): Promise<string[]> {
  return page.evaluate(
    (k) => (window as unknown as { __autoline: { sim: { trace: Array<{ kind: string; message: string }> } } }).__autoline.sim.trace.filter((e) => e.kind === k).map((e) => e.message),
    kind,
  );
}

/** Waits inside the page, every animation frame, until a signal reaches a value. */
export function waitForSignal(page: Page, tag: string, value: boolean, timeoutMs = 3000): Promise<boolean> {
  return page.evaluate(
    ({ tag, value, timeoutMs }) =>
      new Promise<boolean>((resolve) => {
        const rt = (window as unknown as { __autoline: { latest(): { inputs: Record<string, unknown>; outputs: Record<string, unknown> } } }).__autoline;
        const end = performance.now() + timeoutMs;
        const check = () => {
          const s = rt.latest();
          const v = tag in s.inputs ? s.inputs[tag] : s.outputs[tag];
          if (v === value) resolve(true);
          else if (performance.now() > end) resolve(false);
          else requestAnimationFrame(check);
        };
        check();
      }),
    { tag, value, timeoutMs },
  );
}

/** Runs simulation time faster in the page (time scale only; tick length unchanged). */
export function timeScale(page: Page, k: number): Promise<void> {
  return page.evaluate((x) => (window as unknown as { __autoline: { setTimeScale(n: number): void } }).__autoline.setTimeScale(x), k);
}

export const state = (page: Page) => page.getByTestId('machine-state');

/** Logs in through the header dialog using a demo-account fill button. */
export async function login(page: Page, user: 'op1' | 'sup1' | 'adm1'): Promise<void> {
  const current = await snap(page);
  if (current.gmp.session?.username === user) return;
  if (current.gmp.session) await page.getByTestId('logout').click();
  await page.getByTestId('login').click();
  await expect(page.getByTestId('login-dialog')).toBeVisible();
  await page.getByTestId(`demo-${user}`).click();
  await page.getByTestId('login-submit').click();
  await expect(page.getByTestId('login-dialog')).toBeHidden();
  await expect(page.getByTestId('session-user')).toContainText(user);
}

/** Creates a batch from the Batch page and returns to the Overview. */
export async function createBatch(page: Page, batchNo: string, recipe = 'R-100', target = 0): Promise<void> {
  await page.getByTestId('nav-batch').click();
  await page.getByTestId('batch-input').fill(batchNo);
  await page.getByTestId('recipe-select').selectOption(recipe);
  await page.getByTestId('target-input').fill(String(target));
  await page.getByTestId('create-batch-submit').click();
  await expect(page.getByTestId('ebr-status')).toHaveText(/IN PROGRESS/);
  await page.getByTestId('nav-overview').click();
}

/** Operator logs in, creates a batch, resets to IDLE. */
export async function prepare(page: Page, batchNo = 'E2E-0001', recipe = 'R-100', target = 0): Promise<void> {
  await login(page, 'op1');
  await createBatch(page, batchNo, recipe, target);
  await page.getByTestId('cmd-reset').click();
  await expect(state(page)).toHaveText(/IDLE/, { timeout: 8000 });
}

export async function startAndWaitExecute(page: Page): Promise<void> {
  await page.getByTestId('cmd-start').click();
  await expect(state(page)).toHaveText(/EXECUTE/, { timeout: 8000 });
}

export async function enableTestMode(page: Page): Promise<void> {
  await page.getByTestId('nav-settings').click();
  await page.getByTestId('pref-testmode').check();
  await page.getByTestId('nav-overview').click();
  await expect(page.getByTestId('fault-panel')).toBeVisible();
}
