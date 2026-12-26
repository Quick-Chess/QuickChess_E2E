/**
 * One device per account (backend #163, frontend #143): logging in on another device signs the
 * first one out, says so there, and the game in progress goes on on the new device.
 *
 * Only the game connection hears it at once (the socket reads the database). Plain pages may
 * still load for up to 5 minutes on the old device: the backend's session cache cookie
 * (auth.ts cookieCache) answers them until it runs out.
 */
import { OPENING } from '../src/chess.ts';
import { expect, startGame, test } from '../src/fixtures.ts';

// Each player logs in itself (throwaway accounts): logging in on a second device would sign out
// the run's saved sessions, which the other tests use.
test.use({ signedIn: false });

test('logging in on a second device mid-game: the first is told, the game goes on there', async ({
  white,
  black,
  secondDevice,
}) => {
  await white.login.logIn(white.account);
  await black.login.logIn(black.account);
  const gameId = await startGame(white, black);
  await white.game.play(OPENING[0]);
  await black.game.expectYourMove();

  const phone = await secondDevice(white);
  await phone.login.logInDuringGame(phone.account, gameId);

  // The first device: back to the login form, told why.
  await white.login.expectSignedInElsewhere();

  // The game goes on: the phone opens it (frontend #163 opens it at login already), Black moves,
  // the phone answers.
  await phone.game.goto(gameId);
  await phone.game.expectPieceOn('e4', 'wP');
  await black.game.play(OPENING[1]);
  await phone.game.expectYourMove();
  await phone.game.play(['g1', 'f3']);
  await black.game.expectYourMove();

  // The first device stays signed out: its lobby asks for a login.
  await white.page.goto('/lobby');
  await expect(white.page.getByRole('heading', { name: 'Log in' })).toBeVisible();
});
