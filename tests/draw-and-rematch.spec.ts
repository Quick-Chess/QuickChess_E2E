/** A declined draw goes on; a rematch is a new game with the colours swapped. */
import { OPENING } from '../src/chess.ts';
import { expect, startGame, test } from '../src/fixtures.ts';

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

test('a rematch: both players move to a new game with the colours swapped', async ({
  white,
  black,
}) => {
  const first = await startGame(white, black);
  await white.game.play(OPENING[0]);
  await black.game.resign();
  await white.game.expectResult('You won', 'Black resigned.');

  await white.game.offerRematch();
  await black.game.acceptRematch();

  const second = await white.game.expectMovedToNewGame(first);
  expect(await black.game.expectMovedToNewGame(first)).toBe(second);
  // Colours swapped: the old Black now plays White and moves first.
  await black.game.expectYourMove();
  await white.game.expectOpponentToMove('White');
  await black.game.play(OPENING[0]);
  await white.game.expectYourMove();
});

test('a declined rematch: the offerer is told, and can offer again', async ({ white, black }) => {
  await startGame(white, black);
  await white.game.play(OPENING[0]);
  await black.game.resign();
  await white.game.expectResult('You won', 'Black resigned.');
  await white.game.offerRematch();
  await black.game.declineRematch();
  await expect(white.page.getByText('Your opponent declined the rematch.')).toBeVisible();
  await expect(white.game.gameOver.getByRole('button', { name: /Rematch/ })).toBeEnabled();
  await expect(black.page.getByText('Your opponent wants a rematch.')).toBeHidden();
});
