/** The header: navigation links and Log out. */
import { expect, type Page } from '@playwright/test';

export class Header {
  constructor(private readonly page: Page) {}

  async open(link: 'Lobby' | 'Past games' | 'Insights' | 'Docs'): Promise<void> {
    await this.page.getByRole('banner').getByRole('link', { name: link, exact: true }).click();
  }

  /**
   * Logs out and waits until the SERVER confirms it (POST /auth/logout removes the httpOnly
   * session cookies). The app shows the login screen at once, before that answer; a page load
   * fired in the same instant could still carry the old cookies (frontend #112).
   */
  async logOut(): Promise<void> {
    const loggedOut = this.page.waitForResponse(
      (response) =>
        response.url().endsWith('/auth/logout') && response.request().method() === 'POST',
    );
    await this.page.getByRole('button', { name: 'Log out' }).click();
    await expect(this.page.getByRole('heading', { name: 'Log in' })).toBeVisible();
    expect((await loggedOut).ok(), 'the server ended the session').toBe(true);
  }

  async expectLoggedInAs(username: string): Promise<void> {
    await expect(this.page.getByRole('banner')).toContainText(username);
  }
}
