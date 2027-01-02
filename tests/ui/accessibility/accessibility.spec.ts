/**
 * Accessibility (axe-core, WCAG 2.1 A and AA): no serious or critical problems on the main
 * screens, one screen per test. The full results are attached to the report. The logged-in
 * screens share the file's accounts (reuseAccounts()).
 */
import { expectAccessible } from '#src/ui/a11y.ts';
import { OPENING } from '#src/data/chess.ts';
import { expect, reuseAccounts, startGame, test, type Player } from '#src/fixtures/ui.ts';

reuseAccounts();

for (const [name, path, heading] of [
  ['login', '/', 'Log in'],
  ['sign-up', '/signup', /sign up/i],
  ['docs', '/docs', undefined],
  ['download', '/download', undefined],
] as const) {
  test(`logged out: the ${name} page`, async ({ guest }, testInfo) => {
    await guest.goto(path);

    await expect(
      heading
        ? guest.getByRole('heading', { name: heading })
        : guest.getByRole('heading', { level: 1 }),
    ).toBeVisible();
    await expectAccessible(guest, testInfo, name);
  });
}

test('the lobby', async ({ white }, testInfo) => {
  await white.lobby.goto();

  await expectAccessible(white.page, testInfo, 'lobby');
});

test('Past games', async ({ white }, testInfo) => {
  await white.page.goto('/past-games');

  await expect(white.page.getByRole('heading', { name: 'Past games' })).toBeVisible();
  await expectAccessible(white.page, testInfo, 'past games');
});

test('Insights', async ({ white }, testInfo) => {
  await white.page.goto('/insights');

  await expect(white.page.getByRole('region', { name: 'Players', exact: true })).toBeVisible({
    timeout: 20_000,
  });
  await expectAccessible(white.page, testInfo, 'insights');
});

test('a game in progress', async ({ white, black }, testInfo) => {
  await startGame(white, black);

  await white.game.play(OPENING[0]);
  await black.game.play(OPENING[1]);

  await expectAccessible(white.page, testInfo, 'game');
});

/** A game White wins by resignation after 1. e4 e5. Returns its id. */
async function wonGame(white: Player, black: Player): Promise<string> {
  const gameId = await startGame(white, black);
  await white.game.play(OPENING[0]);
  await black.game.play(OPENING[1]);
  await black.game.resign();
  await white.game.expectResult('You won', 'Black resigned.');
  return gameId;
}

test('the game-over panel', async ({ white, black }, testInfo) => {
  await wonGame(white, black);

  await expectAccessible(white.page, testInfo, 'game over');
});

test('the replay', async ({ white, black }, testInfo) => {
  const gameId = await wonGame(white, black);

  await white.pastGames.openWith(gameId);
  await white.pastGames.expectReplay(gameId, ['e4', 'e5']);

  await expectAccessible(white.page, testInfo, 'replay');
});

test('the computer’s setup', async ({ extraPlayer }, testInfo) => {
  const me = await extraPlayer();

  await me.botSetup.goto();

  await expectAccessible(me.page, testInfo, 'bot setup');
});

test('a game against the computer, with a hint', async ({ extraPlayer }, testInfo) => {
  const me = await extraPlayer();
  await me.botSetup.startGame('Juno', 'White');

  await me.game.useHint(3);

  await expectAccessible(me.page, testInfo, 'bot game');
});

/** Fool's mate against Juno: the bot mates (BOT_FAKE_LINE). Returns the game's id. */
async function lostToBot(me: Player): Promise<string> {
  const gameId = await me.botSetup.startGame('Juno', 'White');
  await me.game.play(['f2', 'f3']);
  await me.game.expectPieceOn('e5', 'bP');
  await me.game.play(['g2', 'g4']);
  await me.game.expectResult('Juno wins', 'Checkmate');
  return gameId;
}

test('a game against the computer, over', async ({ extraPlayer }, testInfo) => {
  const me = await extraPlayer();

  await lostToBot(me);

  await expectAccessible(me.page, testInfo, 'bot game over');
});

test('the analysis', async ({ extraPlayer }, testInfo) => {
  const me = await extraPlayer();
  const gameId = await lostToBot(me);
  await me.page.goto(`/past-games/${gameId}`);
  await me.pastGames.expectSavedGameOpen(gameId);

  await me.analysis.openFromReplay(gameId);
  await me.analysis.expectDone();

  await expectAccessible(me.page, testInfo, 'analysis');
});
