import { FOOLS_MATE } from '../src/chess.ts';
import { expect, playMoves, startGame, test } from '../src/fixtures.ts';

/** The replay's controls, who may see a past game, and "Your record". */

test('the replay steps through the game: first, next, previous, last, and a click on a move', async ({
  white,
  black,
}) => {
  const gameId = await startGame(white, black);
  await playMoves(white, black, FOOLS_MATE.moves);
  await black.game.expectResult('You won', 'Checkmate.');
  await black.pastGames.openWith(gameId);
  await black.pastGames.expectReplay(gameId, FOOLS_MATE.san);
  const { pastGames, game } = black;

  await pastGames.step('First position').click();
  await game.expectPieceOn('f2', 'wP');
  await game.expectPieceOn('d8', 'bQ');
  await expect(pastGames.step('First position')).toBeDisabled();
  await expect(pastGames.step('Previous move')).toBeDisabled();

  await pastGames.step('Next move').click(); // 1. f3
  await game.expectPieceOn('f3', 'wP');
  await game.expectEmpty('f2');
  await expect(pastGames.replayMove(1)).toHaveAttribute('aria-current', 'step');

  await pastGames.step('Last position').click(); // 2... Qh4#
  await game.expectPieceOn('h4', 'bQ');
  await expect(pastGames.step('Next move')).toBeDisabled();
  await expect(pastGames.step('Last position')).toBeDisabled();

  await pastGames.step('Previous move').click(); // back before Qh4#
  await game.expectPieceOn('d8', 'bQ');
  await game.expectEmpty('h4');

  await pastGames.replayMove(2).click(); // 1... e5
  await game.expectPieceOn('e5', 'bP');
  await game.expectPieceOn('g2', 'wP');
  await expect(pastGames.replayMove(2)).toHaveAttribute('aria-current', 'step');
});

test('a past game is only for its players: a stranger is told it is not theirs', async ({
  white,
  black,
  extraPlayer,
}) => {
  const gameId = await startGame(white, black);
  await black.game.resign();
  await white.game.expectResult('You won', 'Black resigned.');
  await white.pastGames.openWith(gameId); // saved

  const stranger = await extraPlayer();
  await stranger.page.goto(`/past-games/${gameId}`);
  // The old text or the new one (backend #177); #35 keeps only the new.
  await expect(
    stranger.page.getByText(
      /(This game is not in your past games\.|Game not found\. Try refreshing the page\.)/,
    ),
  ).toBeVisible();
});

test('"Your record" counts a finished game for both players', async ({ extraPlayer }) => {
  // Two new accounts, so games played by other tests and runs can't change the numbers.
  const [alice, bob] = [await extraPlayer(), await extraPlayer()];
  await alice.page.goto('/past-games');
  await expect(alice.page.getByRole('heading', { name: 'Past games' })).toBeVisible();
  await expect(alice.pastGames.record).toHaveCount(0); // no games yet

  const gameId = await startGame(alice, bob);
  await alice.game.play(['e2', 'e4']);
  await bob.game.resign();
  await alice.game.expectResult('You won', 'Black resigned.');

  await alice.pastGames.expectRecord({ games: 1, won: 1, lost: 0, drawn: 0 });
  await bob.pastGames.expectRecord({ games: 1, won: 0, lost: 1, drawn: 0 });
  await expect(alice.pastGames.row(gameId)).toContainText(`vs ${bob.name}`);
});
