/**
 * Public games, part 1 (backend #201, frontend #181, E2E #57): a third person watches a public
 * game live, and a waiting public game is watched from Spectate (its spectator can't take the seat,
 * #243). A private game: tests/ui/lobby/lobby-and-links.spec.ts. White and Black are shared by the
 * file's tests (reuseAccounts()).
 */
import { FOOLS_MATE } from '#src/data/chess.ts';
import { expect, playMoves, reuseAccounts, test, type Player } from '#src/fixtures/ui.ts';

reuseAccounts();

const WATCHING = 'You’re watching this game.';

/**
 * White creates a public game from the lobby; Black opens the link, which offers Join as player
 * or Watch for a waiting public game, and joins.
 */
async function startPublicGame(white: Player, black: Player): Promise<string> {
  await white.lobby.goto();
  const gameId = await white.lobby.createGame('white', { spectators: true });
  await white.game.expectWaitingForOpponent();
  await black.page.goto(`/game/${gameId}`);
  await black.page.getByRole('button', { name: 'Join as player' }).click();
  await expect(black.game.board).toBeVisible();
  await white.game.expectYourMove();
  return gameId;
}

/** White's public game waiting for an opponent. */
async function waitingPublicGame(white: Player): Promise<string> {
  await white.lobby.goto();
  const gameId = await white.lobby.createGame('white', { spectators: true });
  await white.game.expectWaitingForOpponent();
  return gameId;
}

/** Watches a waiting game from the Spectate list (waiting games shown). */
async function watchFromSpectate(viewer: Player, gameId: string): Promise<void> {
  await viewer.page.goto('/spectate');
  await viewer.page.getByRole('switch', { name: 'Hide waiting games' }).click();
  await viewer.page.getByRole('link', { name: `Spectate game ${gameId}` }).click();
  await expect(viewer.page.getByText(WATCHING)).toBeVisible();
}

test('a public game’s link watches at once (#208): the players’ names and whose turn', async ({
  white,
  black,
  extraPlayer,
}) => {
  const gameId = await startPublicGame(white, black);
  const viewer = await extraPlayer();

  await viewer.page.goto(`/game/${gameId}`);

  await expect(viewer.page.getByText(WATCHING)).toBeVisible();
  await expect(viewer.page.getByText('White to move.')).toBeVisible();
  await expect(viewer.page.getByText(white.name)).toBeVisible();
  await expect(viewer.page.getByText(black.name)).toBeVisible();
});

test('watching is read-only: no game actions, no analysis, no seat to take', async ({
  white,
  black,
  extraPlayer,
}) => {
  const gameId = await startPublicGame(white, black);
  const viewer = await extraPlayer();

  await viewer.game.watch(gameId);

  await expect(viewer.page.getByText(WATCHING)).toBeVisible();
  await expect(viewer.game.actions).toHaveCount(0);
  for (const name of [/Resign/, /Offer draw/, /Join as player/]) {
    await expect(viewer.page.getByRole('button', { name })).toHaveCount(0);
  }
  await expect(viewer.page.getByRole('link', { name: /Analy/ })).toHaveCount(0);
});

test('the players see “1 watching”, never who', async ({ white, black, extraPlayer }) => {
  const gameId = await startPublicGame(white, black);
  await expect(white.page.getByText('1 watching')).toHaveCount(0);
  const viewer = await extraPlayer();

  await viewer.game.watch(gameId);

  await expect(white.page.getByText('1 watching')).toBeVisible();
  await expect(black.page.getByText('1 watching')).toBeVisible();
  await expect(white.page.getByText(viewer.name)).toHaveCount(0);
});

test('the spectator follows the game to the end: the result and Back to lobby', async ({
  white,
  black,
  extraPlayer,
}) => {
  const gameId = await startPublicGame(white, black);
  const viewer = await extraPlayer();
  await viewer.game.watch(gameId);
  await expect(viewer.page.getByText(WATCHING)).toBeVisible();

  await playMoves(white, black, FOOLS_MATE.moves);

  await expect(viewer.page.getByText('Black won. Checkmate.')).toBeVisible();
  await expect(viewer.page.getByRole('link', { name: 'Back to lobby' })).toBeVisible();
  await black.game.expectResult('You won', 'Checkmate');
});

test('Flip board shows the game from Black’s side', async ({ white, black, extraPlayer }) => {
  const gameId = await startPublicGame(white, black);
  const viewer = await extraPlayer();
  await viewer.game.watch(gameId);
  await expect(viewer.page.getByText(WATCHING)).toBeVisible();
  const whiteBox = () => viewer.game.square('e1').boundingBox();
  const blackBox = () => viewer.game.square('e8').boundingBox();
  expect((await whiteBox())!.y).toBeGreaterThan((await blackBox())!.y); // White at the bottom

  await viewer.page.getByRole('button', { name: 'Flip board' }).click();

  await expect.poll(async () => (await whiteBox())!.y < (await blackBox())!.y).toBe(true);
});

// Its link offers only the seat (frontend #204); waiting games are watched from Spectate.
test('a waiting public game’s link offers the seat, not watching', async ({
  white,
  extraPlayer,
}) => {
  const gameId = await waitingPublicGame(white);
  const visitor = await extraPlayer();

  await visitor.page.goto(`/game/${gameId}`);

  await expect(visitor.page.getByRole('heading', { name: 'Join this game?' })).toBeVisible();
  await expect(visitor.page.getByRole('button', { name: 'Watch' })).toHaveCount(0);
});

// Watching is its own path (backend #243, frontend #203): a spectator never takes the seat.
test('a waiting game watched from Spectate: waiting for an opponent, no seat to take', async ({
  white,
  extraPlayer,
}) => {
  const gameId = await waitingPublicGame(white);
  const visitor = await extraPlayer();

  await watchFromSpectate(visitor, gameId);

  await expect(
    visitor.page.getByText('Waiting for an opponent. You’ll see the game as soon as it starts.'),
  ).toBeVisible();
  await expect(visitor.page.getByRole('button', { name: 'Join as player' })).toHaveCount(0);
  await expect(white.page.getByText('1 watching')).toBeVisible();
});

test('a watched waiting game starts when someone joins by link; the spectator sees the moves', async ({
  white,
  black,
  extraPlayer,
}) => {
  const gameId = await waitingPublicGame(white);
  const visitor = await extraPlayer();
  await watchFromSpectate(visitor, gameId);

  await black.game.goto(gameId);
  await white.game.play(['e2', 'e4']);

  await expect(visitor.page.getByText(WATCHING)).toBeVisible();
  await visitor.game.expectPieceOn('e4', 'wP');
});

// Bug Quick-Chess/QuickChess_Frontend#210: the spectator kept the board until a reload.
test('a watched waiting game is cancelled: the spectator sees “This game was closed” at once', async ({
  white,
  extraPlayer,
}) => {
  await white.lobby.goto();
  const gameId = await white.lobby.createGame('white');
  await white.game.expectWaitingForOpponent();
  const friend = await extraPlayer();
  await watchFromSpectate(friend, gameId);
  await expect(white.page.getByText('1 watching')).toBeVisible();

  await white.game.cancelButton('game').click();

  await expect(white.lobby.notice('Game cancelled.')).toBeVisible();
  // No reload: the close reaches the spectator's page.
  await expect(friend.page.getByRole('heading', { name: 'This game was closed' })).toBeVisible();
  await expect(friend.game.board).toHaveCount(0);
  await expect(friend.page.getByText(WATCHING)).toHaveCount(0);
  await expect(friend.page.getByRole('link', { name: 'Back to Spectate' })).toBeVisible();
});
