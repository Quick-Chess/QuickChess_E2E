/**
 * The Spectate list in the browser (#84; Quick-Chess/QuickChess_Frontend#203): the lobby's
 * Spectate, the tiles, "Hide waiting games", Spectate → watching. Over the API:
 * tests/api/spectating/spectate-list.spec.ts.
 *
 * The list is the whole server's, and other tests run at the same time: each test looks only for
 * its own games (by id), never at the list's length or its first tile.
 */
import { createGame, GameSocket } from '#src/api/client.ts';
import { apiPlayer, disposeApiPlayers } from '#src/fixtures/api-players.ts';
import { expect, reuseAccounts, test, type Player } from '#src/fixtures/ui.ts';

reuseAccounts();

test.afterEach(disposeApiPlayers);

/** White's public game, with Black seated. */
async function publicGameInPlay(white: Player, black: Player): Promise<string> {
  await white.lobby.goto();
  const gameId = await white.lobby.createGame('white', { spectators: true });
  await black.game.goto(gameId);
  await white.game.expectYourMove();
  return gameId;
}

/** A game between two new API players, being played (public unless asked). */
async function playedGame(visibility: 'public' | 'private' = 'public') {
  const [white, black] = [await apiPlayer(), await apiPlayer()];
  const gameId = await createGame(white, 'white', visibility);
  (await GameSocket.takeSeat(gameId, black)).close();
  return { gameId, white, black };
}

test.describe('Spectate in the browser', () => {
  test('the lobby’s Spectate lists a public game being played, with both names', async ({
    white,
    black,
    extraPlayer,
  }) => {
    const gameId = await publicGameInPlay(white, black);
    const viewer = await extraPlayer();
    await viewer.lobby.goto();

    await viewer.page.getByRole('link', { name: 'Spectate', exact: true }).click();

    const tile = viewer.page.getByRole('article', { name: `Game ${gameId}` });
    await expect(tile).toBeVisible();
    await expect(tile).toContainText(white.name);
    await expect(tile).toContainText(black.name);
  });

  test('a tile’s Spectate watches at once, with no question, and the moves arrive', async ({
    white,
    black,
    extraPlayer,
  }) => {
    const gameId = await publicGameInPlay(white, black);
    const viewer = await extraPlayer();
    await viewer.page.goto('/spectate');

    await viewer.page.getByRole('link', { name: `Spectate game ${gameId}` }).click();

    await expect(viewer.page.getByText('You’re watching this game.')).toBeVisible();
    await expect(white.page.getByText('1 watching')).toBeVisible();
    await white.game.play(['e2', 'e4']);
    await viewer.game.expectPieceOn('e4', 'wP');
  });

  test('a private game is never listed', async ({ white, black, extraPlayer }) => {
    await white.lobby.goto();
    const gameId = await white.lobby.createGame('white', { spectators: false });
    await black.game.goto(gameId);
    const viewer = await extraPlayer();

    await viewer.page.goto('/spectate');

    await expect(viewer.page.getByRole('heading', { name: 'Spectate' })).toBeVisible();
    await expect(viewer.page.getByRole('switch', { name: 'Hide waiting games' })).toBeVisible();
    await expect(viewer.page.getByRole('article', { name: `Game ${gameId}` })).toHaveCount(0);
  });

  test('a waiting public game is hidden by default, and shows with Hide waiting games off', async ({
    white,
    extraPlayer,
  }) => {
    await white.lobby.goto();
    const gameId = await white.lobby.createGame('white', { spectators: true });
    await white.game.expectWaitingForOpponent();
    const viewer = await extraPlayer();
    await viewer.page.goto('/spectate');
    const toggle = viewer.page.getByRole('switch', { name: 'Hide waiting games' });
    await expect(toggle).toHaveAttribute('aria-checked', 'true');
    const tile = viewer.page.getByRole('article', { name: `Game ${gameId}` });
    await expect(tile).toHaveCount(0);

    await toggle.click();

    await expect(tile).toBeVisible();
    await expect(tile).toContainText('Waiting for an opponent');
  });

  test('Hide waiting games off is remembered on this device', async ({ extraPlayer }) => {
    const viewer = await extraPlayer();
    await viewer.page.goto('/spectate');
    const toggle = viewer.page.getByRole('switch', { name: 'Hide waiting games' });
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-checked', 'false');

    await viewer.page.goto('/spectate');

    await expect(toggle).toHaveAttribute('aria-checked', 'false');
  });

  test('a game that ended before the click says "Game not found"', async ({ extraPlayer }) => {
    const { gameId, white } = await playedGame();
    const viewer = await extraPlayer();
    await viewer.page.goto('/spectate');
    const tile = viewer.page.getByRole('article', { name: `Game ${gameId}` });
    await expect(tile).toBeVisible();

    const ws = await GameSocket.join(gameId, white);
    ws.send({ type: 'resign' });
    await ws.closed;
    await tile.getByRole('link', { name: `Spectate game ${gameId}` }).click();

    // A finished game that is not yours: no live game, and Past games has none for you.
    await expect(viewer.page.getByText(/Game not found|This game isn’t available/)).toBeVisible();
  });
});
