/** Pages load: public ones for anyone, with no account; Insights for a logged-in player. */
import { expect, test } from '#src/fixtures/ui.ts';

test('the docs open, with their navigation', async ({ guest }) => {
  await guest.goto('/docs');

  await expect(guest.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(guest.getByRole('link', { name: /user guide/i }).first()).toBeVisible();
});

test('the download page offers the Android app', async ({ guest }) => {
  await guest.goto('/download');

  await expect(guest.getByRole('heading', { level: 1 })).toContainText('QuickChess');
  await expect(guest.getByRole('link', { name: /download/i }).first()).toBeVisible();
});

test('an unknown page shows "not found"', async ({ guest }) => {
  await guest.goto('/no-such-page');

  await expect(guest.getByText(/not found/i).first()).toBeVisible();
});

test('a page that needs a login sends a visitor to the login form', async ({ guest }) => {
  await guest.goto('/past-games');

  await expect(guest.getByRole('heading', { name: 'Log in' })).toBeVisible();
});

test('Insights opens from the header and shows every section', async ({ white }) => {
  await white.lobby.goto();

  await white.header.open('Insights');

  await expect(white.page.getByRole('heading', { name: 'Insights', level: 1 })).toBeVisible();
  for (const section of ['Players', 'Games', 'Server health', 'Apps & devices']) {
    await expect(white.page.getByRole('region', { name: section, exact: true })).toBeVisible({
      timeout: 20_000,
    });
  }
});
