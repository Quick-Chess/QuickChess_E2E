/**
 * Playwright settings. The apps must already be running (CI: .github/workflows/e2e.yml starts
 * them; locally: docs/running-locally.md). Settings come from src/config.ts.
 *
 * Projects:
 *   setup  tests/global.setup.ts: the API is up and reaches its database. Accounts are made by
 *          each test (src/accounts.ts).
 *   e2e    every *.spec.ts, after setup. White plays in Chromium, Black in Firefox
 *          (src/fixtures.ts).
 *   api    tests/api/*.api.spec.ts: the HTTP API and the WebSocket protocol, no browser
 *          (src/api-fixtures.ts). Every test signs up its own throwaway accounts.
 *          Alone: npx playwright test --project=api
 */
import { defineConfig, devices } from '@playwright/test';
import { config } from './src/config.ts';

const CI = Boolean(process.env.CI);

export default defineConfig({
  testDir: 'tests',
  outputDir: 'test-results',
  // Each test plays its own game on accounts of its own (one game per player, backend #175), so
  // tests never affect each other and run fully in parallel.
  fullyParallel: true,
  // CI: 4, the CPUs of GitHub's standard Linux runner for a public repository (#67); a browser
  // test opens two browsers, and the apps run on the same machine. Locally: Playwright's
  // default, half the CPUs.
  workers: CI ? 4 : undefined,
  forbidOnly: CI,
  // One retry in CI, so a network hiccup shows as "flaky" in the report instead of failing the
  // pull request; locally a failure is a failure.
  retries: CI ? 1 : 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: CI
    ? [
        ['list'],
        ['github'],
        ['html', { open: 'never', outputFolder: 'playwright-report' }],
        ['junit', { outputFile: 'test-results/junit.xml' }],
        ['json', { outputFile: 'test-results/results.json' }],
      ]
    : [['list'], ['html', { open: 'on-failure', outputFolder: 'playwright-report' }]],
  use: {
    baseURL: config.frontendUrl,
    serviceWorkers: 'block',
    // CI: HTTPS with a throwaway self-signed certificate (scripts/tls-proxy.mjs).
    ignoreHTTPSErrors: true,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
    actionTimeout: 10_000,
    navigationTimeout: 20_000,
    locale: 'en-US',
  },
  projects: [
    { name: 'setup', testMatch: /global\.setup\.ts/ },
    {
      name: 'e2e',
      dependencies: ['setup'],
      testIgnore: /tests[\\/]api[\\/]/,
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'api',
      testMatch: /tests[\\/]api[\\/].*\.api\.spec\.ts$/,
      timeout: 30_000,
    },
  ],
});
