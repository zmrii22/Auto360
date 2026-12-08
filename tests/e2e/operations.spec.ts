import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { enableTestMode, open, snap, startAndWaitRunning, state, traceMessages, waitForSignal } from './helpers.ts';

/**
 * Operator-path test cases (browser, simulation only). Each one mirrors a
 * requirement or FAT scenario and acts through the real HMI controls.
 */

test.describe('start and stop', () => {
  test('TC-01 double-clicked START gives exactly one PRECHECK transition (FR-002, FAT-14)', async ({ page }) => {
    await open(page);
    await page.getByTestId('cmd-start').dblclick();
    await expect(state(page)).toHaveText(/RUNNING/, { timeout: 8000 });
    const transitions = (await traceMessages(page, 'STATE')).filter((m) => m.startsWith('IDLE → PRECHECK'));
    expect(transitions).toHaveLength(1);
  });

  test('TC-02 F2 starts and F3 stops from the keyboard', async ({ page }) => {
    await open(page);
    await page.locator('body').press('F2');
    await expect(state(page)).toHaveText(/RUNNING/, { timeout: 8000 });
    await page.locator('body').press('F3');
    await expect(state(page)).toHaveText(/IDLE/, { timeout: 15_000 });
  });

  test('TC-03 STOP while running de-energises the feeder at once and the belt reaches standstill (FR-003)', async ({ page }) => {
    await open(page);
    await startAndWaitRunning(page);
    await page.getByTestId('cmd-stop').click();
    await expect.poll(async () => (await snap(page)).outputs.DO_FeederEnable).toBe(false);
    await expect(state(page)).toHaveText(/IDLE/, { timeout: 15_000 });
    const s = await snap(page);
    expect(s.outputs.DO_ConveyorRun).toBe(false);
    expect(s.inputs.AI_ActualSpeed as number).toBeLessThanOrEqual(0.01);
  });
});

test.describe('faults and alarms', () => {
  test('TC-04 simulated E-stop trips to FAULT with ALM-001 and all motion outputs off (FR-004)', async ({ page }) => {
    await open(page);
    await startAndWaitRunning(page);
    await page.getByTestId('cmd-estop').click();
    await expect(state(page)).toHaveText(/FAULT/, { timeout: 5000 });
    await expect(page.getByTestId('alarm-list')).toContainText('ALM-001');
    const s = await snap(page);
    expect(s.outputs.DO_ConveyorRun).toBe(false);
    expect(s.outputs.DO_FeederEnable).toBe(false);
    expect(s.outputs.DO_LampRed).toBe(true);
  });

  test('TC-05 acknowledge silences the buzzer but does not reset the fault (FR-005)', async ({ page }) => {
    await open(page);
    await enableTestMode(page);
    await startAndWaitRunning(page);
    await page.getByTestId('fault-LOW_AIR').click();
    await expect(state(page)).toHaveText(/FAULT/, { timeout: 5000 });
    await expect.poll(async () => (await snap(page)).outputs.DO_Buzzer).toBe(true);
    await page.getByTestId('cmd-ack').click();
    await expect.poll(async () => (await snap(page)).outputs.DO_Buzzer).toBe(false);
    await expect(state(page)).toHaveText(/FAULT/);
    expect((await snap(page)).activeAlarmIds).toContain('ALM-004');
  });

  test('TC-06 alarm badge counts unacknowledged alarms and the Alarms page lists them (FR-013)', async ({ page }) => {
    await open(page);
    await enableTestMode(page);
    await page.getByTestId('fault-GUARD_OPEN').click();
    await expect(page.getByTestId('nav-alarms')).toContainText('1');
    await page.getByTestId('nav-alarms').click();
    await expect(page.getByTestId('active-alarms')).toContainText('ALM-002');
  });

  test('TC-07 jam faults with ALM-005 and recovery never restarts on its own (FAT-07)', async ({ page }) => {
    await open(page);
    await enableTestMode(page);
    await startAndWaitRunning(page);
    await page.waitForTimeout(3000); // let products reach the belt
    await page.getByTestId('fault-JAM').click();
    await expect(state(page)).toHaveText(/FAULT/, { timeout: 10_000 });
    expect((await snap(page)).activeAlarmIds).toContain('ALM-005');
    await page.getByTestId('fault-JAM').click(); // clear the jam
    await page.getByTestId('cmd-ack').click();
    await page.getByTestId('cmd-reset').click();
    await expect(state(page)).toHaveText(/IDLE/, { timeout: 5000 });
    await page.waitForTimeout(1500);
    expect((await snap(page)).machineState).toBe('IDLE');
  });
});

