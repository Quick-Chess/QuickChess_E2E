/**
 * One game per player (backend #175), while your game is being played, against a person or the
 * computer: creating or opening another game is 409 GAME_IN_PROGRESS with status active. Your own
 * game is checked first (then another game, then the seats), so a player with a game hears about
 * it even at a full game. Once the game ends or is cancelled, the player is free again.
 */
import { botGamesOn, startBotGame } from '#src/api/bots.ts';
import { createGame, expectJson } from '#src/api/http.ts';
import { gameInProgressSchema } from '#src/api/schemas.ts';
import { expect, reusePlayers, test } from '#src/fixtures/api.ts';

const players = reusePlayers();

/** The 409 GAME_IN_PROGRESS and the game it points at. */
async function expectInProgress(
  response: Parameters<typeof expectJson>[0],
  gameId: string,
  status: 'waiting' | 'active',
) {
  const refused = await expectJson(response, 409, gameInProgressSchema);
  expect(refused.error.details).toEqual({ gameId, status });
}

test('its creator creating another → 409 GAME_IN_PROGRESS, status active', async ({ liveGame }) => {
  const [white, black] = await players.take(2);
  const { gameId } = await liveGame(white, black);

  await expectInProgress(await white.http.post('/games', { data: {} }), gameId, 'active');
});

test('the player who joined creating another → 409 GAME_IN_PROGRESS, status active', async ({
  liveGame,
}) => {
  const [white, black] = await players.take(2);
  const { gameId } = await liveGame(white, black);

  await expectInProgress(await black.http.post('/games', { data: {} }), gameId, 'active');
});

test('opening someone’s waiting game → 409 GAME_IN_PROGRESS, pointing at yours', async ({
  liveGame,
}) => {
  const [white, black, carol] = await players.take(3);
  const { gameId } = await liveGame(white, black);
  const waiting = await createGame(carol);

  await expectInProgress(await white.http.get(`/games/${waiting}`), gameId, 'active');
});

test('opening a full game → 409 GAME_IN_PROGRESS (yours first), not GAME_FULL', async ({
  liveGame,
}) => {
  const [white, black, carol, dave] = await players.take(4);
  const { gameId } = await liveGame(white, black);
  const full = await liveGame(carol, dave);

  await expectInProgress(await white.http.get(`/games/${full.gameId}`), gameId, 'active');
});

test('a game against the computer counts too: creating a game → 409 GAME_IN_PROGRESS', async () => {
  const [player] = await players.take(1);
  // eslint-disable-next-line playwright/no-skipped-test -- locally, only where the backend has none (CI has them)
  test.skip(!(await botGamesOn(player)), 'This backend has no bot games');
  const { gameId } = await startBotGame(player);

  await expectInProgress(await player.http.post('/games', { data: {} }), gameId, 'active');
});

test('a game against the computer counts too: opening someone’s game → 409 GAME_IN_PROGRESS', async () => {
  const [player, someone] = await players.take(2);
  // eslint-disable-next-line playwright/no-skipped-test -- locally, only where the backend has none (CI has them)
  test.skip(!(await botGamesOn(player)), 'This backend has no bot games');
  const { gameId } = await startBotGame(player);
  const theirs = await createGame(someone);

  await expectInProgress(await player.http.get(`/games/${theirs}`), gameId, 'active');
});

test('free again after a resignation: both players can create a game', async ({ liveGame }) => {
  const [white, black] = await players.take(2);
  const { ws } = await liveGame(white, black);

  ws.white.send({ type: 'resign' });
  await ws.black.nextState((g) => g.status === 'finished');

  for (const player of [white, black]) {
    expect((await player.http.post('/games', { data: {} })).status()).toBe(201);
  }
});

test('free again after cancelling your waiting game: you can create a game', async () => {
  const [alice] = await players.take(1);
  const mine = await createGame(alice);

  expect((await alice.http.delete(`/games/${mine}`)).status()).toBe(204);

  expect((await alice.http.post('/games', { data: {} })).status()).toBe(201);
});
