/**
 * GET /me/game: the player's game in the server's memory, waiting or being played (one at most,
 * backend #175), or null. Finished games are in /me/past-games.
 */
import { createGame, expectError, newHttpClient } from '#src/api/http.ts';
import { currentGameOf } from '#src/api/pool.ts';
import { expect, reusePlayers, test } from '#src/fixtures/api.ts';

const players = reusePlayers();

test('no game → null', async () => {
  const [alice] = await players.take(1);

  expect(await currentGameOf(alice)).toBeNull();
});

test('a waiting game: its id, your colour, no opponent, no moves; a game by link', async () => {
  const [alice] = await players.take(1);
  const gameId = await createGame(alice, 'white');

  expect(await currentGameOf(alice)).toEqual({
    gameId,
    status: 'waiting',
    yourColor: 'white',
    opponent: null,
    movesPlayed: 0,
    bot: null,
    takebacks: 0,
    matchmaking: false,
    createdAt: expect.any(String),
  });
});

test('a game being played: each player sees the other as the opponent, and the moves', async ({
  liveGame,
}) => {
  const [alice, bob] = await players.take(2);
  const { gameId, ws } = await liveGame(alice, bob);

  await ws.white.move('e2e4', 1);

  expect(await currentGameOf(alice)).toMatchObject({
    gameId,
    status: 'active',
    yourColor: 'white',
    opponent: { name: bob.account.username },
    movesPlayed: 1,
  });
  expect(await currentGameOf(bob)).toMatchObject({
    gameId,
    yourColor: 'black',
    opponent: { name: alice.account.username },
  });
});

test('never someone else’s game', async ({ liveGame }) => {
  const [alice, bob, carol] = await players.take(3);
  await liveGame(alice, bob);

  expect(await currentGameOf(carol)).toBeNull();
});

test('null again once the game is over', async ({ liveGame }) => {
  const [alice, bob] = await players.take(2);
  const { ws } = await liveGame(alice, bob);

  ws.white.send({ type: 'resign' });
  await ws.white.nextState((g) => g.status === 'finished');

  expect(await currentGameOf(alice)).toBeNull();
});

test('the old list route (GET /me/games) is gone → 404', async () => {
  const [alice] = await players.take(1);

  expect((await alice.http.get('/me/games')).status()).toBe(404);
});

test('without a session → 401 MISSING_TOKEN', async () => {
  const http = await newHttpClient();

  await expectError(await http.get('/me/game'), 401, 'MISSING_TOKEN');
  await http.dispose();
});
