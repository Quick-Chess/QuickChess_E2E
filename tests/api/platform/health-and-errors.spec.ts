import { apiContext, errorCodeOf, isBackendReady } from '#src/api/setup.ts';
import { body, expectError, newHttpClient } from '#src/api/client.ts';
import { expect, test } from '#src/fixtures/api.ts';

/** The public endpoints, and how malformed requests are refused. */

test('GET /health and /health/ready: alive, and the database is reachable', async () => {
  const http = await newHttpClient();
  const health = await http.get('/health');
  expect(health.status()).toBe(200);
  expect(await health.json()).toMatchObject({ status: 'ok', uptimeSeconds: expect.any(Number) });
  expect((await http.get('/health/ready')).status()).toBe(200);
  await http.dispose();
});

test('GET /app/version: the Android app’s minimum version and download link', async () => {
  const http = await newHttpClient();
  const response = await http.get('/app/version');
  expect(response.status()).toBe(200);
  const { android } = await body<{ android: { minVersion: string | null; latestUrl: string } }>(
    response,
  );
  expect(android.latestUrl).toMatch(/^https:\/\//);
  // null when MIN_ANDROID_VERSION isn't set (CI, and production until it is needed).
  expect(android.minVersion ?? '1.0.0').toMatch(/^\d+\.\d+\.\d+$/);
  await http.dispose();
});

test('an unknown route is 404 ROUTE_NOT_FOUND', async () => {
  const http = await newHttpClient();
  await expectError(await http.get('/no-such-route'), 404, 'ROUTE_NOT_FOUND');
  await http.dispose();
});

test('malformed bodies: bad JSON is 400 INVALID_JSON, over 100 kB is 413 PAYLOAD_TOO_LARGE', async ({
  newPlayer,
}) => {
  const player = await newPlayer();
  const headers = { 'Content-Type': 'application/json' };
  await expectError(
    await player.http.post('/games', { headers, data: '{"color": ' }),
    400,
    'INVALID_JSON',
  );
  await expectError(
    await player.http.post('/games', {
      headers,
      data: JSON.stringify({ color: 'white', padding: 'x'.repeat(110_000) }),
    }),
    413,
    'PAYLOAD_TOO_LARGE',
  );
});

test('CSRF: a change from a page on another site is refused with 403 FORBIDDEN_ORIGIN', async ({
  newPlayer,
}) => {
  const player = await newPlayer();
  const response = await player.http.post('/games', {
    data: { color: 'white' },
    headers: { Origin: 'https://evil.example' },
  });
  expect(response.status()).toBe(403);
  expect(await errorCodeOf(response)).toBe('FORBIDDEN_ORIGIN');
});

// Moved from the browser suite's ui/site/pages.spec.ts (#103); it overlaps the /health/ready test above.
test('the API answers its readiness check (database reachable)', async () => {
  const api = await apiContext();
  expect(await isBackendReady(api)).toBe(true);
  await api.dispose();
});
