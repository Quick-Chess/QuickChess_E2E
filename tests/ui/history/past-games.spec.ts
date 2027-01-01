/** Past games: the result filters show the right games. */
import { OPENING } from '#src/data/chess.ts';
import { expect, startGame, test } from '#src/fixtures/ui.ts';

test('the Won / Lost / Drawn filters each show only those games', async ({ white, black }) => {
  const gameId = await startGame(white, black);
  await white.game.play(OPENING[0]);
  await black.game.resign();
  await white.game.expectResult('You won', 'Black resigned.');

  const row = await white.pastGames.openWith(gameId);
  await white.pastGames.filter('Won');
  await expect(row).toBeVisible();
  await expect(white.page).toHaveURL(/result=win/);

  await white.pastGames.filter('Lost');
  await expect(row).toBeHidden();
  await white.pastGames.filter('Drawn');
  await expect(row).toBeHidden();

  await black.pastGames.openWith(gameId);
  await black.pastGames.filter('Lost');
  await expect(black.pastGames.row(gameId)).toBeVisible();
});
