/**
 * Public games, part 1 (backend #201, frontend #181, E2E #57): a third person watches a public
 * game live, and a visitor to a waiting public game chooses Watch (and can't take the seat, #243). A
 * private game: tests/ui/lobby/lobby-and-links.spec.ts. Each test uses its own accounts (one game per
 * player, backend #175).
 */
import { FOOLS_MATE } from '#src/data/chess.ts';
import { expect, playMoves, test, type Player } from '#src/fixtures/ui.ts';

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

test('a third person watches a public game live to the end; the players see “1 watching”', async ({
  white,
  black,
  extraPlayer,
}) => {
  const gameId = await startPublicGame(white, black);
  const viewer = await extraPlayer();

  await expect(white.page.getByText('1 watching')).toHaveCount(0); // nobody watching yet
  // Its link watches at once (frontend #208): no "Watch this game?" card.
  await viewer.page.goto(`/game/${gameId}`);

  await expect(viewer.page.getByText(WATCHING)).toBeVisible();
  await expect(viewer.page.getByText('White to move.')).toBeVisible();
  await expect(viewer.page.getByText(white.name)).toBeVisible();
  await expect(viewer.page.getByText(black.name)).toBeVisible();
  // Read-only: no game actions, no analysis, no seat to take.
  await expect(viewer.game.actions).toHaveCount(0);
  for (const name of [/Resign/, /Offer draw/, /Join as player/]) {
    await expect(viewer.page.getByRole('button', { name })).toHaveCount(0);
  }
  await expect(viewer.page.getByRole('link', { name: /Analy/ })).toHaveCount(0);
  // The players see how many watch, never who.
  await expect(white.page.getByText('1 watching')).toBeVisible();
  await expect(black.page.getByText('1 watching')).toBeVisible();
  await expect(white.page.getByText(viewer.name)).toHaveCount(0);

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

// Watching is its own path (backend #243, frontend #203): a spectator never takes the seat.
test('a waiting game watched from Spectate: no seat to take; the game starts when someone joins by link', async ({
  white,
  black,
  extraPlayer,
}) => {
  await white.lobby.goto();
  const gameId = await white.lobby.createGame('white', { spectators: true });
  await white.game.expectWaitingForOpponent();
  const visitor = await extraPlayer();

  // Its link offers only the seat (frontend #204); the Spectate list watches it.
  await visitor.page.goto(`/game/${gameId}`);
  await expect(visitor.page.getByRole('heading', { name: 'Join this game?' })).toBeVisible();
  await expect(visitor.page.getByRole('button', { name: 'Watch' })).toHaveCount(0);
  await visitor.page.goto('/spectate');
  await visitor.page.getByRole('switch', { name: 'Hide waiting games' }).click();
  await visitor.page.getByRole('link', { name: `Spectate game ${gameId}` }).click();

  await expect(visitor.page.getByText(WATCHING)).toBeVisible();
  await expect(
    visitor.page.getByText('Waiting for an opponent. You’ll see the game as soon as it starts.'),
  ).toBeVisible();
  await expect(visitor.page.getByRole('button', { name: 'Join as player' })).toHaveCount(0);
  await expect(white.page.getByText('1 watching')).toBeVisible();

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
  await friend.page.goto('/spectate');
  await friend.page.getByRole('switch', { name: 'Hide waiting games' }).click();
  await friend.page.getByRole('link', { name: `Spectate game ${gameId}` }).click();
  await expect(friend.page.getByText(WATCHING)).toBeVisible();
  await expect(white.page.getByText('1 watching')).toBeVisible();

  await white.game.cancelButton('game').click();

  await expect(white.lobby.notice('Game cancelled.')).toBeVisible();
  // No reload: the close reaches the spectator's page.
  await expect(friend.page.getByRole('heading', { name: 'This game was closed' })).toBeVisible();
  await expect(friend.game.board).toHaveCount(0);
  await expect(friend.page.getByText(WATCHING)).toHaveCount(0);
  await expect(friend.page.getByRole('link', { name: 'Back to Spectate' })).toBeVisible();
});
