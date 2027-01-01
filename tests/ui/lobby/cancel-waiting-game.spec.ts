/**
 * Cancel on a private game waiting for its friend (Quick-Chess/QuickChess_Frontend#202): the game
 * and its link end; once the friend joins, there is nothing to cancel.
 */
import { expect, reuseAccounts, test } from '#src/fixtures/ui.ts';

reuseAccounts();

test.describe('Cancel on a private game waiting for its friend', () => {
  test('"Cancel game" → the lobby says "Game cancelled."; the link stops working', async ({
    white,
    black,
  }) => {
    await white.lobby.goto();
    const gameId = await white.lobby.createGame('white');
    await white.game.expectWaitingForOpponent();

    await white.game.cancelButton('game').click();

    await white.lobby.expectOpen();
    await expect(white.lobby.notice('Game cancelled.')).toBeVisible();
    await black.page.goto(`/game/${gameId}`);
    await black.game.expectError('Game not found. Try refreshing the page.');
  });

  test('once the friend joins, the Cancel button is gone', async ({ white, black }) => {
    await white.lobby.goto();
    const gameId = await white.lobby.createGame('white');
    await expect(white.game.cancelButton('game')).toBeVisible();

    await black.game.goto(gameId);

    await white.game.expectYourMove();
    await expect(white.game.cancelButton('game')).toHaveCount(0);
  });
});
