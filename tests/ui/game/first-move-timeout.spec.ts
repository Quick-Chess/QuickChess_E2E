import { expect, startGame, reuseAccounts, test } from '#src/fixtures/ui.ts';

reuseAccounts();

/**
 * The 60-second rule: White must make the first move within a minute of the game starting, or
 * loses. Slow by nature (it waits for the real minute), so it has its own time limit.
 */
test('White doesn’t move within 60 s: White loses, both are told why, and it is saved', async ({
  white,
  black,
}) => {
  test.slow(); // 3 × the normal time limit
  const gameId = await startGame(white, black);
  await expect(white.game.firstMoveNotice()).toContainText('or you lose');
  await expect(black.game.firstMoveNotice()).toContainText('or they lose');

  await expect(white.game.gameOver).toBeVisible({ timeout: 90_000 });
  await white.game.expectResult('You lost', "You didn't make a move.");
  await black.game.expectResult('You won', "White didn't make a move.");
  await black.pastGames.expectGame(gameId, {
    outcome: 'Won',
    opponent: white.name,
    reason: "White didn't make a move.",
  });
});
