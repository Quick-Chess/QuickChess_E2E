/** The header: navigation links and Log out. */
import { expect, type Page } from '@playwright/test';

export class Header {
  constructor(private readonly page: Page) {}

  async open(link: 'Lobby' | 'Past games' | 'Insights' | 'Docs'): Promise<void> {
    await this.page.getByRole('banner').getByRole('link', { name: link, exact: true }).click();
  }

  async logOut(): Promise<void> {
    await this.page.getByRole('button', { name: 'Log out' }).click();
    await expect(this.page.getByRole('heading', { name: 'Log in' })).toBeVisible();
  }

  async expectLoggedInAs(username: string): Promise<void> {
    await expect(this.page.getByRole('banner')).toContainText(username);
  }
}
