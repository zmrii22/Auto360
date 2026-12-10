import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { createBatch, enableTestMode, login, open, prepare, snap, startAndWaitExecute, state, traceMessages, waitForSignal } from './helpers.ts';

/**
 * Operator-level test cases against the simulated OLF-4 line. Each maps to a
 * requirement or FAT scenario. Simulation only: no device, network or hardware.
 */

test.describe('access and start conditions', () => {
  test('TC-01 without a login START is disabled and refused; STOP still works', async ({ page }) => {
    await open(page);
    await expect(page.getByTestId('cmd-start')).toHaveAttribute('title', /log in first/);
    await page.locator('body').press('F2');
    await expect(page.getByTestId('toast')).toContainText('Rejected');
    await page.getByTestId('cmd-stop').click();
    // STOP passes the access check and reaches the controller, which judges it on machine state.
    await expect(page.getByTestId('cmd-result')).toContainText('STOP');
    await expect(page.getByTestId('cmd-result')).toContainText('STOPPED');
    await expect(page.getByTestId('cmd-result')).not.toContainText(/log in|session|role/i);
  });

  test('TC-02 START needs a batch and a RESET to IDLE', async ({ page }) => {
    await open(page);
    await login(page, 'op1');
    await expect(page.getByTestId('cmd-start')).toHaveAttribute('title', /RESET/);
    await page.getByTestId('cmd-reset').click();
    await expect(state(page)).toHaveText(/IDLE/, { timeout: 8000 });
    await expect(page.getByTestId('cmd-start')).toHaveAttribute('title', /no batch/);
    await createBatch(page, 'E2E-TC02');
    await expect(page.getByTestId('cmd-start')).not.toHaveAttribute('aria-disabled', 'true');
  });

  test('TC-03 double-clicked START gives exactly one STARTING transition', async ({ page }) => {
    await open(page);
    await prepare(page, 'E2E-TC03');
    await page.getByTestId('cmd-start').dblclick();
    await expect(state(page)).toHaveText(/EXECUTE/, { timeout: 8000 });
    const starts = (await traceMessages(page, 'STATE')).filter((m) => /→ STARTING/.test(m));
    expect(starts).toHaveLength(1);
  });

  test('TC-04 F2 starts and F3 stops from the keyboard; STOP finishes the cycle', async ({ page }) => {
    await open(page);
    await prepare(page, 'E2E-TC04');
    await page.locator('body').press('F2');
    await expect(state(page)).toHaveText(/EXECUTE/, { timeout: 8000 });
    await page.waitForTimeout(1500);
    await page.locator('body').press('F3');
    await expect(state(page)).toHaveText(/STOPPED/, { timeout: 8000 });
    expect((await snap(page)).outputs.DO_IndexStart).toBe(false);
  });

  test('TC-05 three wrong passwords lock the account; an administrator unlocks it', async ({ page }) => {
    await open(page);
    await page.getByTestId('login').click();
    for (let i = 0; i < 3; i++) {
      await page.getByTestId('login-user').fill('op1');
      await page.getByTestId('login-pass').fill('wrong');
      await page.getByTestId('login-submit').click();
      await expect(page.getByTestId('login-error')).toBeVisible();
    }
    await page.getByTestId('demo-op1').click();
    await page.getByTestId('login-submit').click();
    await expect(page.getByTestId('login-error')).toContainText(/locked/i);
    await page.keyboard.press('Escape');

    await login(page, 'adm1');
    await page.getByTestId('nav-settings').click();
    await page.getByTestId('unlock-op1').click();
    await expect(page.getByTestId('users')).not.toContainText('LOCKED');
    await login(page, 'op1');
  });
});

test.describe('faults and alarms', () => {
  test('TC-06 simulated E-stop aborts with ALM-001 and all motion outputs off', async ({ page }) => {
    await open(page);
    await prepare(page, 'E2E-TC06');
    await startAndWaitExecute(page);
    await page.waitForTimeout(1500);
    await page.getByTestId('cmd-estop').click();
    await expect(state(page)).toHaveText(/ABORTED/, { timeout: 5000 });
    const s = await snap(page);
    expect(s.activeAlarmIds).toContain('ALM-001');
    for (const t of ['DO_IndexStart', 'DO_NozzleDive', 'DO_CapperDown', 'DO_CapperSpin', 'DO_PumpDose_1', 'DO_PumpDose_4', 'DO_InfeedEnable']) expect(s.outputs[t], t).toBe(false);
  });

  test('TC-07 acknowledge silences the horn but does not clear the abort', async ({ page }) => {
    await open(page);
    await prepare(page, 'E2E-TC07');
    await startAndWaitExecute(page);
    await page.getByTestId('cmd-estop').click();
    await expect(state(page)).toHaveText(/ABORTED/, { timeout: 5000 });
    expect(await waitForSignal(page, 'DO_Buzzer', true)).toBe(true);
    await page.getByTestId('cmd-ack').click();
    expect(await waitForSignal(page, 'DO_Buzzer', false)).toBe(true);
    await expect(state(page)).toHaveText(/ABORTED/);
  });

  test('TC-08 a light bottle is rejected at tare-in and never filled', async ({ page }) => {
    await open(page);
    await prepare(page, 'E2E-TC08');
    await enableTestMode(page);
    await startAndWaitExecute(page);
    await page.getByTestId('fault-BAD_TARE').click();
    await expect.poll(async () => (await snap(page)).counters.rejectsByReason.TARE, { timeout: 30_000 }).toBeGreaterThan(0);
  });

  test('TC-09 alarm badge counts unacknowledged alarms and the Alarms page lists them', async ({ page }) => {
    await open(page);
    await prepare(page, 'E2E-TC09');
    await page.getByTestId('cmd-estop').click();
    await expect(page.getByTestId('nav-alarms').locator('.badge')).toBeVisible();
    await page.getByTestId('nav-alarms').click();
    await expect(page.getByTestId('active-alarms')).toContainText('ALM-001');
  });
});

