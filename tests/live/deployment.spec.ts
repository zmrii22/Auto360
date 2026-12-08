import { expect, test } from '@playwright/test';
import { prepare, startAndWaitExecute } from '../e2e/helpers.ts';

/**
 * Checks specific to the published static site (GitHub Pages). Run with
 * `npm run test:live`. Read-only: these tests only load public pages.
 */

test.describe('published static demo', () => {
  test('LV-01 served over HTTPS with the simulation title and description', async ({ page, baseURL }) => {
    expect(baseURL).toMatch(/^https:\/\//);
    const res = await page.goto('./');
    expect(res?.status()).toBe(200);
    await expect(page).toHaveTitle(/AutoLine 360/);
    await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', /Simulation only/);
    await expect(page.getByTestId('sim-badge')).toContainText('SIMULATED MACHINE');
  });

  test('LV-02 every asset loads from the same origin under the project sub-path, with no failures', async ({ page, baseURL }) => {
    const origin = new URL(baseURL!).origin;
    const base = new URL(baseURL!).pathname;
    const failed: string[] = [];
    const foreign: string[] = [];
    page.on('response', (r) => {
      if (r.status() >= 400) failed.push(`${r.status()} ${r.url()}`);
    });
    page.on('request', (r) => {
      const u = new URL(r.url());
      if (u.protocol === 'data:' || u.protocol === 'blob:') return;
      if (u.origin !== origin || !u.pathname.startsWith(base)) foreign.push(r.url());
    });
    await page.goto('./#/overview');
    await expect(page.locator('canvas').first()).toBeVisible();
    await page.waitForLoadState('networkidle');
    expect(failed).toEqual([]);
    expect(foreign).toEqual([]);
  });

  test('LV-03 the site opens no WebSocket and makes no API calls while the machine runs', async ({ page }) => {
    const sockets: string[] = [];
    const xhr: string[] = [];
    page.on('websocket', (ws) => sockets.push(ws.url()));
    page.on('request', (r) => {
      if (r.resourceType() === 'xhr' || r.resourceType() === 'fetch') xhr.push(r.url());
    });
    await page.goto('./#/overview');
    await prepare(page, 'LIVE-LV03');
    await startAndWaitExecute(page);
    await page.waitForTimeout(3000);
    expect(sockets).toEqual([]);
    // fetch/xhr allowed only for the site's own static files (fonts, modules)
    expect(xhr.filter((u) => !/\.(woff2?|js|css|json)(\?|$)/.test(u))).toEqual([]);
  });

  test('LV-04 a deep link survives a full reload (hash routing, no server rewrites)', async ({ page }) => {
    await page.goto('./#/fat');
    await page.reload();
    await expect(page.locator('h1')).toHaveText(/FAT/);
    await expect(page.getByText('VIRTUAL ONLY')).toBeVisible();
  });

  test('LV-05 a reload starts a fresh simulation in STOPPED with no session, never a "still running" machine', async ({ page }) => {
    await page.goto('./#/overview');
    await prepare(page, 'LIVE-LV05');
    await startAndWaitExecute(page);
    await page.reload();
    await expect(page.getByTestId('machine-state')).toHaveText(/STOPPED/);
    await expect(page.getByTestId('login')).toBeVisible();
  });
});
