import { defineConfig, devices } from '@playwright/test';

// The browser tests drive the dashboard against a real engine that
// e2e/seed/seed.py has filled with known runs. ORCHER_UI_URL is the
// dashboard, `pnpm dev` by default, which proxies /api/v1 to the engine.
export default defineConfig({
  testDir: './e2e',
  // One page at a time: the tests share one engine and its runs.
  workers: 1,
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  // ORCHER_E2E_REPORT keeps a second run's report apart from the first
  reporter: [['list'], ['html', { open: 'never', outputFolder: process.env.ORCHER_E2E_REPORT ?? 'playwright-report' }]],
  use: {
    baseURL: process.env.ORCHER_UI_URL ?? 'http://localhost:3000',
    viewport: { width: 1440, height: 900 },
    // The report shows what each test saw and lets a reviewer replay it.
    screenshot: 'on',
    trace: process.env.ORCHER_E2E_TRACE === 'off' ? 'off' : 'on',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } }],
});
