/**
 * Reading a live game (GET /games/:id): its players get the whole game with their colour; anyone
 * else gets only what backend #188 and #201 allow. How public games look to others (the spectator
 * view): tests/api/spectating/.
 */
import { createGame, expectError, expectJson, newHttpClient } from '#src/api/http.ts';
import { playerGameSchema, visitorPreviewSchema } from '#src/api/schemas.ts';
import { expect, reusePlayers, test } from '#src/fixtures/api.ts';

const players = reusePlayers();

/** Well-formed, but no such game. */
const UNKNOWN_ID = 'Zxcvbnmz';

test('its creator reads the waiting game, with their colour', async () => {
  const [white] = await players.take(1);
  const gameId = await createGame(white, 'white');

  const game = await expectJson(await white.http.get(`/games/${gameId}`), 200, playerGameSchema);

  expect(game).toMatchObject({
    gameId,
    status: 'waiting',
    yourColor: 'white',
    white: { name: white.account.username },
    black: null,
    moves: [],
  });
});

test('once both sit, each player reads the active game with their own colour', async ({
  liveGame,
}) => {
  const [white, black] = await players.take(2);
  const { gameId } = await liveGame(white, black);

  for (const [player, color] of [
    [white, 'white'],
    [black, 'black'],
  ] as const) {
    expect(
      await expectJson(await player.http.get(`/games/${gameId}`), 200, playerGameSchema),
    ).toMatchObject({ status: 'active', yourColor: color });
  }
});

test('someone else sees a private waiting game only as a preview: no moves, no clock', async () => {
  const [white, stranger] = await players.take(2);
  const gameId = await createGame(white, 'white', 'private');

  const preview = await expectJson(
    await stranger.http.get(`/games/${gameId}`),
    200,
    visitorPreviewSchema,
  );

  expect(preview).toMatchObject({ gameId, canJoin: true, canWatch: false, creatorColor: 'white' });
  expect(preview).not.toHaveProperty('moves');
  expect(preview).not.toHaveProperty('clock');
});

test('someone else gets 403 GAME_PRIVATE for a private game being played', async ({ liveGame }) => {
  const [white, black, stranger] = await players.take(3);
  const { gameId } = await liveGame(white, black, 'private');

  await expectError(await stranger.http.get(`/games/${gameId}`), 403, 'GAME_PRIVATE');
});

test('signed out → 401 MISSING_TOKEN, even for a real game', async () => {
  const [white] = await players.take(1);
  const gameId = await createGame(white);
  const anonymous = await newHttpClient();

  await expectError(await anonymous.get(`/games/${gameId}`), 401, 'MISSING_TOKEN');
  await anonymous.dispose();
});

test('an id with no live game → 404 GAME_NOT_FOUND', async () => {
  const [player] = await players.take(1);

  await expectError(await player.http.get(`/games/${UNKNOWN_ID}`), 404, 'GAME_NOT_FOUND');
});

test('a malformed id → 400 VALIDATION_ERROR', async () => {
  const [player] = await players.take(1);

  await expectError(await player.http.get('/games/abc'), 400, 'VALIDATION_ERROR');
});
