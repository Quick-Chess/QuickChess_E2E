/** The board follows the rules: illegal moves and the wrong turn do nothing; check is announced. */
import { CHECK, OPENING } from '#src/data/chess.ts';
import { startGame, reuseAccounts, test } from '#src/fixtures/ui.ts';

reuseAccounts();

test('an illegal move does nothing: the piece stays and it is still your move', async ({
  white,
  black,
}) => {
  await startGame(white, black);

  await white.game.attempt(['e2', 'e5']); // a pawn can't jump three squares
  await white.game.attempt(['g1', 'g3']); // nor can a knight move like that

  await white.game.expectPieceOn('e2', 'wP');
  await white.game.expectEmpty('e5');
  await white.game.expectPieceOn('g1', 'wN');
  await white.game.expectYourMove();
  await black.game.expectOpponentToMove('White');
  await black.game.expectPieceOn('e2', 'wP');
});

test('on the opponent’s turn you can’t move, not even your own pieces', async ({
  white,
  black,
}) => {
  await startGame(white, black);
  await black.game.expectOpponentToMove('White');

  await black.game.attempt(['e7', 'e5']); // Black's own pawn, but it's White's turn
  await black.game.attempt(['e2', 'e4']); // White's pawn

  await black.game.expectPieceOn('e7', 'bP');
  await black.game.expectPieceOn('e2', 'wP');
  await white.game.expectYourMove();
  await white.game.play(OPENING[0]); // the game goes on normally
  await black.game.expectYourMove();
});

test('a check is announced to the player in check', async ({ white, black }) => {
  await startGame(white, black);
  const [w1, b1, w2] = CHECK;
  await white.game.play(w1);
  await black.game.play(b1);
  await white.game.play(w2);

  await black.game.expectInCheck();
  await white.game.expectOpponentToMove('Black');
});
