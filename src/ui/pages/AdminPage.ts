/** /admin: the admin area (frontend #153, #175): Overview, Logs, Bot games and Users. */
import { expect, type Locator, type Page } from '@playwright/test';

export class AdminPage {
  constructor(private readonly page: Page) {}

  async openOverview(): Promise<void> {
    await this.page.goto('/admin');
    await expect(this.page.getByRole('heading', { name: 'Overview' })).toBeVisible();
    await expect(this.page.getByRole('region', { name: 'Games', exact: true })).toBeVisible();
  }

  /** The Overview's bot numbers (frontend #175): the engine's state is one of its words. */
  async expectBotNumbers(): Promise<void> {
    const bots = this.page.getByRole('region', { name: 'Games against the computer', exact: true });
    await expect(bots).toBeVisible();
    await expect(bots.getByText(/^(Ready|Degraded|Unavailable|Off)$/)).toBeVisible();
    await expect(
      this.page.getByRole('region', { name: 'Games against the computer, last 24 hours' }),
    ).toBeVisible();
  }

  /** The Bot games screen (frontend #175): 7 days by default; the totals, or none in the range. */
  async openBotGames(): Promise<void> {
    await this.tab('Bot games').click();
    await expect(this.page.getByRole('heading', { name: 'Bot games', level: 1 })).toBeVisible();
    await expect(this.page.getByRole('button', { name: '7 days' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await this.expectBotGamesLoaded();
  }

  async chooseBotRange(range: '7 days' | '30 days'): Promise<void> {
    await this.page.getByRole('button', { name: range }).click();
    await expect(this.page.getByRole('button', { name: range })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await this.expectBotGamesLoaded();
  }

  /** The shared test database may or may not have bot games in the range: either answer. */
  private async expectBotGamesLoaded(): Promise<void> {
    await expect(
      this.page
        .getByRole('region', { name: 'Totals', exact: true })
        .or(this.page.getByText('No games against the computer in this range.')),
    ).toBeVisible();
  }

  async openLogs(): Promise<void> {
    await this.tab('Logs').click();
    await expect(this.page.getByRole('heading', { name: 'Logs', level: 1 })).toBeVisible();
    // The test database never saves logs: the list is empty there, but it has loaded.
    await expect(
      this.page
        .getByRole('region', { name: 'Log entries' })
        .getByText(/No entries match these filters\.|Load older|request completed/)
        .first(),
    ).toBeVisible();
  }

  /** The Users screen, searching for `username`. */
  async openUsers(username: string): Promise<void> {
    await this.tab('Users').click();
    await expect(this.page.getByRole('heading', { name: 'Users', level: 1 })).toBeVisible();
    await this.page.getByRole('searchbox', { name: 'Search by username' }).fill(username);
    await this.page.getByRole('button', { name: 'Search', exact: true }).click();
    await expect(this.row(username)).toBeVisible();
  }

  row(username: string): Locator {
    return this.page.getByRole('row').filter({
      has: this.page.getByRole('rowheader', { name: new RegExp(`^${username}`) }),
    });
  }

  async ban(
    username: string,
    reason: string,
    length: '1 day' | '7 days' | '30 days' | 'Until lifted',
  ): Promise<void> {
    await this.row(username)
      .getByRole('button', { name: `Ban ${username}` })
      .click();
    const dialog = this.page.getByRole('dialog', { name: `Ban ${username}?` });
    await dialog.getByRole('textbox', { name: /Reason/ }).fill(reason);
    await dialog.getByRole('radio', { name: length }).check();
    await dialog.getByRole('button', { name: 'Ban', exact: true }).click();
    await expect(this.page.getByText(`${username} is banned until`)).toBeVisible();
    await expect(this.row(username)).toContainText('Banned');
  }

  async unban(username: string): Promise<void> {
    await this.row(username)
      .getByRole('button', { name: `Unban ${username}` })
      .click();
    await expect(this.page.getByText(`${username} is no longer banned.`)).toBeVisible();
    await expect(this.row(username)).toContainText('Active');
  }

  async endSessions(username: string): Promise<void> {
    await this.row(username)
      .getByRole('button', { name: `End sessions for ${username}` })
      .click();
    await this.page
      .getByRole('alertdialog', { name: `Sign ${username} out everywhere?` })
      .getByRole('button', { name: 'Sign out everywhere' })
      .click();
    await expect(this.page.getByText(`${username} is signed out everywhere.`)).toBeVisible();
  }

  /** A player opening /admin: told they aren't an admin. */
  async expectNotAnAdmin(): Promise<void> {
    await expect(this.page.getByText("This account isn't an admin.")).toBeVisible();
  }

  private tab(name: 'Overview' | 'Logs' | 'Bot games' | 'Users'): Locator {
    return this.page.getByRole('navigation', { name: 'Admin' }).getByRole('link', { name });
  }
}
