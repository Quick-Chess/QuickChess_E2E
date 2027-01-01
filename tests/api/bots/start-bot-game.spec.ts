/**
 * Starting a game against the computer (POST /games/bot, backend #60-#62): active at once, the
 * bot on the other side. One game per player (backend #175) counts bot games too.
 */
import { botGamesHere, startBotGame } from '#src/api/bots.ts';
import { expectError, expectJson, newHttpClient } from '#src/api/http.ts';
import { gameInProgressSchema } from '#src/api/schemas.ts';
import { expect, reusePlayers, test } from '#src/fixtures/api.ts';

const players = reusePlayers();

test.beforeEach(async () => {
  // eslint-disable-next-line playwright/no-skipped-test -- locally, only where the backend has none (CI has them)
  test.skip(!(await botGamesHere()), 'This backend has no bot games, or they are switched off');
});

test('as White: active at once, the bot plays Black', async () => {
  const [player] = await players.take(1);

  const game = await startBotGame(player, { level: 1, color: 'white' });

  expect(game).toMatchObject({
    status: 'active',
    yourColor: 'white',
    white: { name: player.account.username },
    bot: { color: 'black', level: 1 },
  });
  // The bot's seat carries its display name (backend game/bot.ts botPlayer).
  expect(game.black?.name).toBe(game.bot?.name);
});

test('as Black: the bot plays White', async () => {
  const [player] = await players.take(1);

  const game = await startBotGame(player, { level: 1, color: 'black' });

  expect(game).toMatchObject({ yourColor: 'black', bot: { color: 'white' } });
});

test('without a session → 401 MISSING_TOKEN', async () => {
  const anonymous = await newHttpClient();

  await expectError(
    await anonymous.post('/games/bot', { data: { level: 1 } }),
    401,
    'MISSING_TOKEN',
  );
  await anonymous.dispose();
});

for (const [problem, data] of [
  ['no level', {}],
  ['level 9', { level: 9 }],
  ['a level and an Elo', { level: 1, elo: 1500 }],
  ['colour red', { level: 1, color: 'red' }],
] as const) {
  test(`${problem} → 400 VALIDATION_ERROR`, async () => {
    const [player] = await players.take(1);

    await expectError(await player.http.post('/games/bot', { data }), 400, 'VALIDATION_ERROR');
  });
}

test('a second bot game while one is being played → 409 GAME_IN_PROGRESS, pointing at it', async () => {
  const [player] = await players.take(1);
  const { gameId } = await startBotGame(player, { level: 1, color: 'white' });

  const refused = await expectJson(
    await player.http.post('/games/bot', { data: { level: 2 } }),
    409,
    gameInProgressSchema,
  );

  expect(refused.error.details).toEqual({ gameId, status: 'active' });
});