test.describe('maintenance and setpoints', () => {
  test('TC-10 an operator cannot jog; a supervisor in MAINTENANCE can, and START is then refused', async ({ page }) => {
    await open(page);
    await login(page, 'op1');
    await page.getByTestId('nav-maintenance').click();
    await expect(page.getByTestId('jog-nozzle')).toHaveAttribute('title', /Supervisor/);

    await login(page, 'sup1');
    await page.getByTestId('nav-maintenance').click();
    await page.getByTestId('mode-maintenance').click();
    await expect(page.getByTestId('machine-mode').first()).toHaveText(/MAINTENANCE/);
    await page.getByTestId('jog-nozzle').click();
    expect(await waitForSignal(page, 'DO_NozzleDive', true)).toBe(true);
    expect(await waitForSignal(page, 'DO_NozzleDive', false)).toBe(true);
    await page.locator('body').press('F2');
    await expect(page.getByTestId('toast')).toContainText('Rejected');
  });

  test('TC-11 an out-of-range setpoint is previewed, refused, keeps the old value and raises ALM-020', async ({ page }) => {
    await open(page);
    await login(page, 'sup1');
    await page.getByTestId('nav-settings').click();
    await page.getByTestId('sp-cycleRateLimit').fill('80');
    await expect(page.getByTestId('sp-preview')).toContainText('out of range');
    await page.getByTestId('sp-reason').fill('E2E range check');
    await page.getByTestId('sp-apply').click();
    await expect(page.getByTestId('sp-result')).toContainText('refused');
    const s = await snap(page);
    expect(s.setpoints.cycleRateLimit).toBe(40);
    expect(s.activeAlarmIds.concat(s.alarms.map((a) => a.id))).toContain('ALM-020');
  });

  test('TC-12 an in-range setpoint needs a reason and lands in the audit trail', async ({ page }) => {
    await open(page);
    await login(page, 'sup1');
    await page.getByTestId('nav-settings').click();
    await page.getByTestId('sp-cycleRateLimit').fill('30');
    await expect(page.getByTestId('sp-apply')).toHaveAttribute('title', /reason/);
    await page.getByTestId('sp-reason').fill('Slower run for E2E');
    await page.getByTestId('sp-apply').click();
    await expect(page.getByTestId('sp-result')).toContainText('accepted');
    expect((await snap(page)).setpoints.cycleRateLimit).toBe(30);
    await page.getByTestId('nav-audit').click();
    await expect(page.getByTestId('audit-table')).toContainText('Slower run for E2E');
  });
});

test.describe('records, traces and routing', () => {
  test('TC-13 the audit chain verifies end to end', async ({ page }) => {
    await open(page);
    await login(page, 'op1');
    await page.getByTestId('nav-audit').click();
    await expect(page.getByTestId('chain-status')).toHaveText(/CHAIN INTACT/);
    await page.getByTestId('verify-chain').click();
    await expect(page.getByTestId('verify-result')).toContainText('verified');
    await expect(page.getByTestId('audit-table')).toContainText('LOGIN');
  });

  test('TC-14 saved trace downloads with passwords redacted and replays to the recorded hash', async ({ page }) => {
    await open(page);
    await prepare(page, 'E2E-TC14');
    await startAndWaitExecute(page);
    await page.waitForTimeout(4000);
    await page.getByTestId('nav-settings').click();
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('save-trace').click()]);
    expect(download.suggestedFilename()).toMatch(/^olf4_trace_seed\d+_t\d+\.json$/);
    const file = await download.path();
    const raw = readFileSync(file, 'utf8');
    expect(raw).not.toContain('op1234');
    const trace = JSON.parse(raw) as { format: string; commands: unknown[]; logicalHash: string };
    expect(trace.format).toBe('olf4-trace');
    expect(trace.commands.length).toBeGreaterThan(0);
    await page.locator('input[type="file"]').setInputFiles(file);
    await expect(page.getByText(/hash \w+ = recorded/)).toBeVisible({ timeout: 30_000 });
  });

  test('TC-15 pause freezes simulated time and Tick advances exactly one 20 ms scan', async ({ page }) => {
    await open(page);
    await page.getByTestId('sim-pause').click();
    const a = await snap(page);
    await page.waitForTimeout(600);
    const b = await snap(page);
    expect(b.tick).toBe(a.tick);
    await page.getByTestId('sim-step').click();
    await expect.poll(async () => (await snap(page)).tick).toBe(a.tick + 1);
    expect((await snap(page)).simulationTimeMs).toBe(a.simulationTimeMs + 20);
  });

  test('TC-16 every screen opens directly from its URL', async ({ page }) => {
    await open(page);
    for (const [id, heading] of [
      ['line', /Line/],
      ['batch', /Batch/],
      ['quality', /Quality/],
      ['maintenance', /Maintenance/],
      ['io', /I\/O/],
      ['alarms', /Alarm/],
      ['audit', /Audit/],
      ['settings', /Settings/],
      ['fat', /FAT/],
      ['arch', /Architecture/],
      ['operator', /Operator/],
      ['plc', /PLC online/],
    ] as const) {
      await page.goto(`./#/${id}`);
      await expect(page.locator('h1')).toHaveText(heading);
      await expect(page.getByTestId(`nav-${id}`)).toHaveAttribute('aria-current', 'page');
    }
  });
});
