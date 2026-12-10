import { expect, test } from '@playwright/test';
import { SHOTS, createBatch, enableTestMode, login, open, prepare, snap, startAndWaitExecute, state, timeScale } from './helpers.ts';

/**
 * Browser E2E for the OLF-4 simulation HMI. Everything here acts on the
 * in-browser virtual machine; nothing touches a network device or real equipment.
 */

test('loads with simulation badge, 3D canvas, STOPPED state and no runtime errors', async ({ page }) => {
  const errors = await open(page);
  await expect(page.getByTestId('sim-badge')).toContainText('SIMULATED MACHINE');
  await expect(page.locator('canvas').first()).toBeVisible();
  await expect(state(page)).toHaveText(/STOPPED/);
  await expect(page.getByTestId('cmd-start')).toHaveAttribute('aria-disabled', 'true');
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${SHOTS}/01-overview-stopped.png` });
  expect(errors).toEqual([]);
});

test('full batch: produce to target, sign as performed, release by a second person', async ({ page }) => {
  const errors = await open(page);
  await prepare(page, 'E2E-BATCH-40', 'R-100', 40);
  await startAndWaitExecute(page);
  await timeScale(page, 4);
  await expect.poll(async () => Number.parseInt(await page.getByTestId('count-good').innerText(), 10) || 0, { timeout: 30_000 }).toBeGreaterThan(0);
  await page.screenshot({ path: `${SHOTS}/02-overview-execute.png` });
  await expect(state(page)).toHaveText(/COMPLETE$/, { timeout: 60_000 });
  await timeScale(page, 1);

  const s = await snap(page);
  expect(s.counters.good).toBeGreaterThanOrEqual(40);
  expect(s.gmp.batch?.status).toBe('COMPLETE');
  expect(s.gmp.batch?.reconciliation.balanced).toBe(true);

  await page.getByTestId('nav-batch').click();
  await expect(page.getByTestId('recon-status')).toHaveText('BALANCED');
  await page.getByTestId('sign-performed').click();
  await page.getByTestId('sign-pass').fill('op1234');
  await page.getByTestId('sign-submit').click();
  await expect(page.getByTestId('ebr-status')).toHaveText(/CLOSED/);

  // The performer may not release their own batch.
  await expect(page.getByTestId('sign-released')).toHaveAttribute('aria-disabled', 'true');
  await login(page, 'sup1');
  await page.getByTestId('nav-batch').click();
  await page.getByTestId('sign-released').click();
  await page.getByTestId('sign-pass').fill('sup1234');
  await page.getByTestId('sign-submit').click();
  await expect(page.getByTestId('ebr-status')).toHaveText(/RELEASED/);
  await expect(page.getByTestId('signatures')).toContainText('Demo Operator');
  await expect(page.getByTestId('signatures')).toContainText('Demo Supervisor');
  await page.screenshot({ path: `${SHOTS}/03-batch-released.png`, fullPage: true });
  expect(errors).toEqual([]);
});

test('guard door aborts; CLEAR is refused while open; recovery needs clearance and never restarts', async ({ page }) => {
  await open(page);
  await prepare(page, 'E2E-ABORT');
  await enableTestMode(page);
  await startAndWaitExecute(page);
  await page.waitForTimeout(2500);

  await page.getByTestId('fault-DOOR_OPEN').click();
  await expect(state(page)).toHaveText(/ABORTED/, { timeout: 5000 });
  await expect(page.getByTestId('alarm-list')).toContainText('ALM-002');
  await page.screenshot({ path: `${SHOTS}/04-abort-guard-door.png` });

  // While the door is open the HMI disables CLEAR with a reason, and the controller refuses F5.
  await expect(page.getByTestId('cmd-reset')).toHaveAttribute('aria-disabled', 'true');
  await expect(page.getByTestId('cmd-reset')).toHaveAttribute('title', /ALM-002/);
  await page.locator('body').press('F5');
  await expect(page.getByTestId('toast')).toContainText('Rejected');
  await expect(state(page)).toHaveText(/ABORTED/);

  await page.getByTestId('fault-DOOR_OPEN').click();
  await page.getByTestId('cmd-ack').click();
  await page.getByTestId('cmd-reset').click();
  await expect(state(page)).toHaveText(/STOPPED/, { timeout: 5000 });
  await expect(page.getByTestId('line-clearance')).toBeVisible();
  await expect(page.getByTestId('cmd-reset')).toHaveAttribute('aria-disabled', 'true');

  await page.getByTestId('remove-bottles').click();
  await page.getByTestId('confirm-clearance').click();
  await page.getByTestId('cmd-reset').click();
  await expect(state(page)).toHaveText(/IDLE/, { timeout: 8000 });
  await page.waitForTimeout(2000);
  expect((await snap(page)).state).toBe('IDLE');

  const s = await snap(page);
  expect(s.gmp.batch?.reconciliation.balanced).toBe(true);
  expect(s.counters.cleared).toBeGreaterThan(0);
});

test('every screen renders', async ({ page }) => {
  const errors = await open(page);
  await login(page, 'op1');
  await createBatch(page, 'E2E-SCREENS');
  const pages = ['overview', 'line', 'batch', 'quality', 'maintenance', 'io', 'alarms', 'audit', 'settings', 'fat', 'arch', 'operator'];
  let i = 10;
  for (const id of pages) {
    if (i === 21) i = 23; // 21-22 are the PLC page shots from operator-plc.spec.ts
    await page.getByTestId(`nav-${id}`).click();
    await expect(page).toHaveURL(new RegExp(`#/${id}$`));
    await expect(page.locator('h1, [data-testid="machine-state"]').first()).toBeVisible();
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${SHOTS}/${i++}-page-${id}.png` });
  }
  expect(errors).toEqual([]);
});

test('I/O page filters and lists the dictionary', async ({ page }) => {
  await open(page, '/io');
  await expect(page.getByTestId('io-table')).toContainText('DI_EStopHealthy');
  await page.getByTestId('io-filter').fill('Pump');
  await expect(page.getByTestId('io-table')).not.toContainText('DI_EStopHealthy');
  await expect(page.getByTestId('io-table')).toContainText('DO_PumpDose_1');
});

test('FAT runner executes every virtual scenario and reports real results', async ({ page }) => {
  await open(page, '/fat');
  await page.getByTestId('fat-run-all').click();
  // The summary updates as each scenario finishes; wait until all 24 have run.
  await expect.poll(async () => Number(/^\d+\/(\d+)/.exec(await page.getByTestId('fat-summary').innerText())?.[1] ?? 0), { timeout: 110_000 }).toBe(24);
  await page.screenshot({ path: `${SHOTS}/05-fat-runner.png`, fullPage: true });
  await expect(page.getByTestId('fat-summary')).toHaveText(/^24\/24 PASS · 0 not passed$/);
});

test('mobile layout keeps the badge and machine state visible', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  await expect(page.getByTestId('sim-badge')).toBeVisible();
  await expect(state(page)).toBeVisible();
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${SHOTS}/06-mobile-overview.png`, fullPage: true });
});
