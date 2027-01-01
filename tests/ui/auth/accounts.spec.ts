/** Sign-up, logging in with the email, and staying logged in. */
import { expect, test, throwawayAccount } from '#src/fixtures/ui.ts';

test.describe('Without a session', () => {
  test.use({ signedIn: false });

  test('signing up and verifying the email creates the account and opens the lobby', async ({
    white,
  }) => {
    const account = throwawayAccount();
    await white.signup.goto();
    await white.signup.submit(account);
    await white.signup.verifyEmail();

    await expect(white.page).toHaveURL(/\/lobby$/);
    await white.header.expectLoggedInAs(account.username);
  });

  test('sign-up refuses passwords that do not match', async ({ white }) => {
    const account = throwawayAccount();
    await white.signup.goto();

    await white.signup.submit(account, `${account.password}-other`);

    await white.signup.expectError('The passwords do not match');
    await expect(white.page).toHaveURL(/\/signup$/);
  });

  test('sign-up refuses a username that is taken', async ({ white }) => {
    const account = throwawayAccount();
    await white.signup.goto();

    await white.signup.submit({ ...account, username: white.account.username });

    await white.signup.expectError(/already taken/i);
    await expect(white.page).toHaveURL(/\/signup$/);
  });

  test('logging in with the email works too', async ({ white }) => {
    await white.login.goto();
    await white.login.submit(white.account.email, white.account.password);
    await expect(white.page).toHaveURL(/\/lobby$/);
    await white.header.expectLoggedInAs(white.name);
  });
});

test('the session survives a reload and a new visit', async ({ white }) => {
  await white.lobby.goto();
  await white.page.reload();
  await white.header.expectLoggedInAs(white.name);

  await white.page.goto('/past-games');
  await expect(white.page.getByRole('heading', { name: 'Past games' })).toBeVisible();
});
