/**
 * Play over the API and the WebSocket (#83; Quick-Chess/QuickChess_Backend#242): matching, the
 * search's connection, cancelling, and the search's end. In the browser:
 * tests/ui/matchmaking/play.spec.ts.
 *
 * **One test at a time, and only the matchmaking tests press Play.** Play pairs ANY two searchers
 * on the server, so a search from a test running in parallel could be matched with this test's
 * player. The "matchmaking" project (playwright.config.ts) runs tests/ui/matchmaking and
 * tests/api/matchmaking on one worker; every other spec creates games by link (or against the
 * computer), which Play never matches. Each test ends with no search left behind: the file's
 * cleanup cancels any (reusePlayers).
 *
 * The search's length: the end-to-end backend sets PLAY_SEARCH_TIMEOUT_MS short
 * (.github/workflows/e2e.yml); against a server with the 5-minute default the expiry test is
 * skipped.
 */
import { expectError, expectJson, newHttpClient } from '#src/api/http.ts';
import { play, search, SHORT_SEARCH_MS } from '#src/api/matchmaking.ts';
import { playerGameSchema, spectateListSchema } from '#src/api/schemas.ts';
import { GameSocket } from '#src/api/socket.ts';
import { expect, reusePlayers, test } from '#src/fixtures/api.ts';

const players = reusePlayers();

test('a search: public, a Play game, with the time left to find someone', async () => {
  const [alice] = await players.take(1);

  const { game } = await search(alice);

  expect(game).toMatchObject({ visibility: 'public', matchmaking: true });
  // The colour is random: the other seat is the empty one.
  expect(game[game.yourColor === 'white' ? 'black' : 'white']).toBeNull();
  expect(game.searchMsLeft).toBeGreaterThan(0);
});

test('the second Play is matched into the first search: 201 active, the other colour', async () => {
  const [alice, bob] = await players.take(2);
  const { game: searching } = await search(alice);

  const matched = await expectJson(await play(bob), 201, playerGameSchema);

  expect(matched).toMatchObject({ gameId: searching.gameId, status: 'active', searchMsLeft: null });
  expect(matched.yourColor).not.toBe(searching.yourColor);
});

test('the searcher’s connection hears the game start', async () => {
  const [alice, bob] = await players.take(2);
  const { game, socket } = await search(alice);

  await play(bob);

  expect((await socket.nextState((g) => g.status === 'active')).gameId).toBe(game.gameId);
});

test('a search is not in the Spectate list (#243); once matched, it is', async () => {
  const [alice, bob, viewer] = await players.take(3);
  const { game } = await search(alice);
  const listed = async () =>
    (await expectJson(await viewer.http.get('/games/spectate'), 200, spectateListSchema)).games.map(
      (tile) => tile.gameId,
    );
  expect(await listed()).not.toContain(game.gameId);

  await play(bob);

  expect(await listed()).toContain(game.gameId);
});

test('Play again while searching → 409 GAME_IN_PROGRESS', async () => {
  const [alice] = await players.take(1);
  await search(alice);

  await expectError(await play(alice), 409, 'GAME_IN_PROGRESS');
});

test('not signed in → 401 MISSING_TOKEN', async () => {
  const http = await newHttpClient();

  await expectError(await http.post('/games/play'), 401, 'MISSING_TOKEN');
  await http.dispose();
});

test('anyone else reading a search → 404 GAME_NOT_FOUND', async () => {
  const [alice, carol] = await players.take(2);
  const { game } = await search(alice);

  await expectError(await carol.http.get(`/games/${game.gameId}`), 404, 'GAME_NOT_FOUND');
});

test('anyone else connecting to a search → closed with 4404', async () => {
  const [alice, carol] = await players.take(2);
  const { game } = await search(alice);

  const intruder = await GameSocket.connect(game.gameId, { cookie: await carol.cookie() });

  expect((await intruder.closed).code).toBe(4404);
});

test('the search’s connection closes → the search is gone (DELETE answers 404)', async () => {
  const [alice] = await players.take(1);
  const { game, socket } = await search(alice);

  socket.close();
  await socket.closed;

  await expect
    .poll(async () => (await alice.http.delete(`/games/${game.gameId}`)).status())
    .toBe(404);
});

test('DELETE cancels a search: its connection closes with 4000', async () => {
  const [alice] = await players.take(1);
  const { game, socket } = await search(alice);

  expect((await alice.http.delete(`/games/${game.gameId}`)).status()).toBe(204);

  expect((await socket.closed).code).toBe(4000);
});

test('nobody in time → closed with 4001 "No opponent found"; the search is gone', async () => {
  const [alice] = await players.take(1);
  const { game, socket } = await search(alice);
  // eslint-disable-next-line playwright/no-skipped-test -- locally, only where the server searches for 5 minutes (CI is short)
  test.skip(
    Number(game.searchMsLeft) > SHORT_SEARCH_MS,
    'the server searches for the full 5 minutes',
  );
  test.setTimeout(Number(game.searchMsLeft) + 30_000);

  expect(await socket.closed).toEqual({ code: 4001, reason: 'No opponent found' });
  await expectError(await alice.http.get(`/games/${game.gameId}`), 404, 'GAME_NOT_FOUND');
});
