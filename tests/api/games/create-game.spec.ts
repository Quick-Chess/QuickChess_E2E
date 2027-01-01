/**
 * Creating a game over HTTP (POST /games): the creator's seat, the colour and the answer's shape.
 * One game per player (backend #175): each test's game is cancelled after it (src/api/pool.ts), so
 * one account serves every test here.
 */
import { expectError, expectJson } from '#src/api/http.ts';
import { currentGameOf } from '#src/api/pool.ts';
import { playerGameSchema } from '#src/api/schemas.ts';
import { expect, reusePlayers, test } from '#src/fixtures/api.ts';

const players = reusePlayers();

for (const [color, other] of [
  ['white', 'black'],
  ['black', 'white'],
] as const) {
  test(`as ${color}: the creator takes that seat, the other stays empty`, async () => {
    const [creator] = await players.take(1);

    const game = await expectJson(
      await creator.http.post('/games', { data: { color } }),
      201,
      playerGameSchema,
    );

    expect(game).toMatchObject({
      status: 'waiting',
      role: 'player',
      yourColor: color,
      [color]: { name: creator.account.username },
      [other]: null,
      moves: [],
      result: null,
    });
  });
}

test('random: the server gives the creator one of the two seats', async () => {
  const [creator] = await players.take(1);

  const game = await expectJson(
    await creator.http.post('/games', { data: { color: 'random' } }),
    201,
    playerGameSchema,
  );

  expect(game[game.yourColor]).toEqual({ name: creator.account.username });
});

test('no body: a random colour, private, 10 minutes per side', async () => {
  const [creator] = await players.take(1);

  const game = await expectJson(await creator.http.post('/games'), 201, playerGameSchema);

  expect(game).toMatchObject({
    visibility: 'private',
    timeControl: { initialMs: 600_000, incrementMs: 0 },
  });
  expect(game[game.yourColor]).toEqual({ name: creator.account.username });
});

test('the new game is the creator’s current game (GET /me/game)', async () => {
  const [creator] = await players.take(1);

  const game = await expectJson(
    await creator.http.post('/games', { data: { color: 'white' } }),
    201,
    playerGameSchema,
  );

  expect(await currentGameOf(creator)).toMatchObject({
    gameId: game.gameId,
    status: 'waiting',
    yourColor: 'white',
    opponent: null,
  });
});

test('a bad colour → 400 VALIDATION_ERROR, and no game is created', async () => {
  const [creator] = await players.take(1);

  await expectError(
    await creator.http.post('/games', { data: { color: 'red' } }),
    400,
    'VALIDATION_ERROR',
  );

  expect(await currentGameOf(creator)).toBeNull();
});
