import { expect, type Page } from '@playwright/test';

/** Where screenshots go. The live config redirects them away from committed evidence. */
export const SHOTS = process.env.SHOTS_DIR ?? 'docs/evidence/screenshots';

interface Snap {
  machineState: string;
  mode: string;
  tick: number;
  simulationTimeMs: number;
  config: { speedSetpoint: number };
  outputs: Record<string, boolean | number>;
  inputs: Record<string, boolean | number>;
  activeAlarmIds: string[];
  alarms: Array<{ id: string; acknowledged: boolean }>;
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

/**
 * Waits inside the page, checking every animation frame, until an input or
 * output reaches a value. Short pulses (a 600 ms jog) cannot slip between samples.
 */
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

export const state = (page: Page) => page.getByTestId('machine-state');

export async function enableTestMode(page: Page): Promise<void> {
  await page.getByTestId('nav-config').click();
  await page.getByTestId('pref-testmode').check();
  await page.getByTestId('nav-overview').click();
  await expect(page.getByTestId('fault-panel')).toBeVisible();
}

export async function startAndWaitRunning(page: Page): Promise<void> {
  await page.getByTestId('cmd-start').click();
  await expect(state(page)).toHaveText(/RUNNING/, { timeout: 8000 });
}
