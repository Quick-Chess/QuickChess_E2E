/**
 * THE end-to-end test: two players log in, each in their own browser (Chromium and Firefox),
 * play the fastest checkmate, and both see the right result and the game in Past games.
 */
import { FOOLS_MATE } from '#src/data/chess.ts';
import { expect, startGame, test } from '#src/fixtures/ui.ts';

test.describe('A full game between two players', () => {
  test.use({ signedIn: false });

  test("Fool's mate: Black checkmates, both players see the result and the game in Past games", async ({
    white,
    black,
  }) => {
    await test.step('both players log in, each in their own browser', async () => {
      expect(white.browserName).toBe('chromium');
      expect(black.browserName).toBe(process.env.BLACK_BROWSER ?? 'firefox');
      await Promise.all([white.login.logIn(white.account), black.login.logIn(black.account)]);
      await white.header.expectLoggedInAs(white.name);
      await black.header.expectLoggedInAs(black.name);
    });

    const gameId = await test.step('White creates a game and Black joins by its link', () =>
      startGame(white, black));

    await test.step("they play Fool's mate: 1. f3 e5 2. g4 Qh4#", async () => {
      const [w1, b1, w2, b2] = FOOLS_MATE.moves;
      await white.game.play(w1);
      await black.game.play(b1);
      await white.game.play(w2);
      await black.game.play(b2);
      await white.game.expectPieceOn('h4', 'bQ');
    });

    await test.step('both see the game end in checkmate, Black wins', async () => {
      await black.game.expectResult('You won', 'Checkmate.');
      await white.game.expectResult('You lost', 'Checkmate.');
    });

    await test.step('Past games: Black won, White lost, by checkmate, against each other', async () => {
      await Promise.all([
        black.pastGames.expectGame(gameId, {
          outcome: 'Won',
          opponent: white.name,
          reason: 'Checkmate.',
        }),
        white.pastGames.expectGame(gameId, {
          outcome: 'Lost',
          opponent: black.name,
          reason: 'Checkmate.',
        }),
      ]);
    });

    await test.step('the replay shows the four moves', async () => {
      await black.pastGames.expectReplay(gameId, FOOLS_MATE.san);
    });
  });
});
