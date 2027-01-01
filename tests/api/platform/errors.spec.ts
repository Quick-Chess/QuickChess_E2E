/**
 * How the API refuses malformed requests, all in the same shape: { error: { code, message } }.
 */
import { errorCodeOf } from '#src/api/setup.ts';
import { expectError, expectJson, newHttpClient } from '#src/api/http.ts';
import { apiErrorSchema } from '#src/api/schemas.ts';
import { expect, reusePlayers, test } from '#src/fixtures/api.ts';

const players = reusePlayers();

const JSON_HEADERS = { 'Content-Type': 'application/json' };

test('an unknown route → 404 ROUTE_NOT_FOUND, in the error shape', async () => {
  const http = await newHttpClient();

  const refused = await expectJson(await http.get('/no-such-route'), 404, apiErrorSchema);

  expect(refused.error.code).toBe('ROUTE_NOT_FOUND');
  await http.dispose();
});

test('a body that isn’t JSON → 400 INVALID_JSON', async () => {
  const [player] = await players.take(1);

  await expectError(
    await player.http.post('/games', { headers: JSON_HEADERS, data: '{"color": ' }),
    400,
    'INVALID_JSON',
  );
});

test('a body over 100 kB → 413 PAYLOAD_TOO_LARGE; no game is created', async () => {
  const [player] = await players.take(1);

  await expectError(
    await player.http.post('/games', {
      headers: JSON_HEADERS,
      data: JSON.stringify({ color: 'white', padding: 'x'.repeat(110_000) }),
    }),
    413,
    'PAYLOAD_TOO_LARGE',
  );

  expect(await (await player.http.get('/me/game')).json()).toBeNull();
});

test('CSRF: a change from a page on another site → 403 FORBIDDEN_ORIGIN', async () => {
  const [player] = await players.take(1);

  const response = await player.http.post('/games', {
    data: { color: 'white' },
    headers: { Origin: 'https://evil.example' },
  });

  expect(response.status()).toBe(403);
  expect(await errorCodeOf(response)).toBe('FORBIDDEN_ORIGIN');
});

test('CSRF: a sign-in from a page on another site → 403 FORBIDDEN_ORIGIN, before better-auth', async () => {
  const [player] = await players.take(1);
  const http = await newHttpClient();

  const response = await http.post('/api/auth/sign-in/username', {
    data: { username: player.account.username, password: player.account.password },
    headers: { Origin: 'https://evil.example' },
  });

  expect(response.status()).toBe(403);
  expect(await errorCodeOf(response)).toBe('FORBIDDEN_ORIGIN');
  await http.dispose();
});
