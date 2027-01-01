/**
 * Past games (GET /me/past-games, /me/past-games/:id): finished games saved for both players,
 * newest first, 20 to a page, with the replay. The file's accounts keep their earlier games, so
 * each test looks for its own game by id and never at the totals.
 */
import { expectError, expectJson, finishGame } from '#src/api/http.ts';
import { pastGameDetailSchema, pastGamesPageSchema } from '#src/api/schemas.ts';
import { expect, reusePlayers, test } from '#src/fixtures/api.ts';

const players = reusePlayers();

const pastGames = async (player: Parameters<typeof finishGame>[0], query = '') =>
  expectJson(await player.http.get(`/me/past-games${query}`), 200, pastGamesPageSchema);

test('a finished game is first in its winner’s list: colour, win, opponent, reason, moves', async () => {
  const [white, black] = await players.take(2);

  const gameId = await finishGame(white, black, 'private');

  expect((await pastGames(white)).games[0]).toMatchObject({
    gameId,
    yourColor: 'white',
    outcome: 'win',
    opponent: { name: black.account.username },
    result: { winner: 'white', reason: 'resignation' },
    movesPlayed: 1,
    bot: null,
    visibility: 'private',
  });
});

test('the same game is in the loser’s list as a loss', async () => {
  const [white, black] = await players.take(2);

  const gameId = await finishGame(white, black, 'private');

  await expect
    .poll(async () => (await pastGames(black)).games.find((g) => g.gameId === gameId)?.outcome)
    .toBe('loss');
});

test('the page: 20 at most, and the page count matches the total', async () => {
  const [white, black] = await players.take(2);
  await finishGame(white, black, 'private');

  const page = await pastGames(white);

  expect(page).toMatchObject({ page: 1, pageSize: 20 });
  expect(page.games.length).toBeLessThanOrEqual(20);
  expect(page.totalPages).toBe(Math.ceil(page.total / page.pageSize));
});

test('a page past the end is empty, not an error', async () => {
  const [white] = await players.take(1);

  expect((await pastGames(white, '?page=1000')).games).toEqual([]);
});

test('the replay: every move, for one of its players', async () => {
  const [white, black] = await players.take(2);
  const gameId = await finishGame(white, black, 'private');

  const replay = await expectJson(
    await white.http.get(`/me/past-games/${gameId}`),
    200,
    pastGameDetailSchema,
  );

  expect(replay).toMatchObject({ gameId, moves: [{ san: 'e4' }], hintPlies: [] });
});

test('someone else’s past game → 404 GAME_NOT_FOUND', async () => {
  const [white, black, stranger] = await players.take(3);
  const gameId = await finishGame(white, black, 'public');

  await expectError(await stranger.http.get(`/me/past-games/${gameId}`), 404, 'GAME_NOT_FOUND');
});

test('a malformed id → 400 VALIDATION_ERROR', async () => {
  const [white] = await players.take(1);

  await expectError(await white.http.get('/me/past-games/abc'), 400, 'VALIDATION_ERROR');
});

for (const query of ['?result=lost', '?page=0', '?page=abc', '?page=1.5']) {
  test(`${query} → 400 VALIDATION_ERROR`, async () => {
    const [white] = await players.take(1);

    await expectError(await white.http.get(`/me/past-games${query}`), 400, 'VALIDATION_ERROR');
  });
}
