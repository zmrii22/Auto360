import { defineConfig, devices } from '@playwright/test';

/**
 * E2E against the production build served on loopback.
 * Uses the locally installed Microsoft Edge (channel 'msedge') so no browser
 * download or admin rights are needed. Set PW_CHANNEL=chromium in CI, where
 * `npx playwright install chromium` is allowed.
 */
const channel = process.env.PW_CHANNEL ?? 'msedge';

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 120_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [['list'], ['json', { outputFile: 'test-results/e2e-results.json' }]],
  use: {
    baseURL: 'http://127.0.0.1:4173/',
    ...(channel === 'chromium' ? {} : { channel }),
    viewport: { width: 1600, height: 900 },
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'desktop', use: { ...devices['Desktop Edge'], ...(channel === 'chromium' ? { channel: undefined } : { channel }), viewport: { width: 1600, height: 900 } } }],
  webServer: {
    command: 'npm run preview',
    url: 'http://127.0.0.1:4173/',
    reuseExistingServer: true,
    timeout: 60_000,
  },
});
