/** Promotion, a draw by repetition, and choosing your colour. */
import { THREEFOLD, TO_PROMOTION } from '#src/data/chess.ts';
import { expect, playMoves, reuseAccounts, startGame, test, whoIsWhite } from '#src/fixtures/ui.ts';

reuseAccounts();

test('a pawn reaching the last rank asks what it becomes; Cancel keeps it where it was', async ({
  white,
  black,
}) => {
  await startGame(white, black);
  await playMoves(white, black, TO_PROMOTION);

  await white.game.attempt(['e7', 'd8']);
  await expect(white.game.promotionChooser).toBeVisible();
  await white.game.promotionChooser.getByRole('button', { name: 'Cancel' }).click();

  await expect(white.game.promotionChooser).toBeHidden();
  await white.game.expectPieceOn('e7', 'wP');
  await white.game.expectPieceOn('d8', 'bQ');
});

test('an under-promotion to a knight: on both boards, and Black to move', async ({
  white,
  black,
}) => {
  await startGame(white, black);
  await playMoves(white, black, TO_PROMOTION);

  await white.game.promote(['e7', 'd8'], 'Knight');

  await white.game.expectPieceOn('d8', 'wN');
  await black.game.expectPieceOn('d8', 'wN');
  await black.game.expectYourMove();
});

test('the promotion is saved in the replay as exd8=N', async ({ white, black }) => {
  const gameId = await startGame(white, black);
  await playMoves(white, black, TO_PROMOTION);
  await white.game.promote(['e7', 'd8'], 'Knight');

  await black.game.resign();
  await white.game.expectResult('You won', 'Black resigned.');

  await white.pastGames.openWith(gameId);
  await white.pastGames.expectReplay(gameId, ['exd8=N']);
});

test('the same position three times is a draw, for both players', async ({ white, black }) => {
  const gameId = await startGame(white, black);

  await playMoves(white, black, THREEFOLD);

  await white.game.expectResult('Draw', 'The same position came up three times.');
  await black.game.expectResult('Draw', 'The same position came up three times.');
  await white.pastGames.expectGame(gameId, {
    outcome: 'Draw',
    opponent: black.name,
    reason: 'The same position came up three times.',
  });
});

test('creating a game as Black: the friend who joins plays White and moves first', async ({
  white,
  black,
}) => {
  await black.lobby.goto();
  const gameId = await black.lobby.createGame('black');
  await black.game.expectWaitingForOpponent();

  await white.game.goto(gameId);

  await white.game.expectYourMove();
  await black.game.expectOpponentToMove('White');
  await white.game.play(['e2', 'e4']);
  await black.game.expectYourMove();
});

test('creating a game as Random: one player is White, the other Black', async ({
  white,
  black,
}) => {
  await white.lobby.goto();
  const gameId = await white.lobby.createGame('random');

  await black.game.goto(gameId);

  // Exactly one of them is White: that one sees "Your move.", the other "White to move.".
  const players = await whoIsWhite(white, black);
  await players.black.game.expectOpponentToMove('White');
  await players.white.game.play(['e2', 'e4']);
  await players.black.game.expectYourMove();
});
