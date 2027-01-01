/**
 * The public endpoints a load balancer, a status page or the Android app calls without a session:
 * /health, /health/ready and /app/version.
 */
import { apiContext, isBackendReady } from '#src/api/setup.ts';
import { expectJson, newHttpClient } from '#src/api/http.ts';
import { appVersionSchema, healthSchema, readySchema } from '#src/api/schemas.ts';
import { expect, test } from '#src/fixtures/api.ts';

test('GET /health: alive, with the uptime', async () => {
  const http = await newHttpClient();

  const health = await expectJson(await http.get('/health'), 200, healthSchema);

  expect(health.uptimeSeconds).toBeGreaterThanOrEqual(0);
  await http.dispose();
});

test('GET /health/ready: ready, the database is reachable', async () => {
  const http = await newHttpClient();

  await expectJson(await http.get('/health/ready'), 200, readySchema);
  await http.dispose();
});

test('the readiness check the suite waits on agrees', async () => {
  const api = await apiContext();

  expect(await isBackendReady(api)).toBe(true);
  await api.dispose();
});

test('GET /app/version: the Android app’s minimum version (or none) and an https download link', async () => {
  const http = await newHttpClient();

  const { android } = await expectJson(await http.get('/app/version'), 200, appVersionSchema);

  expect(android.latestUrl).toMatch(/^https:\/\//);
  // null when MIN_ANDROID_VERSION isn't set (CI, and production until it is needed).
  expect(android.minVersion ?? '1.0.0').toMatch(/^\d+\.\d+\.\d+$/);
  await http.dispose();
});
