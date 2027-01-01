/**
 * Play in the browser (#83; Quick-Chess/QuickChess_Backend#242, Quick-Chess/QuickChess_Frontend#202):
 * one button, paired with whoever else is looking; the searching screen, Cancel, and the search's
 * end. Over the API: tests/api/matchmaking/play.spec.ts.
 *
 * **One test at a time, and only the matchmaking tests press Play.** Play pairs ANY two searchers
 * on the server, so a search from a test running in parallel could be matched with this test's
 * player. The "matchmaking" project (playwright.config.ts) runs tests/ui/matchmaking and
 * tests/api/matchmaking on one worker; every other spec creates games by link (or against the
 * computer), which Play never matches. Each test ends with no search left behind: its pages
 * close (the server ends a search the moment its page goes away), and the shared accounts'
 * games are ended after each test (reuseAccounts()).
 *
 * The search's length: the end-to-end backend sets PLAY_SEARCH_TIMEOUT_MS short
 * (.github/workflows/e2e.yml); against a server with the 5-minute default the expiry tests are
 * skipped.
 */
import { search, SHORT_SEARCH_MS } from '#src/api/matchmaking.ts';
import { apiPlayer, disposeApiPlayers } from '#src/fixtures/api-players.ts';
import { expect, reuseAccounts, test, type Player } from '#src/fixtures/ui.ts';

reuseAccounts();

test.afterEach(disposeApiPlayers);

/** White presses Play, then Black: one game. Returns it and each player's colour. */
async function matched(white: Player, black: Player) {
  await white.lobby.goto();
  const gameId = await white.lobby.play();
  await white.game.expectSearching();
  await black.lobby.goto();
  expect(await black.lobby.play()).toBe(gameId);
  const blackColour = await black.game.expectMatched();
  const whiteColour = await white.game.expectMatched();
  return { gameId, whiteColour, blackColour };
}

test.describe('Play in the browser', () => {
  test('the lobby says Play games are public; Play shows the search with its countdown', async ({
    white,
  }) => {
    await white.lobby.goto();
    await expect(
      white.page.getByText('Play games can be watched live and replayed by anyone.'),
    ).toBeVisible();

    await white.lobby.play();

    await white.game.expectSearching();
    await expect(white.game.searchCountdown()).toBeVisible();
  });

  test('two players press Play → one game, opposite colours, no Cancel any more', async ({
    white,
    black,
  }) => {
    const { whiteColour, blackColour } = await matched(white, black);

    expect(new Set([whiteColour, blackColour])).toEqual(new Set(['white', 'black']));
    await expect(white.game.cancelButton('search')).toHaveCount(0);
    await expect(black.game.cancelButton('search')).toHaveCount(0);
  });

  test('in a matched game, a move reaches the other player', async ({ white, black }) => {
    const { whiteColour, blackColour } = await matched(white, black);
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
  });

  test('a matched Play game is public: a third player may watch it', async ({
    white,
    black,
    extraPlayer,
  }) => {
    const { gameId } = await matched(white, black);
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
  });
});
