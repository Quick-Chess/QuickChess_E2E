/**
 * One game per player (backend #175), while your game waits for an opponent: creating, starting a
 * bot game or opening someone else's game is 409 GAME_IN_PROGRESS with your game's id; your game
 * is never touched. Your own game's link still works.
 */
import { botGamesOn } from '#src/api/bots.ts';
import { createGame, expectJson } from '#src/api/http.ts';
import { currentGameOf } from '#src/api/pool.ts';
import { gameInProgressSchema, playerGameSchema } from '#src/api/schemas.ts';
import { GameSocket } from '#src/api/socket.ts';
import { expect, reusePlayers, test } from '#src/fixtures/api.ts';

const players = reusePlayers();

test('creating another game → 409 GAME_IN_PROGRESS, pointing at yours; yours still waits', async () => {
  const [alice] = await players.take(1);
  const mine = await createGame(alice);

  const refused = await expectJson(
    await alice.http.post('/games', { data: {} }),
    409,
    gameInProgressSchema,
  );

  expect(refused.error.details).toEqual({ gameId: mine, status: 'waiting' });
  expect(await currentGameOf(alice)).toMatchObject({ gameId: mine, status: 'waiting' });
});

test('starting a game against the computer → 409 GAME_IN_PROGRESS', async () => {
  const [alice] = await players.take(1);
  // eslint-disable-next-line playwright/no-skipped-test -- locally, only where the backend has none (CI has them)
  test.skip(!(await botGamesOn(alice)), 'This backend has no bot games');
  const mine = await createGame(alice);

  const refused = await expectJson(
    await alice.http.post('/games/bot', { data: { level: 1, color: 'white' } }),
    409,
    gameInProgressSchema,
  );

  expect(refused.error.details).toEqual({ gameId: mine, status: 'waiting' });
});

test('reading someone else’s game → 409 GAME_IN_PROGRESS; both games stay as they were', async () => {
  const [alice, bob] = await players.take(2);
  const mine = await createGame(alice);
  const theirs = await createGame(bob, 'black');

  const refused = await expectJson(
    await alice.http.get(`/games/${theirs}`),
    409,
    gameInProgressSchema,
  );

  expect(refused.error.details).toEqual({ gameId: mine, status: 'waiting' });
  expect(await currentGameOf(bob)).toMatchObject({ gameId: theirs, opponent: null });
});

test('connecting to someone else’s game → closed with 4431', async () => {
  const [alice, bob] = await players.take(2);
  await createGame(alice);
  const theirs = await createGame(bob, 'black');

  const socket = await GameSocket.connect(theirs, { cookie: await alice.cookie() });

  expect((await socket.closed).code).toBe(4431);
});

test('opening your own game’s link again: the same game, and its socket gives no offer', async () => {
  const [alice] = await players.take(1);
  const mine = await createGame(alice, 'white');

  expect(
    await expectJson(await alice.http.get(`/games/${mine}`), 200, playerGameSchema),
  ).toMatchObject({ gameId: mine, status: 'waiting', black: null });
  const socket = await GameSocket.join(mine, alice);

  expect(socket.received.map((m) => m.type)).not.toContain('seat_available');
});
