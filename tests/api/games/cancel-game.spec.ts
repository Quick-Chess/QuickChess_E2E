/**
 * Cancelling a game (DELETE /games/:id): only its creator, only while it waits for an opponent.
 * Then the game is gone for everyone (backend #188).
 */
import { createGame, expectError } from '#src/api/http.ts';
import { currentGameOf } from '#src/api/pool.ts';
import { expect, reusePlayers, test } from '#src/fixtures/api.ts';

const players = reusePlayers();

test('the creator cancels a waiting game: 204, and it is no longer their current game', async () => {
  const [creator] = await players.take(1);
  const gameId = await createGame(creator);

  expect((await creator.http.delete(`/games/${gameId}`)).status()).toBe(204);

  expect(await currentGameOf(creator)).toBeNull();
});

test('a cancelled game is gone: 404 GAME_NOT_FOUND, even for its creator', async () => {
  const [creator] = await players.take(1);
  const gameId = await createGame(creator);
  await creator.http.delete(`/games/${gameId}`);

  await expectError(await creator.http.get(`/games/${gameId}`), 404, 'GAME_NOT_FOUND');
});

test('someone else cancelling → 404 GAME_NOT_FOUND, as for no such game; the game stays', async () => {
  const [creator, other] = await players.take(2);
  const gameId = await createGame(creator);

  await expectError(await other.http.delete(`/games/${gameId}`), 404, 'GAME_NOT_FOUND');

  expect(await currentGameOf(creator)).toMatchObject({ gameId, status: 'waiting' });
});

test('once someone joined → 409 GAME_NOT_WAITING; the game goes on', async ({ liveGame }) => {
  const [creator, other] = await players.take(2);
  const { gameId } = await liveGame(creator, other);

  await expectError(await creator.http.delete(`/games/${gameId}`), 409, 'GAME_NOT_WAITING');

  expect(await currentGameOf(creator)).toMatchObject({ gameId, status: 'active' });
});
