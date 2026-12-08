import { expect, test, type Page } from '@playwright/test';

/**
 * Browser E2E for the simulation HMI. Everything here acts on the in-browser
 * virtual machine; nothing touches a network device or real equipment.
 */

const SHOTS = 'docs/evidence/screenshots';

async function open(page: Page, hash = '/overview') {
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

const state = (page: Page) => page.getByTestId('machine-state');
const simState = (page: Page) => page.evaluate(() => (window as unknown as { __autoline: { latest(): { machineState: string } } }).__autoline.latest().machineState);

test('loads with simulation badge, 3D canvas and no runtime errors', async ({ page }) => {
  const errors = await open(page);
  await expect(page.getByTestId('sim-badge')).toContainText('SIMULATED MACHINE');
  await expect(page.locator('canvas').first()).toBeVisible();
  await expect(state(page)).toHaveText(/IDLE/);
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${SHOTS}/01-overview-idle.png` });
  expect(errors).toEqual([]);
});

test('START runs the line, products are counted, STOP returns to IDLE', async ({ page }) => {
  await open(page);
  await page.getByTestId('cmd-start').click();
  await expect(state(page)).toHaveText(/PRECHECK|RUNNING/);
  await expect(state(page)).toHaveText(/RUNNING/, { timeout: 8000 });
  // Counts are exit-confirmed, so wait for real products to reach a bin.
  await expect
    .poll(async () => {
      const t = (await Promise.all(['count-a', 'count-b', 'count-rej'].map((id) => page.getByTestId(id).innerText()))).map((x) => Number.parseInt(x, 10) || 0);
      return t.reduce((a, b) => a + b, 0);
    }, { timeout: 40_000 })
    .toBeGreaterThan(0);
  await page.screenshot({ path: `${SHOTS}/02-overview-running.png` });
  await page.getByTestId('cmd-stop').click();
  await expect(state(page)).toHaveText(/STOPPING|IDLE/);
  await expect(state(page)).toHaveText(/IDLE/, { timeout: 15_000 });
});

test('injected drive fault latches, RESET is refused until cleared, and reset never restarts', async ({ page }) => {
  await open(page, '/config');
  await page.getByTestId('pref-testmode').check();
  await page.getByTestId('nav-overview').click();
  await expect(page.getByTestId('fault-panel')).toBeVisible();
  await page.getByTestId('cmd-start').click();
  await expect(state(page)).toHaveText(/RUNNING/, { timeout: 8000 });

  await page.getByTestId('fault-DRIVE_FAULT').click();
  await expect(state(page)).toHaveText(/FAULT/, { timeout: 5000 });
  await expect(page.getByTestId('alarm-list')).toContainText('ALM-003');
  await page.screenshot({ path: `${SHOTS}/03-fault-drive-trip.png` });

  // Reset while the condition is still present: the HMI disables it with a
  // stated reason, and the controller itself rejects it (F5 bypasses the button).
  await expect(page.getByTestId('cmd-reset')).toHaveAttribute('aria-disabled', 'true');
  await expect(page.getByTestId('cmd-reset')).toHaveAttribute('title', /ALM-003/);
  await page.locator('body').press('F5');
  await expect(page.getByTestId('toast')).toContainText('Rejected');
  await expect(state(page)).toHaveText(/FAULT/);

  // Clear the cause, acknowledge, reset: machine goes to IDLE and stays there.
  await page.getByTestId('fault-DRIVE_FAULT').click();
  await page.getByTestId('cmd-ack').click();
  await page.getByTestId('cmd-reset').click();
  await expect(state(page)).toHaveText(/IDLE/, { timeout: 5000 });
  await page.waitForTimeout(2000);
  expect(await simState(page)).toBe('IDLE');
});

test('every screen renders', async ({ page }) => {
  const errors = await open(page);
  const pages = ['overview', 'auto', 'manual', 'io', 'alarms', 'production', 'config', 'fat', 'arch'];
  let i = 10;
  for (const id of pages) {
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
  await page.getByTestId('io-filter').fill('Div');
  await expect(page.getByTestId('io-table')).not.toContainText('DI_EStopHealthy');
  await expect(page.getByTestId('io-table')).toContainText('DI_DivA_Home');
});

test('FAT runner executes all 18 virtual scenarios and reports real results', async ({ page }) => {
  await open(page, '/fat');
  await page.getByTestId('fat-run-all').click();
  await expect(page.getByTestId('fat-summary')).toHaveText(/18\/18 PASS|\d+\/18 PASS · [1-9]/, { timeout: 110_000 });
  await page.screenshot({ path: `${SHOTS}/04-fat-runner.png`, fullPage: true });
  await expect(page.getByTestId('fat-summary')).toHaveText(/^18\/18 PASS/);
});

test('mobile layout keeps the badge and machine state visible', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  await expect(page.getByTestId('sim-badge')).toBeVisible();
  await expect(state(page)).toBeVisible();
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${SHOTS}/05-mobile-overview.png`, fullPage: true });
});
