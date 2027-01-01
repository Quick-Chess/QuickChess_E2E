/**
 * Playwright settings. The apps must already be running (CI: .github/workflows/e2e.yml starts
 * them; locally: docs/running-locally.md). Settings come from src/config/env.ts.
 *
 * Projects (the layout: docs/writing-tests.md):
 *   setup        tests/setup/*.setup.ts: the API is up and reaches its database.
 *   api          tests/api/<area>/*.spec.ts: the HTTP API and the WebSocket protocol, no browser
 *                (src/fixtures/api.ts).
 *   ui           tests/ui/<area>/*.spec.ts: real browsers. White plays in Chromium, Black in
 *                Firefox (src/fixtures/ui.ts).
 *   matchmaking  tests/api/matchmaking and tests/ui/matchmaking: every test that presses Play,
 *                one at a time (Play pairs any two searchers on the server).
 *   Alone: npm run test:api, test:ui, test:matchmaking.
 */
import { defineConfig, devices } from '@playwright/test';
import { config } from '#src/config/env.ts';

const CI = Boolean(process.env.CI);

/** Every test that presses Play, in either suite. */
const MATCHMAKING = /tests[\\/](api|ui)[\\/]matchmaking[\\/].*\.spec\.ts$/;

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
        ['./src/reporting/api-timings-reporter.ts'],
      ]
    : [
        ['list'],
        ['html', { open: 'on-failure', outputFolder: 'playwright-report' }],
        ['./src/reporting/api-timings-reporter.ts'],
      ],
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
    { name: 'setup', testMatch: /tests[\\/]setup[\\/].*\.setup\.ts$/ },
    {
      name: 'api',
      dependencies: ['setup'],
      testMatch: /tests[\\/]api[\\/].*\.spec\.ts$/,
      testIgnore: MATCHMAKING,
      // A file's first test signs up its players (several seconds each on the test database).
      timeout: 60_000,
    },
    {
      name: 'ui',
      dependencies: ['setup'],
      testMatch: /tests[\\/]ui[\\/].*\.spec\.ts$/,
      testIgnore: MATCHMAKING,
      use: { ...devices['Desktop Chrome'] },
    },
    {
      // One worker: Play pairs ANY two searchers on the server, so two Play tests running at once
      // could be matched with each other's players (src/api/matchmaking.ts).
      name: 'matchmaking',
      dependencies: ['setup'],
      testMatch: MATCHMAKING,
      workers: 1,
      fullyParallel: false,
      use: { ...devices['Desktop Chrome'] },
    },
  ],
});
