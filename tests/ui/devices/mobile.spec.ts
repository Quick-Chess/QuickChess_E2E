/**
 * Phones: an emulated Android phone (Pixel 7, Chromium) plays an emulated iPhone (iPhone 15,
 * WebKit, Safari's engine). Moves are tapped; the screens fit the phone's width. The phones are
 * White's and Black's accounts, shared by the file's tests (reuseAccounts()).
 */
import { expectNoSidewaysScroll } from '#src/ui/a11y.ts';
import { FOOLS_MATE } from '#src/data/chess.ts';
import { expect, reuseAccounts, test } from '#src/fixtures/ui.ts';

reuseAccounts();

test('the phones are touch screens: Android in Chromium, the iPhone in WebKit', ({
  phones: { android, iphone },
}) => {
  expect(android.touch && iphone.touch).toBe(true);
  expect(android.browserName).toBe('chromium');
  expect(iphone.browserName).toBe(process.env.IPHONE_BROWSER ?? 'webkit');
});

test('on a phone the game fits the screen, with its actions in a bar at the bottom', async ({
  phones: { android, iphone },
}) => {
  await android.lobby.goto();
  const gameId = await android.lobby.createGame('white');

  await iphone.game.goto(gameId);

  await expectNoSidewaysScroll(iphone.page);
  await expectNoSidewaysScroll(android.page);
  await expect(android.game.actions).toBeVisible();
  await expect(android.game.actions).toHaveCSS('position', 'fixed');
});

test("a game between an Android phone and an iPhone, by tapping: Fool's mate", async ({
  phones: { android, iphone },
}) => {
  await android.lobby.goto();
  const gameId = await android.lobby.createGame('white');
  await iphone.game.goto(gameId);

  const [w1, b1, w2, b2] = FOOLS_MATE.moves;
  await android.game.play(w1);
  await iphone.game.play(b1);
  await android.game.play(w2);
  await iphone.game.play(b2);

  await iphone.game.expectResult('You won', 'Checkmate.');
  await android.game.expectResult('You lost', 'Checkmate.');
  await expectNoSidewaysScroll(android.page);
});

for (const [path, heading] of [
  ['/lobby', 'Lobby'],
  ['/past-games', 'Past games'],
  ['/insights', 'Insights'],
  ['/docs', undefined],
  ['/download', undefined],
] as const) {
  test(`${path} fits a phone screen, logged in`, async ({ phones: { iphone } }) => {
    await iphone.page.goto(path);

    await expect(
      heading
        ? iphone.page.getByRole('heading', { name: heading, level: 1 })
        : iphone.page.getByRole('heading', { level: 1 }),
    ).toBeVisible();
    await expectNoSidewaysScroll(iphone.page);
    // Logged in (not the login form, which also has a heading).
    await iphone.header.expectLoggedInAs(iphone.name);
  });
}

test('playing the computer on a phone: the setup, the game and the result fit', async ({
  phones: { android },
}) => {
  await android.botSetup.goto();
  await expectNoSidewaysScroll(android.page);
  await android.botSetup.startGame('Juno', 'White');
  await expectNoSidewaysScroll(android.page);
  await expect(android.game.actions).toHaveCSS('position', 'fixed');

  const [f3, , g4] = FOOLS_MATE.moves;
  await android.game.play(f3);
  await android.game.expectPieceOn('e5', 'bP');
  await android.game.play(g4);

  await android.game.expectResult('Juno wins', 'Checkmate.');
  await expectNoSidewaysScroll(android.page);
});

test('the analysis fits a phone screen', async ({ phones: { android } }) => {
  const gameId = await android.botSetup.startGame('Juno', 'White');
  const [f3, , g4] = FOOLS_MATE.moves;
  await android.game.play(f3);
  await android.game.expectPieceOn('e5', 'bP');
  await android.game.play(g4);
  await android.game.expectResult('Juno wins', 'Checkmate.');
  await android.page.goto(`/past-games/${gameId}`);
  await android.pastGames.expectSavedGameOpen(gameId);

  await android.analysis.openFromReplay(gameId);
  await android.analysis.expectDone();

  await expectNoSidewaysScroll(android.page);
});