test.describe('manual mode', () => {
  test('TC-08 jog is disabled in AUTO with a stated reason (FR-001, FAT-17)', async ({ page }) => {
    await open(page, '/manual');
    await expect(page.getByTestId('jog-a')).toHaveAttribute('aria-disabled', 'true');
    await expect(page.getByTestId('jog-a')).toHaveAttribute('title', /MANUAL/i);
  });

  test('TC-09 in MANUAL a diverter jog extends and returns home (FR-023)', async ({ page }) => {
    await open(page, '/manual');
    await page.getByTestId('mode-manual').click();
    await expect.poll(async () => (await snap(page)).mode).toBe('MANUAL');
    // The UI republishes every ~80 ms; wait until the button is enabled for MANUAL.
    await expect(page.getByTestId('jog-a')).not.toHaveAttribute('aria-disabled', 'true');
    await page.getByTestId('jog-a').click();
    expect(await waitForSignal(page, 'DI_DivA_Extended', true)).toBe(true);
    expect(await waitForSignal(page, 'DI_DivA_Home', true)).toBe(true);
    expect((await snap(page)).outputs.DO_DivA_Extend).toBe(false);
  });

  test('TC-10 mode change is refused while the line is running', async ({ page }) => {
    await open(page);
    await startAndWaitRunning(page);
    await page.getByTestId('nav-manual').click();
    await expect(page.getByTestId('mode-manual')).toHaveAttribute('aria-disabled', 'true');
    await expect(page.getByTestId('mode-manual')).toHaveAttribute('title', /only in IDLE/);
  });
});

test.describe('configuration and traces', () => {
  test('TC-11 out-of-range speed is previewed, refused, keeps the old value and raises ALM-012 (FR-022, FAT-18)', async ({ page }) => {
    await open(page, '/config');
    await page.getByTestId('param-speed').fill('5');
    await expect(page.getByTestId('audit-preview')).toContainText('out of range');
    await page.getByTestId('apply-config').click();
    await expect(page.getByTestId('config-result')).toContainText('refused');
    const s = await snap(page);
    expect(s.config.speedSetpoint).toBe(0.45);
    expect(s.activeAlarmIds).toContain('ALM-012');
  });

  test('TC-12 in-range speed is accepted and drives the belt at the new reference', async ({ page }) => {
    await open(page, '/config');
    await page.getByTestId('param-speed').fill('0.6');
    await page.getByTestId('apply-config').click();
    await expect(page.getByTestId('config-result')).toContainText('accepted');
    expect((await snap(page)).config.speedSetpoint).toBe(0.6);
    await page.getByTestId('nav-overview').click();
    await startAndWaitRunning(page);
    await expect.poll(async () => (await snap(page)).outputs.AO_SpeedRef).toBe(0.6);
  });

  test('TC-13 saved trace downloads and replays to the recorded hash (FR-016, NFR-001)', async ({ page }) => {
    await open(page);
    await startAndWaitRunning(page);
    await page.waitForTimeout(4000);
    await page.getByTestId('nav-config').click();
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('save-trace').click()]);
    expect(download.suggestedFilename()).toMatch(/^autoline360_trace_seed\d+_t\d+\.json$/);
    const file = await download.path();
    const trace = JSON.parse(readFileSync(file, 'utf8')) as { format: string; seed: number; commands: unknown[]; logicalHash: string };
    expect(trace.format).toBe('autoline360-trace');
    expect(trace.commands.length).toBeGreaterThan(0);

    await page.locator('input[type="file"]').setInputFiles(file);
    await expect(page.getByText(/hash \w+ = recorded/)).toBeVisible({ timeout: 30_000 });
  });
});

test.describe('simulation controls and routing', () => {
  test('TC-14 pause freezes simulated time and Tick advances exactly one 20 ms scan (NFR-002)', async ({ page }) => {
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

  test('TC-15 every screen opens directly from its URL', async ({ page }) => {
    await open(page);
    for (const [id, heading] of [
      ['auto', /Auto/i],
      ['manual', /Manual/i],
      ['io', /I\/O/i],
      ['alarms', /Alarm/i],
      ['production', /Production/i],
      ['config', /Configuration/i],
      ['fat', /FAT/i],
      ['arch', /Architecture/i],
    ] as const) {
      await page.goto(`./#/${id}`);
      await expect(page.locator('h1')).toHaveText(heading);
      await expect(page.getByTestId(`nav-${id}`)).toHaveAttribute('aria-current', 'page');
    }
  });
});
