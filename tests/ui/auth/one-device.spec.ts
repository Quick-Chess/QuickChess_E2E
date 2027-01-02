/**
 * One device per account (backend #163, frontend #143): logging in on another device signs the
 * first one out. An open game connection is never closed for its session (backend #220): the
 * first device plays on until the new device opens the game, which takes it over (4410, frontend
 * #193). Taking it back there ("Play here") reconnects with the ended session, so that device is
 * told it signed in elsewhere.
 */
import { OPENING } from '#src/data/chess.ts';
import { expect, startGame, test, type Player } from '#src/fixtures/ui.ts';

// Each player logs in itself (throwaway accounts): logging in on a second device would sign out
// the run's saved sessions, which the other tests use.
test.use({ signedIn: false });

/** Both log in and start a game; White plays e4. Then White logs in on a phone. */
async function gameThenPhoneLogin(
  white: Player,
  black: Player,
  secondDevice: (p: Player) => Promise<Player>,
) {
  await white.login.logIn(white.account);
  await black.login.logIn(black.account);
  const gameId = await startGame(white, black);
  await white.game.play(OPENING[0]);
  await black.game.expectYourMove();
  const phone = await secondDevice(white);
  await phone.login.logIn(phone.account);
  return { gameId, phone };
}

test('after logging in on a phone mid-game, the first device plays on', async ({
  white,
  black,
  secondDevice,
}) => {
  await gameThenPhoneLogin(white, black, secondDevice);

  await black.game.play(OPENING[1]);

  await white.game.expectYourMove();
  await white.game.play(['b1', 'c3']);
  await black.game.expectYourMove();
});

test('the phone opening the game takes it over; the first device says so', async ({
  white,
  black,
  secondDevice,
}) => {
  const { gameId, phone } = await gameThenPhoneLogin(white, black, secondDevice);
  await black.game.play(OPENING[1]);

  await phone.game.goto(gameId);

  await phone.game.expectPieceOn('e5', 'bP');
  await phone.game.expectYourMove();
  await expect(white.page.getByText(/This game is open on another device or tab/)).toBeVisible();
  await phone.game.play(['g1', 'f3']);
  await black.game.expectYourMove();
});

test('"Play here" on the first device: told it signed in elsewhere, and it stays signed out', async ({
  white,
  black,
  secondDevice,
}) => {
  const { gameId, phone } = await gameThenPhoneLogin(white, black, secondDevice);
  await phone.game.goto(gameId);
  await expect(white.page.getByText(/This game is open on another device or tab/)).toBeVisible();

  await white.page.getByRole('button', { name: 'Play here' }).click();

  await white.login.expectSignedInElsewhere();
  // Until the app removes the cookie, the 5-minute session cache (qc.session_data) still opens
  // the lobby (backend auth.ts cookieCache).
  await white.header.expectSessionCookieGone();
  await white.page.goto('/lobby');
  await expect(white.page.getByRole('heading', { name: 'Log in' })).toBeVisible();
});
