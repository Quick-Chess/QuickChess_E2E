/**
 * The admin area (frontend #153, backend #133): what a player sees at /admin, and the admin's
 * screens (Overview with the bot numbers, Logs, Bot games, Users, each scanned by axe; #175) and actions (ban, lift a ban, sign a player
 * out everywhere), one behaviour per test.
 *
 * The admin account: config.admin (CI makes one per run, e2e.yml); without it the admin's tests
 * are skipped. It can be signed in on one device at a time, so the `admin` fixture signs it in
 * once per worker and this file's tests run one after another (reuseAccounts()). The admin's axe
 * scans are here, not in accessibility.spec.ts, for the same reason.
 *
 * Accounts: the player's test and the Users search use the file's White. A ban or "sign out
 * everywhere" ends the player's session, so those tests each sign up a new player.
 */
import { expectAccessible } from '#src/ui/a11y.ts';
import { config } from '#src/config/env.ts';
import { expect, reuseAccounts, test, type Player } from '#src/fixtures/ui.ts';

reuseAccounts();

/** The admin link in the site's header. */
function adminLink(player: Player) {
  return player.page.getByRole('banner').getByRole('link', { name: 'Admin' });
}

test('a player has no Admin link in the header', async ({ white }) => {
  await white.lobby.goto();
  await expect(adminLink(white)).toHaveCount(0);
});

test("a player opening /admin is told they aren't an admin, and stays signed in", async ({
  white,
}) => {
  await white.page.goto('/admin');
  await white.admin.expectNotAnAdmin();
  await white.header.expectLoggedInAs(white.name);
});

test.describe('as the admin', () => {
  // eslint-disable-next-line playwright/no-skipped-test -- only runs where the admin account is known (CI)
  test.skip(!config.admin, 'needs E2E_ADMIN_USERNAME and E2E_ADMIN_PASSWORD (e2e.yml sets them)');

  /** A ban's reason, unique to the test, so the sign-in's message is surely this ban's. */
  const banReason = () => `E2E ban ${Date.now().toString(36)}`;

  test('the Overview, with the Admin link in the header; accessible', async ({
    admin,
  }, testInfo) => {
    await admin.admin.openOverview();
    await expect(adminLink(admin)).toBeVisible();
    await expectAccessible(admin.page, testInfo, 'admin overview');
  });

  test("the Overview shows the computer's games: the engine's state and the last 24 hours", async ({
    admin,
  }) => {
    await admin.admin.openOverview();
    await admin.admin.expectBotNumbers();
  });

  // The shared test database may or may not hold bot games in the range: the screen shows the
  // totals or "No games against the computer in this range", and either passes. The numbers
  // themselves are the frontend's unit tests.
  test('Bot games: 7 days by default, loaded; accessible', async ({ admin }, testInfo) => {
    await admin.admin.openOverview();
    await admin.admin.openBotGames();
    await expectAccessible(admin.page, testInfo, 'admin bot games');
  });

  test('Bot games: 30 days, kept in the link', async ({ admin }) => {
    await admin.admin.openOverview();
    await admin.admin.openBotGames();
    await admin.admin.chooseBotRange('30 days');
    await expect(admin.page).toHaveURL(/\/admin\/bots\?range=30d$/);
  });

  test('the Logs load; accessible', async ({ admin }, testInfo) => {
    await admin.admin.openOverview();
    await admin.admin.openLogs();
    await expectAccessible(admin.page, testInfo, 'admin logs');
  });

  test('the Users search finds a player, Active; accessible', async ({
    admin,
    white,
  }, testInfo) => {
    await admin.admin.openOverview();
    await admin.admin.openUsers(white.name);
    await expect(admin.admin.row(white.name)).toContainText('Active');
    await expectAccessible(admin.page, testInfo, 'admin users');
  });

  test('a banned player is signed out, and the sign-in refuses them with the reason', async ({
    admin,
    extraPlayer,
  }) => {
    const player = await extraPlayer({ fresh: true });
    const reason = banReason();
    await admin.admin.openOverview();
    await admin.admin.openUsers(player.name);

    await admin.admin.ban(player.name, reason, '1 day');

    await player.page.goto('/lobby');
    await expect(player.page.getByRole('heading', { name: 'Log in' })).toBeVisible();
    await player.login.submit(player.name, player.account.password);
    await player.login.expectError(reason);
  });

  test('once the ban is lifted, the player signs in again', async ({ admin, extraPlayer }) => {
    const player = await extraPlayer({ fresh: true });
    await admin.admin.openOverview();
    await admin.admin.openUsers(player.name);
    await admin.admin.ban(player.name, banReason(), 'Until lifted');

    await admin.admin.unban(player.name);

    // The ban ended their session: the login form, and this time it lets them in.
    await player.login.logIn(player.account);
    await player.header.expectLoggedInAs(player.name);
  });

  test('signed out everywhere, without a ban: the player is signed out and can sign in at once', async ({
    admin,
    extraPlayer,
  }) => {
    const player = await extraPlayer({ fresh: true });
    await admin.admin.openOverview();
    await admin.admin.openUsers(player.name);

    await admin.admin.endSessions(player.name);

    await player.page.goto('/past-games');
    await expect(player.page.getByRole('heading', { name: 'Log in' })).toBeVisible();
    await player.login.logIn(player.account);
  });
});
