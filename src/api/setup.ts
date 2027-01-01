/**
 * The backend's HTTP API, for setup only (accounts, sessions, health). Tests act through the
 * browser; the API is never used to fake what a player does.
 *
 * Every request carries the frontend's Origin: the backend refuses changes from other pages
 * (CSRF check), exactly as a browser would be refused.
 */
import { request, type APIRequestContext, type APIResponse } from '@playwright/test';
import { timed } from './timing.ts';
import { config } from '#src/config/env.ts';
import type { Account } from '#src/data/accounts.ts';

export async function apiContext(): Promise<APIRequestContext> {
  return request
    .newContext({
      baseURL: config.apiUrl,
      extraHTTPHeaders: { Origin: config.frontendUrl },
      // CI: HTTPS with a throwaway self-signed certificate (scripts/tls-proxy.mjs).
      ignoreHTTPSErrors: true,
      // Not actionTimeout's 10 s: a sign-up on the busy shared test database can take longer.
      timeout: 30_000,
    })
    .then(timed);
}

/**
 * The error code of a refused request, from either error body the backend sends: its own routes'
 * `{ error: { code } }`, or better-auth's `{ code }` on /api/auth/* (backend #138).
 */
export async function errorCodeOf(response: APIResponse): Promise<string | undefined> {
  const body = (await response.json().catch(() => ({}))) as {
    code?: string;
    error?: { code?: string };
  };
  return body.error?.code ?? body.code;
}

/**
 * Signs a new account up through better-auth (backend #138) and verifies its email with the test
 * code; the client keeps its session. Every account is new (src/data/accounts.ts), so any refusal is a
 * real error. better-auth requires a `name`: the username, as the website sends it.
 */
export async function signUpAccount(api: APIRequestContext, account: Account): Promise<void> {
  const { username, email, password } = account;
  const response = await api.post('/api/auth/sign-up/email', {
    data: { username, email, password, name: username },
  });
  if (response.status() !== 200) {
    throw new Error(
      `Signing up ${username} failed: ${response.status()} ${await errorCodeOf(response)}`,
    );
  }
  // A backend before #18 signs the account in at once: there is no code to enter.
  const { cookies } = await api.storageState();
  if (cookies.some((cookie) => cookie.name === 'qc.session_token')) return;
  const verified = await api.post('/api/auth/email-otp/verify-email', {
    data: { email, otp: config.verificationCode },
  });
  if (verified.status() !== 200) {
    throw new Error(
      `Verifying ${username}'s email failed: ${verified.status()} ${await errorCodeOf(verified)}. ` +
        "Is the backend's TEST_VERIFICATION_CODE the same as the tests'?",
    );
  }
}

/** GET /health/ready: the backend runs and reaches its database. */
export async function isBackendReady(api: APIRequestContext): Promise<boolean> {
  const response = await api.get('/health/ready').catch(() => undefined);
  return response?.ok() ?? false;
}
