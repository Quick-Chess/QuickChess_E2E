/**
 * Play (#83; Quick-Chess/QuickChess_Backend#242, Quick-Chess/QuickChess_Frontend#202): one button,
 * paired with whoever else is looking; the searching screen, Cancel, the search's end, and Cancel
 * on a private game waiting for its friend.
 *
 * **One test at a time, and only this file presses Play.** Play pairs ANY two searchers on the
 * server, so a search from a test running in parallel could be matched with this test's player.
 * Every other spec creates games by link (or against the computer), which Play never matches.
 * Each test also ends with no search left behind: it was matched, cancelled, expired, or its page
 * closed (the server ends a search the moment its page goes away).
 *
 * The search's length: the end-to-end backend sets PLAY_SEARCH_TIMEOUT_MS short
 * (.github/workflows/e2e.yml); against a server with the 5-minute default the expiry tests are
 * skipped.
 */
import type { APIRequestContext } from '@playwright/test';
import { body, expectError, GameSocket, newHttpClient, type ApiPlayer } from '../src/api-client.ts';
import { apiPlayer, disposeApiPlayers } from '../src/api-players.ts';
import { expect, test } from '../src/fixtures.ts';

test.describe.configure({ mode: 'default' }); // in order, one worker: see above

/** A search shorter than this is "short" (the end-to-end backend's); else the expiry tests skip. */
const SHORT_SEARCH_MS = 60_000;

test.afterEach(disposeApiPlayers);

const play = (player: ApiPlayer) => player.http.post('/games/play');

/** Play over the API, then the search's page connects (as the website does right after). */
async function search(player: ApiPlayer) {
  const response = await play(player);
  expect(response.status(), await response.text()).toBe(201);
  const game = await body(response);
  expect(game.status).toBe('waiting');
  const socket = await GameSocket.join(game.gameId, player);
  return { game, socket };
}

