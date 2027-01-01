/** The header: navigation links and Log out. */
import { expect, type Page } from '@playwright/test';

export class Header {
  constructor(private readonly page: Page) {}

  async open(link: 'Lobby' | 'Past games' | 'Insights' | 'Docs'): Promise<void> {
    await this.page.getByRole('banner').getByRole('link', { name: link, exact: true }).click();
  }

  /**
   * Logs out and waits until the SERVER has ended the session: its answer removes the httpOnly
   * session cookie. The app shows the login screen at once, before that answer; a page load
   * fired in the same instant could still carry the old cookie (frontend #112).
   *
   * Waits for the result, not for a route (issue #32): the cookie gone from the browser holds
   * whichever sign-out route the frontend calls.
   */
  async logOut(): Promise<void> {
    await this.page.getByRole('button', { name: 'Log out' }).click();
    await expect(this.page.getByRole('heading', { name: 'Log in' })).toBeVisible();
    await expect
      .poll(async () => (await this.page.context().cookies()).some(isSessionCookie), {
        message: 'the server ended the session (its cookie is removed)',
      })
      .toBe(false);
  }

  /** This browser's session cookie is gone (the app removes it a moment after a sign-out). */
  async expectSessionCookieGone(): Promise<void> {
    await expect
      .poll(async () => (await this.page.context().cookies()).some(isSessionCookie), {
        message: 'the app removed the ended session’s cookie',
      })
      .toBe(false);
  }

  async expectLoggedInAs(username: string): Promise<void> {
    await expect(this.page.getByRole('banner')).toContainText(username);
  }
}

/** The backend's session cookie (better-auth; Quick-Chess/QuickChess_Backend src/auth/auth.ts). */
function isSessionCookie(cookie: { name: string }): boolean {
  return cookie.name === 'qc.session_token';
}
