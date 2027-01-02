/** A declined draw lets the game go on. */
import { OPENING } from '#src/data/chess.ts';
import { expect, startGame, reuseAccounts, test } from '#src/fixtures/ui.ts';

reuseAccounts();

test('a declined draw: the game goes on and a draw can be offered again', async ({
  white,
  black,
}) => {
  await startGame(white, black);
  await white.game.play(OPENING[0]);
  await black.game.play(OPENING[1]);

  await white.game.offerDraw();
  await black.game.declineDraw();

  await white.game.expectCanOfferDraw();
  await white.game.play(['g1', 'f3']);
  await black.game.expectYourMove();
  await expect(black.game.gameOver).toBeHidden();
});
