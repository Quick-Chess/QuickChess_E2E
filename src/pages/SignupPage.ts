/** "/signup": the sign-up form. */
import { expect, type Page } from '@playwright/test';
import type { Account } from '../config.ts';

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

  async expectError(message: string | RegExp): Promise<void> {
    await expect(this.page.getByText(message)).toBeVisible();
  }
}
