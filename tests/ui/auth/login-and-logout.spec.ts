/** Logging in and out, and pages that need a login. */
import { expect, test } from '#src/fixtures/ui.ts';

test.describe('Login', () => {
  test.use({ signedIn: false });

  test('a player logs in with the username and lands in the lobby', async ({ white }) => {
    await white.login.logIn(white.account);
    await expect(white.page).toHaveURL(/\/lobby$/);
    await white.header.expectLoggedInAs(white.name);
    await white.lobby.expectOpen();
  });

  test('a wrong password is refused with a message, and nobody is logged in', async ({ white }) => {
    await white.login.goto();
    await white.login.submit(white.account.username, `${white.account.password}-wrong`);
    await white.login.expectError(/wrong|incorrect|invalid/i);
    await expect(white.page).toHaveURL(/\/$/);
  });

  test('a page that needs a login sends you to the login form', async ({ white }) => {
    await white.page.goto('/past-games');
    await expect(white.page.getByRole('heading', { name: 'Log in' })).toBeVisible();
  });
});

test.describe('Logout', () => {
  // Its own login (not the saved session): logging out ends the session it is used on.
  test.use({ signedIn: false });

  test('logging out ends the session: the lobby asks for a login again', async ({ white }) => {
    await white.login.logIn(white.account);
    await white.header.logOut();
    await white.page.goto('/lobby');
    await expect(white.page.getByRole('heading', { name: 'Log in' })).toBeVisible();
  });
});
