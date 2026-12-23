import { body, expectError, newHttpClient } from '../../src/api-client.ts';
import { expect, test } from '../../src/api-fixtures.ts';

/** Insights (backend #106): logged-in players only; the numbers' shape. */

test('Insights need a session', async () => {
  const http = await newHttpClient();
  await expectError(await http.get('/insights/summary'), 401, 'MISSING_TOKEN');
  await expectError(await http.get('/insights/trends?range=7d'), 401, 'MISSING_TOKEN');
  await http.dispose();
});

test('the summary: players, games, server and apps; never anyone’s name', async ({ newPlayer }) => {
  const player = await newPlayer();
  const response = await player.http.get('/insights/summary');
  expect(response.status()).toBe(200);
  const summary = await body<{ players: { accounts: { total: number } } }>(response);
  expect(summary).toMatchObject({
    players: { online: expect.any(Number), accounts: { total: expect.any(Number) } },
    games: { live: expect.any(Number), maxLiveGames: expect.any(Number) },
    server: { uptimeSeconds: expect.any(Number), database: { status: 'up' } },
    apps: { minAndroidVersion: expect.any(String) },
  });
  expect(summary.players.accounts.total).toBeGreaterThanOrEqual(1);
  expect(JSON.stringify(summary)).not.toContain(player.account.username);
});

test('the trends per range; a bad range or offset is 400', async ({ newPlayer }) => {
  const player = await newPlayer();
  for (const range of ['24h', '7d', '30d']) {
    const response = await player.http.get(`/insights/trends?range=${range}&utcOffset=330`);
    expect(response.status(), range).toBe(200);
    expect(await response.json()).toMatchObject({
      activity: expect.any(Array),
      previous: { games: expect.any(Number), signups: expect.any(Number) },
    });
  }
  await expectError(await player.http.get('/insights/trends?range=1y'), 400, 'VALIDATION_ERROR');
  await expectError(
    await player.http.get('/insights/trends?range=7d&utcOffset=7'),
    400,
    'VALIDATION_ERROR',
  );
});
