/**
 * Play over the API and the WebSocket (#83; Quick-Chess/QuickChess_Backend#242): matching, the
 * search's connection, cancelling, and the search's end. In the browser:
 * tests/ui/matchmaking/play.spec.ts.
 *
 * **One test at a time, and only the matchmaking tests press Play.** Play pairs ANY two searchers
 * on the server, so a search from a test running in parallel could be matched with this test's
 * player. The "matchmaking" project (playwright.config.ts) runs tests/ui/matchmaking and
 * tests/api/matchmaking on one worker; every other spec creates games by link (or against the
 * computer), which Play never matches. Each test also ends with no search left behind: it was
 * matched, cancelled, expired, or its page closed (the server ends a search the moment its page
 * goes away).
 *
 * The search's length: the end-to-end backend sets PLAY_SEARCH_TIMEOUT_MS short
 * (.github/workflows/e2e.yml); against a server with the 5-minute default the expiry tests are
 * skipped.
 */
import type { APIRequestContext } from '@playwright/test';
import { body, expectError, GameSocket, newHttpClient } from '#src/api/client.ts';
import { play, search, SHORT_SEARCH_MS } from '#src/api/matchmaking.ts';
import { expect, test } from '#src/fixtures/api.ts';
import { apiPlayer, disposeApiPlayers } from '#src/fixtures/api-players.ts';

test.afterEach(disposeApiPlayers);

test.describe('Play over the API and the WebSocket', () => {
  test('the second Play is matched into the first search: 201 active, the other colour', async () => {
    const [alice, bob] = [await apiPlayer(), await apiPlayer()];
    const { game: searching, socket } = await search(alice);
    expect(searching).toMatchObject({ visibility: 'public', matchmaking: true });
    expect(Number(searching.searchMsLeft)).toBeGreaterThan(0);

    const response = await play(bob);

    expect(response.status()).toBe(201);
    const matched = await body(response);
    expect(matched).toMatchObject({
      gameId: searching.gameId,
      status: 'active',
      searchMsLeft: null,
    });
    expect(matched.yourColor).not.toBe(searching.yourColor);
    const state = await socket.nextState((game) => game.status === 'active');
    expect(state.gameId).toBe(searching.gameId);
    socket.close();
  });

  test('a search is not in the Spectate list (#243); once matched, it is', async () => {
    const [alice, bob, viewer] = [await apiPlayer(), await apiPlayer(), await apiPlayer()];
    const { game, socket } = await search(alice);
    const listed = async () =>
      (
        await body<{ games: { gameId: string }[] }>(await viewer.http.get('/games/spectate'))
      ).games.map((tile) => tile.gameId);
    expect(await listed()).not.toContain(game.gameId);

    await play(bob);

    expect(await listed()).toContain(game.gameId);
    socket.close();
  });

  test('Play again while searching → 409 GAME_IN_PROGRESS', async () => {
    const alice = await apiPlayer();
    const { socket } = await search(alice);

    await expectError(await play(alice), 409, 'GAME_IN_PROGRESS');
    socket.close();
  });

  test('not signed in → 401', async () => {
    const http: APIRequestContext = await newHttpClient();
    expect((await http.post('/games/play')).status()).toBe(401);
    await http.dispose();
  });

  test('anyone else connecting to a search → closed 4404; GET → 404', async () => {
    const [alice, carol] = [await apiPlayer(), await apiPlayer()];
    const { game, socket } = await search(alice);

    await expectError(await carol.http.get(`/games/${game.gameId}`), 404, 'GAME_NOT_FOUND');
    const intruder = await GameSocket.connect(game.gameId, { cookie: await carol.cookie() });
    expect((await intruder.closed).code).toBe(4404);
    socket.close();
  });

  test('the search’s connection closes → the search is gone (DELETE answers 404)', async () => {
    const alice = await apiPlayer();
    const { game, socket } = await search(alice);

    socket.close();
    await socket.closed;

    await expect
      .poll(async () => (await alice.http.delete(`/games/${game.gameId}`)).status())
      .toBe(404);
  });

  test('DELETE cancels a search: its connection closes with 4000', async () => {
    const alice = await apiPlayer();
    const { game, socket } = await search(alice);

    expect((await alice.http.delete(`/games/${game.gameId}`)).status()).toBe(204);

    expect((await socket.closed).code).toBe(4000);
  });

  test('nobody in time → the connection closes with 4001 "No opponent found"', async () => {
    const alice = await apiPlayer();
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
});
