import { expect, test, type Page } from '@playwright/test';
import { SHOTS, enableTestMode, login, open, prepare, snap, startAndWaitExecute, state } from './helpers.ts';

/**
 * Operator guidance and the simulated PLC online view. Simulation only:
 * the PLC page shows the ST source next to values from the TS controller.
 */

const step = (page: Page, n: number) => page.getByTestId(`guide-step-${n}`);
const nowStep = (page: Page) => page.locator('[data-testid^="guide-step-"][aria-current="step"]');
const doNow = (page: Page) => page.getByTestId('guide-action');

test.describe('operator guidance', () => {
  test('TC-17 guidance walks a new operator from log-in to production, one step at a time', async ({ page }) => {
    const errors = await open(page, '/operator');
    await expect(page.getByTestId('op-banner')).toContainText('Stopped');
    await expect(nowStep(page)).toContainText('Log in');
    await page.screenshot({ path: `${SHOTS}/07-operator-first-step.png` });

    await doNow(page).click();
    await page.getByTestId('demo-op1').click();
    await page.getByTestId('login-submit').click();
    await expect(step(page, 1)).toContainText('Logged in as op1');
    await expect(nowStep(page)).toContainText('Create a batch');

    await doNow(page).click();
    await expect(page).toHaveURL(/#\/batch$/);
    await page.getByTestId('batch-input').fill('E2E-TC17');
    await page.getByTestId('target-input').fill('0');
    await page.getByTestId('create-batch-submit').click();
    await page.getByTestId('nav-operator').click();

    await expect(nowStep(page)).toContainText('Press RESET');
    await doNow(page).click();
    await expect(page.getByTestId('op-banner')).toContainText('Ready to start', { timeout: 8000 });
    await expect(nowStep(page)).toContainText('Press START');
    await doNow(page).click();
    await expect(page.getByTestId('op-banner')).toContainText('Running', { timeout: 8000 });
    await expect(page.getByTestId('guidance')).toContainText('Normal production');
    await expect(page.getByTestId('station-strip')).toContainText('WORKING', { timeout: 8000 });
    expect(errors).toEqual([]);
  });

  test('TC-18 after a guard-door abort, guidance leads through the full recovery in the right order', async ({ page }) => {
    await open(page);
    await prepare(page, 'E2E-TC18');
    await enableTestMode(page);
    await startAndWaitExecute(page);
    await page.waitForTimeout(2000);
    await page.getByTestId('nav-operator').click();
    await page.getByTestId('fault-DOOR_OPEN').click();
    await expect(state(page)).toHaveText(/ABORTED/, { timeout: 5000 });

    await expect(nowStep(page)).toContainText('guard door open');
    await expect(nowStep(page)).toContainText('ALM-002');
    await expect(doNow(page)).toHaveCount(0); // fixing the cause is a physical action, not a button
    await page.screenshot({ path: `${SHOTS}/08-operator-abort-guidance.png` });

    await page.getByTestId('fault-DOOR_OPEN').click(); // door closed
    await expect(nowStep(page)).toContainText('Acknowledge');
    await doNow(page).click();
    await expect(nowStep(page)).toContainText('Press CLEAR');
    await doNow(page).click();
    await expect(state(page)).toHaveText(/STOPPED/, { timeout: 5000 });
    await expect(nowStep(page)).toContainText('Remove every bottle');
    await doNow(page).click();
    await expect(nowStep(page)).toContainText('Confirm line clearance');
    await doNow(page).click();
    await expect(nowStep(page)).toContainText('Press RESET');
    await doNow(page).click();
    await expect(state(page)).toHaveText(/IDLE/, { timeout: 8000 });

    const s = await snap(page);
    expect(s.gmp.batch?.reconciliation.balanced).toBe(true);
    expect(s.counters.cleared).toBeGreaterThan(0);
  });
});

test.describe('PLC online view', () => {
  test('TC-19 shows the real ST source with live values and says it is simulated', async ({ page }) => {
    const errors = await open(page, '/plc');
    await expect(page.getByTestId('plc-disclaimer')).toContainText('not connected to a PLC');
    await expect(page.getByTestId('plc-disclaimer')).toContainText('NOT_VERIFIED');
    await expect(page.getByTestId('plc-run')).toContainText('RUN');
    await expect(page.getByTestId('st-code')).toContainText('PROGRAM PRG_Main');
    await expect(page.getByTestId('watch-table').locator('tr', { hasText: 'GVL_HMI.eState' })).toContainText('STOPPED');

    // Clicking a monitored variable in the code adds it to the watch list.
    await page.getByTestId('st-code').getByRole('button', { name: 'xSuspend', exact: true }).first().click();
    await expect(page.getByTestId('watch-table')).toContainText('xSuspend');

    await page.getByTestId('pou-FB_FillStation').click();
    await expect(page.getByTestId('st-code')).toContainText('FUNCTION_BLOCK FB_FillStation');
    await page.screenshot({ path: `${SHOTS}/21-page-plc.png` });
    expect(errors).toEqual([]);
  });

  test('TC-20 ladder coils follow the controller outputs through start and abort', async ({ page }) => {
    await open(page);
    await prepare(page, 'E2E-TC20');
    await startAndWaitExecute(page);
    await page.getByTestId('nav-plc').click();
    await page.getByTestId('view-ld').click();
    const ladder = page.getByTestId('ladder');
    await expect(ladder.getByRole('img', { name: 'DO_LampGreen is TRUE' })).toBeVisible();
    await expect(ladder.getByRole('img', { name: 'DO_OutfeedRun is TRUE' })).toBeVisible();
    await expect(ladder.getByRole('img', { name: 'xBasicOk is TRUE' })).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/22-page-plc-ladder.png` });

    // Open the guard door from the test panel, then come back to the ladder.
    await enableTestMode(page);
    await page.getByTestId('fault-DOOR_OPEN').click();
    await page.getByRole('button', { name: 'Close test panel' }).click();
    await page.getByTestId('nav-plc').click();
    await page.getByTestId('view-ld').click();
    await expect(ladder.getByRole('img', { name: 'DO_LampRed is TRUE' })).toBeVisible({ timeout: 5000 });
    await expect(ladder.getByRole('img', { name: 'DO_LampGreen is FALSE' })).toBeVisible();
    await expect(ladder.getByRole('img', { name: 'DO_OutfeedRun is FALSE' })).toBeVisible();
    await expect(ladder.getByRole('img', { name: 'xBasicOk is FALSE' })).toBeVisible();
    const s = await snap(page);
    expect(s.outputs.DO_LampRed).toBe(true);
    expect(s.outputs.DO_OutfeedRun).toBe(false);
  });
});

test('TC-21 operator page keeps START refused with a reason until a batch exists', async ({ page }) => {
  await open(page, '/operator');
  await login(page, 'op1');
  await expect(page.getByTestId('cmd-start')).toHaveAttribute('aria-disabled', 'true');
  await expect(page.getByTestId('cmd-start')).toHaveAttribute('title', /RESET|batch/);
  await expect(nowStep(page)).toContainText('Create a batch');
});
