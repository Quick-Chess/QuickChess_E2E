/**
 * Insights (GET /insights/summary and /trends, backend #106): for signed-in players; numbers only,
 * never anyone's name. 30 requests a minute per player.
 */
import { expectError, expectJson, newHttpClient } from '#src/api/http.ts';
import { insightsSummarySchema, insightsTrendsSchema } from '#src/api/schemas.ts';
import { expect, reusePlayers, test } from '#src/fixtures/api.ts';

const players = reusePlayers();

test('the summary: players, games, server and apps, with the database up', async () => {
  const [player] = await players.take(1);

  const summary = await expectJson(
    await player.http.get('/insights/summary'),
    200,
    insightsSummarySchema,
  );

  expect(summary.players.accounts.total).toBeGreaterThanOrEqual(1);
  expect(summary).toMatchObject({ server: { database: { status: 'up' } } });
});

test('the summary names nobody', async () => {
  const [player] = await players.take(1);

  const text = await (await player.http.get('/insights/summary')).text();

  expect(text).not.toContain(player.account.username);
  expect(text).not.toContain(player.account.email);
});

for (const range of ['24h', '7d', '30d']) {
  test(`the trends over ${range}: activity and the period before`, async () => {
    const [player] = await players.take(1);

    const trends = await expectJson(
      await player.http.get(`/insights/trends?range=${range}&utcOffset=330`),
      200,
      insightsTrendsSchema,
    );

    expect(trends.activity.length).toBeGreaterThan(0);
  });
}

test('a range that isn’t 24h, 7d or 30d → 400 VALIDATION_ERROR', async () => {
  const [player] = await players.take(1);

  await expectError(await player.http.get('/insights/trends?range=1y'), 400, 'VALIDATION_ERROR');
});

test('a UTC offset that isn’t a real time zone’s → 400 VALIDATION_ERROR', async () => {
  const [player] = await players.take(1);

  await expectError(
    await player.http.get('/insights/trends?range=7d&utcOffset=7'),
    400,
    'VALIDATION_ERROR',
  );
});

test('signed out → 401 MISSING_TOKEN on both', async () => {
  const http = await newHttpClient();

  await expectError(await http.get('/insights/summary'), 401, 'MISSING_TOKEN');
  await expectError(await http.get('/insights/trends?range=7d'), 401, 'MISSING_TOKEN');
  await http.dispose();
});
