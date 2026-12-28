/**
 * The Spectate list (#84; Quick-Chess/QuickChess_Backend#243, Quick-Chess/QuickChess_Frontend#203):
 * the lobby's Spectate, the tiles, "Hide waiting games", Spectate → watching, and GET
 * /games/spectate over the API.
 *
 * The list is the whole server's, and other tests run at the same time: each test looks only for
 * its own games (by id), never at the list's length or its first tile.
 */
import { body, createGame, GameSocket, newHttpClient, type ApiPlayer } from '../src/api-client.ts';
import { expect, test } from '../src/fixtures.ts';
import { apiPlayer, disposeApiPlayers } from '../src/api-players.ts';

test.afterEach(disposeApiPlayers);

interface Tile {
  gameId: string;
  status: 'waiting' | 'active';
  white: { name: string } | null;
  black: { name: string } | null;
  bot: { color: string; name: string } | null;
  moves: number;
  spectators: number;
}

const spectateList = async (player: ApiPlayer, waiting?: boolean) => {
  const query = waiting === undefined ? '' : `?waiting=${waiting}`;
  const response = await player.http.get(`/games/spectate${query}`);
  expect(response.status(), await response.text()).toBe(200);
  return (await body<{ games: Tile[] }>(response)).games;
};

/** A game between two new API players, being played (public unless asked). */
async function playedGame(visibility: 'public' | 'private' = 'public') {
  const [white, black] = [await apiPlayer(), await apiPlayer()];
  const gameId = await createGame(white, 'white', visibility);
  (await GameSocket.takeSeat(gameId, black)).close();
  return { gameId, white, black };
}

test.describe('Spectate in the browser', () => {
  test('a public game being played is listed; Spectate watches it at once and moves arrive', async ({
    white,
    black,
    extraPlayer,
  }) => {
    await white.lobby.goto();
    const gameId = await white.lobby.createGame('white', { spectators: true });
    await black.game.goto(gameId);
    await white.game.expectYourMove();
    const viewer = await extraPlayer();

    await viewer.lobby.goto();
    await viewer.page.getByRole('link', { name: 'Spectate', exact: true }).click();
    const tile = viewer.page.getByRole('article', { name: `Game ${gameId}` });
    await expect(tile).toBeVisible();
    await expect(tile).toContainText(white.name);
    await expect(tile).toContainText(black.name);
    await tile.getByRole('link', { name: `Spectate game ${gameId}` }).click();

    // No "Watch this game?" question: the list's button was the choice.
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

  test('a waiting public game shows only with Hide waiting games off; its spectator can’t join', async ({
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
    await tile.getByRole('link', { name: `Spectate game ${gameId}` }).click();
    await expect(viewer.page.getByText('You’re watching this game.')).toBeVisible();
    await expect(viewer.page.getByRole('button', { name: 'Join as player' })).toHaveCount(0);
    // Remembered on this device.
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

test.describe('GET /games/spectate', () => {
  test('a public game being played: a tile with names, moves and watchers; no ids', async () => {
    const { gameId, white, black } = await playedGame();
    const viewer = await apiPlayer();

    const tile = (await spectateList(viewer)).find((t) => t.gameId === gameId);

    expect(tile).toMatchObject({
      status: 'active',
      white: { name: white.account.username },
      black: { name: black.account.username },
      bot: null,
      moves: 0,
      spectators: 0,
    });
    expect(JSON.stringify(tile)).not.toMatch(/playerId|userId|email/);
  });

  test('never listed: private games, your own game (Play searches: play.spec.ts)', async () => {
    const privately = await playedGame('private');
    const own = await playedGame();
    const ids = (await spectateList(own.white)).map((t) => t.gameId);

    expect(ids).not.toContain(privately.gameId);
    expect(ids).not.toContain(own.gameId); // you play it
    expect((await spectateList(await apiPlayer())).map((t) => t.gameId)).toContain(own.gameId);
  });

  test('waiting games: listed by default, left out with waiting=false', async () => {
    const creator = await apiPlayer();
    const gameId = await createGame(creator, 'white', 'public');
    const socket = await GameSocket.join(gameId, creator); // the creator stays on the page
    const viewer = await apiPlayer();

    const withWaiting = (await spectateList(viewer)).find((t) => t.gameId === gameId);
    const without = (await spectateList(viewer, false)).map((t) => t.gameId);

    expect(withWaiting).toMatchObject({ status: 'waiting', black: null, moves: 0 });
    expect(without).not.toContain(gameId);
    socket.close();
  });

  test('the more watched game comes first', async () => {
    const quiet = await playedGame();
    const watched = await playedGame();
    const spectator = await GameSocket.watch(watched.gameId, await apiPlayer());

    const ids = (await spectateList(await apiPlayer(), false)).map((t) => t.gameId);

    expect(ids.indexOf(watched.gameId)).toBeGreaterThanOrEqual(0);
    expect(ids.indexOf(watched.gameId)).toBeLessThan(ids.indexOf(quiet.gameId));
    spectator.close();
  });

  test('waiting=maybe → 400; signed out → 401', async () => {
    const viewer = await apiPlayer();
    expect((await viewer.http.get('/games/spectate?waiting=maybe')).status()).toBe(400);
    const anonymous = await newHttpClient();
    expect((await anonymous.get('/games/spectate')).status()).toBe(401);
    await anonymous.dispose();
  });
});
