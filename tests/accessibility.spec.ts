/**
 * Accessibility (axe-core, WCAG 2.1 A and AA): no serious or critical problems on the main
 * screens. The full results are attached to the report.
 */
import { expectAccessible } from '../src/a11y.ts';
import { OPENING } from '../src/chess.ts';
import { expect, startGame, test } from '../src/fixtures.ts';

test.describe('Logged out', () => {
  test.use({ signedIn: false });

  for (const [name, path, heading] of [
    ['login', '/', 'Log in'],
    ['sign-up', '/signup', /sign up/i],
    ['docs', '/docs', undefined],
    ['download', '/download', undefined],
  ] as const) {
    test(`the ${name} page`, async ({ white }, testInfo) => {
      await white.page.goto(path);
      await expect(
        heading
          ? white.page.getByRole('heading', { name: heading })
          : white.page.getByRole('heading', { level: 1 }),
      ).toBeVisible();
      await expectAccessible(white.page, testInfo, name);
    });
  }
});

test('the lobby, Past games and Insights', async ({ white }, testInfo) => {
  await white.lobby.goto();
  await expectAccessible(white.page, testInfo, 'lobby');

  await white.page.goto('/past-games');
  await expect(white.page.getByRole('heading', { name: 'Past games' })).toBeVisible();
  await expectAccessible(white.page, testInfo, 'past games');

  await white.page.goto('/insights');
  await expect(white.page.getByRole('region', { name: 'Players', exact: true })).toBeVisible({
    timeout: 20_000,
  });
  await expectAccessible(white.page, testInfo, 'insights');
});

test('a game in progress, the game-over panel and the replay', async ({
  white,
  black,
}, testInfo) => {
  const gameId = await startGame(white, black);
  await white.game.play(OPENING[0]);
  await black.game.play(OPENING[1]);
  await expectAccessible(white.page, testInfo, 'game');

  await black.game.resign();
  await white.game.expectResult('You won', 'Black resigned.');
  await expectAccessible(white.page, testInfo, 'game over');

  await white.pastGames.openWith(gameId);
  await white.pastGames.expectReplay(gameId, ['e4', 'e5']);
  await expectAccessible(white.page, testInfo, 'replay');
});
