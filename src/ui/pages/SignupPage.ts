/** "/signup": the sign-up form, and "/verify-email" after it. */
import { expect, type Page } from '@playwright/test';
import { config } from '#src/config/env.ts';
import type { Account } from '#src/data/accounts.ts';

export class SignupPage {
  constructor(private readonly page: Page) {}

  async goto(): Promise<void> {
    await this.page.goto('/signup');
    await expect(this.page.getByRole('heading', { name: /sign up/i })).toBeVisible();
  }

  async submit(account: Account, repeat = account.password): Promise<void> {
    await this.page.getByLabel('Username').fill(account.username);
    await this.page.getByLabel('Email').fill(account.email);
    await this.page.getByLabel('Password (at least 8 characters)').fill(account.password);
    await this.page.getByLabel('Repeat password').fill(repeat);
    await this.page.getByRole('button', { name: /sign up|create account/i }).click();
  }

  /**
   * Enters the emailed code (backend #18, frontend #215) if the page asks for it: apps from before
   * that open the lobby at once.
   */
  async verifyEmail(): Promise<void> {
    await expect(this.page).toHaveURL(/\/(verify-email|lobby)$/);
    if (this.page.url().endsWith('/lobby')) return;
    await this.page.getByLabel('Verification code').fill(config.verificationCode);
    await this.page.getByRole('button', { name: 'Verify email' }).click();
  }

  async expectError(message: string | RegExp): Promise<void> {
    await expect(this.page.getByText(message)).toBeVisible();
  }
}