test.describe('Play in the browser', () => {
  test('two players press Play → one game, opposite colours; a move reaches the other', async ({
    white,
    black,
  }) => {
    await white.lobby.goto();
    await expect(
      white.page.getByText('Play games can be watched live and replayed by anyone.'),
    ).toBeVisible();
    const gameId = await white.lobby.play();
    await white.game.expectSearching();
    await expect(white.game.searchCountdown()).toBeVisible();

    await black.lobby.goto();
    expect(await black.lobby.play()).toBe(gameId);

    const blackColour = await black.game.expectMatched();
    const whiteColour = await white.game.expectMatched();
    expect(new Set([whiteColour, blackColour])).toEqual(new Set(['white', 'black']));
    // Matched: no Cancel any more, on either side.
    await expect(white.game.cancelButton('search')).toHaveCount(0);
    await expect(black.game.cancelButton('search')).toHaveCount(0);

    const byColour = { [whiteColour]: white, [blackColour]: black };
    const [mover, other] = [byColour.white!, byColour.black!];
    await mover.game.play(['e2', 'e4']);
    await other.game.expectPieceOn('e4', 'wP');
    await other.game.expectYourMove();
  });

  test('Cancel search → the lobby says "Search cancelled."; the search is gone', async ({
    white,
  }) => {
    await white.lobby.goto();
    const gameId = await white.lobby.play();
    await white.game.expectSearching();

    await white.game.cancelButton('search').click();

    await white.lobby.expectOpen();
    await expect(white.lobby.notice('Search cancelled.')).toBeVisible();
    // The next Play is a new search, not the cancelled one.
    const next = await apiPlayer();
    const { game, socket } = await search(next);
    expect(game.gameId).not.toBe(gameId);
    socket.close();
  });

  test('leaving the searching page asks "Stop searching?"; Keep searching stays', async ({
    white,
  }) => {
    await white.lobby.goto();
    await white.lobby.play();
    await white.game.expectSearching();

    await white.page.goBack();

    const dialog = white.page.getByRole('alertdialog', { name: 'Stop searching?' });
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Keep searching' }).click();
    await white.game.expectSearching();
    await white.game.cancelButton('search').click();
    await white.lobby.expectOpen();
  });

  test('closing the searching tab ends the search at once: the next player starts a new one', async ({
    white,
  }) => {
    await white.lobby.goto();
    const gameId = await white.lobby.play();
    await white.game.expectSearching();

    await white.page.close();

    const next = await apiPlayer();
    await expect
      .poll(async () => {
        const { game, socket } = await search(next);
        socket.close();
        await socket.closed;
        return game.gameId === gameId ? 'matched the closed search' : 'a new search';
      })
      .toBe('a new search');
  });

  test('a search can’t be opened by its link: anyone else gets “Game not found”', async ({
    white,
    black,
  }) => {
    await white.lobby.goto();
    const gameId = await white.lobby.play();
    await white.game.expectSearching();

    await black.page.goto(`/game/${gameId}`);
    await black.game.expectError('Game not found. Try refreshing the page.');
    await white.game.expectSearching(); // still searching, nobody seated

    await white.game.cancelButton('search').click();
    await white.lobby.expectOpen();
  });

  test('a matched Play game is public: a third player may watch it', async ({
    white,
    black,
    extraPlayer,
  }) => {
    await white.lobby.goto();
    const gameId = await white.lobby.play();
    await black.lobby.goto();
    await black.lobby.play();
    await white.game.expectMatched();

    const carol = await extraPlayer();
    await carol.game.watch(gameId);
    await expect(carol.game.board).toBeVisible();
  });

  test('with a game of your own, Play leads to it instead', async ({ white }) => {
    await white.lobby.goto();
    const gameId = await white.lobby.createGame('white');
    await white.lobby.goto();

    await white.page.getByRole('button', { name: 'Play', exact: true }).click();

    const dialog = white.page.getByRole('alertdialog', {
      name: 'You already have a game waiting for an opponent',
    });
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Switch to it' }).click();
    await expect(white.page).toHaveURL(new RegExp(`/game/${gameId}$`));
  });

  test('nobody in time → "No opponent found", Try again starts a new search', async ({ white }) => {
    const probe = await apiPlayer();
    const { game, socket } = await search(probe);
    socket.close();
    // eslint-disable-next-line playwright/no-skipped-test -- locally, only where the server searches for 5 minutes (CI is short)
    test.skip(
      Number(game.searchMsLeft) > SHORT_SEARCH_MS,
      'the server searches for the full 5 minutes',
    );

    await white.lobby.goto();
    const first = await white.lobby.play();
    await white.game.expectSearching();

    await expect(white.page.getByText(/No opponent found/)).toBeVisible({
      timeout: Number(game.searchMsLeft) + 10_000,
    });
    await white.page.getByRole('button', { name: 'Try again' }).click();
    await white.game.expectSearching();
    expect(white.game.gameId()).not.toBe(first);
    await white.game.cancelButton('search').click();
    await white.lobby.expectOpen();
  });
});

test.describe('Cancel on a private game waiting for its friend', () => {
  test('"Cancel game" → the lobby says "Game cancelled."; the link stops working', async ({
    white,
    black,
  }) => {
    await white.lobby.goto();
    const gameId = await white.lobby.createGame('white');
    await white.game.expectWaitingForOpponent();

    await white.game.cancelButton('game').click();

    await white.lobby.expectOpen();
    await expect(white.lobby.notice('Game cancelled.')).toBeVisible();
    await black.page.goto(`/game/${gameId}`);
    await black.game.expectError('Game not found. Try refreshing the page.');
  });

  test('once the friend joins, the Cancel button is gone', async ({ white, black }) => {
    await white.lobby.goto();
    const gameId = await white.lobby.createGame('white');
    await expect(white.game.cancelButton('game')).toBeVisible();

    await black.game.goto(gameId);

    await white.game.expectYourMove();
    await expect(white.game.cancelButton('game')).toHaveCount(0);
  });
});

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
