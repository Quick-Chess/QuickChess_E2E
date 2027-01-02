/** Past games: the result filters show the right games. The game is found by its id. */
import { OPENING } from '#src/data/chess.ts';
import { expect, reuseAccounts, startGame, test, type Player } from '#src/fixtures/ui.ts';

reuseAccounts();

/** A game White wins by resignation. Returns its id. */
async function whiteWins(white: Player, black: Player): Promise<string> {
  const gameId = await startGame(white, black);
  await white.game.play(OPENING[0]);
  await black.game.resign();
  await white.game.expectResult('You won', 'Black resigned.');
  return gameId;
}

test('Won shows the game you won, and says so in the address', async ({ white, black }) => {
  const gameId = await whiteWins(white, black);
  const row = await white.pastGames.openWith(gameId);

  await white.pastGames.filter('Won');

  await expect(row).toBeVisible();
  await expect(white.page).toHaveURL(/result=win/);
});

test('Lost and Drawn hide the game you won', async ({ white, black }) => {
  const gameId = await whiteWins(white, black);
  const row = await white.pastGames.openWith(gameId);

  await white.pastGames.filter('Lost');
  await expect(row).toBeHidden();
  await white.pastGames.filter('Drawn');

  await expect(row).toBeHidden();
});

test('Lost shows the game for the player who lost it', async ({ white, black }) => {
  const gameId = await whiteWins(white, black);
  await black.pastGames.openWith(gameId);

  await black.pastGames.filter('Lost');

  await expect(black.pastGames.row(gameId)).toBeVisible();
});
