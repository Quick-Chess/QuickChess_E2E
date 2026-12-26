/** "/": the login form. */
import { expect, type Page } from '@playwright/test';
import type { Account } from '../config.ts';

export class LoginPage {
  constructor(private readonly page: Page) {}

  async goto(): Promise<void> {
    await this.page.goto('/');
    await expect(this.page.getByRole('heading', { name: 'Log in' })).toBeVisible();
  }

  async submit(login: string, password: string): Promise<void> {
    await this.page.getByLabel('Username or email').fill(login);
    await this.page.getByLabel('Password').fill(password);
    await this.page.getByRole('button', { name: 'Log in' }).click();
  }

  /** Logs in and waits for the lobby. */
  async logIn(account: Account): Promise<void> {
    await this.goto();
    await this.submit(account.username, account.password);
    await expect(this.page).toHaveURL(/\/lobby$/);
  }

  /**
   * Logs in while the account has a game: lands in the lobby (the website before frontend #163)
   * or in that game (after it: your game opens instead of the lobby). #69; a follow-up keeps only
   * the game once frontend #163 is merged.
   */
  async logInDuringGame(account: Account, gameId: string): Promise<void> {
    await this.goto();
    await this.submit(account.username, account.password);
    await expect(this.page).toHaveURL(new RegExp(`/(lobby|game/${gameId})$`));
  }

  /**
   * Signed out because the account signed in on another device (one device per account,
   * backend #163; frontend #143): the login form, saying so.
   */
  async expectSignedInElsewhere(): Promise<void> {
    await expect(this.page.getByRole('heading', { name: 'Log in' })).toBeVisible();
    await expect(this.page.getByText(/You signed in on another device/)).toBeVisible();
  }

  async expectError(message: string | RegExp): Promise<void> {
    await expect(this.page.getByRole('alert').filter({ hasText: message })).toBeVisible();
  }
}
