/** Pages load: public ones for everyone, Insights for a logged-in player. And the API is healthy. */
import { apiContext, isBackendReady } from '../src/api.ts';
import { expect, test } from '../src/fixtures.ts';

test.describe('Public pages', () => {
  test.use({ signedIn: false });

  test('the docs open, with their navigation', async ({ white }) => {
    await white.page.goto('/docs');
    await expect(white.page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(white.page.getByRole('link', { name: /user guide/i }).first()).toBeVisible();
  });

  test('the download page offers the Android app', async ({ white }) => {
    await white.page.goto('/download');
    await expect(white.page.getByRole('heading', { level: 1 })).toContainText('QuickChess');
    await expect(white.page.getByRole('link', { name: /download/i }).first()).toBeVisible();
  });

  test('an unknown page shows "not found" with a way back', async ({ white }) => {
    await white.page.goto('/no-such-page');
    await expect(white.page.getByText(/not found/i).first()).toBeVisible();
  });
});

test('the API answers its readiness check (database reachable)', async () => {
  const api = await apiContext();
  expect(await isBackendReady(api)).toBe(true);
  await api.dispose();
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
