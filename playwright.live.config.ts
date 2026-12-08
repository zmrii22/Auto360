import { defineConfig, devices } from '@playwright/test';

/**
 * Runs the full E2E suite plus deployment checks against the published site.
 *   npm run test:live
 *   LIVE_URL=https://<user>.github.io/<repo>/ npm run test:live
 * Screenshots go to test-results/, not to the committed evidence folder.
 */
const baseURL = process.env.LIVE_URL ?? 'https://zmrii22.github.io/Auto360/';
const channel = process.env.PW_CHANNEL ?? 'msedge';
process.env.SHOTS_DIR = 'test-results/live-screenshots';

export default defineConfig({
  testDir: 'tests',
  testMatch: ['e2e/**/*.spec.ts', 'live/**/*.spec.ts'],
  timeout: 120_000,
  expect: { timeout: 15_000 },
  workers: 1,
  retries: 1, // network to a public host can blip; failures still fail after one retry
  reporter: [['list'], ['json', { outputFile: 'test-results/live-results.json' }]],
  use: {
    baseURL,
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'live-desktop',
      use: { ...devices['Desktop Edge'], ...(channel === 'chromium' ? { channel: undefined } : { channel }), viewport: { width: 1600, height: 900 } },
    },
  ],
});
