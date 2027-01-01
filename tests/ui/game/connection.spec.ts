/** Leaving and coming back: a reload restores the game; the opponent sees you away and back. */
import { OPENING } from '#src/data/chess.ts';
import { startGame, reuseAccounts, test } from '#src/fixtures/ui.ts';

reuseAccounts();

test('reloading in the middle of a game restores the board and the turn', async ({
  white,
  black,
}) => {
  await startGame(white, black);
  await white.game.play(OPENING[0]);
  await black.game.play(OPENING[1]);

  await white.page.reload();

  await white.game.expectPieceOn('e4', 'wP');
  await white.game.expectPieceOn('e5', 'bP');
  await white.game.expectYourMove();
  await white.game.play(['g1', 'f3']);
  await black.game.expectYourMove();
});

test('the opponent sees you disconnected, then back, and the game goes on', async ({
  white,
  black,
}) => {
  const gameId = await startGame(white, black);
  await white.game.play(OPENING[0]);

  await black.page.goto('about:blank'); // Black leaves the game page (closes the connection)
  await white.game.expectOpponentAway('Black');

  await black.game.goto(gameId); // and comes back within the minute
  await white.game.expectOpponentBack('Black');
  await black.game.play(OPENING[1]);
  await white.game.expectYourMove();
});
