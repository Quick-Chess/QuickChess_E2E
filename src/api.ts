/**
 * The backend's HTTP API, for setup only (accounts, sessions, health). Tests act through the
 * browser; the API is never used to fake what a player does.
 *
 * Every request carries the frontend's Origin: the backend refuses changes from other pages
 * (CSRF check), exactly as a browser would be refused.
 */
import { request, type APIRequestContext } from '@playwright/test';
import { config, type Account } from './config.ts';

export async function apiContext(): Promise<APIRequestContext> {
  return request.newContext({
    baseURL: config.apiUrl,
    extraHTTPHeaders: { Origin: config.frontendUrl },
    // CI: HTTPS with a throwaway self-signed certificate (scripts/tls-proxy.mjs).
    ignoreHTTPSErrors: true,
  });
}

interface ErrorBody {
  error?: { code?: string; message?: string };
}

async function errorCode(response: { json(): Promise<unknown> }): Promise<string | undefined> {
  const body = (await response.json().catch(() => ({}))) as ErrorBody;
  return body.error?.code;
}

/** The sign-up refused because the account exists (made in the meantime by another run). */
const TAKEN = new Set(['USERNAME_TAKEN', 'EMAIL_TAKEN']);

/** Waits between login retries after a concurrent sign-up (ms). */
const RETRY_DELAYS = [500, 1_000, 2_000, 4_000];

type LoginResult = { ok: true } | { ok: false; status: number; code: string | undefined };

async function logIn(api: APIRequestContext, account: Account): Promise<LoginResult> {
  const response = await api.post('/auth/login', {
    data: { login: account.username, password: account.password },
  });
  if (response.ok()) return { ok: true };
  return { ok: false, status: response.status(), code: await errorCode(response) };
}

const isWrongLogin = (result: LoginResult) =>
  !result.ok && result.status === 401 && result.code === 'INVALID_CREDENTIALS';

/**
 * Logs in; when the account doesn't exist, signs it up. That happens on the first run on a
 * database, and again after the test database's nightly cleanup deletes accounts older than 7
 * days (backend #117). Leaves the session cookies in `api`.
 *
 * Several runs may find the account missing at once (a frontend and a backend pull request); only
 * one sign-up wins and the others get USERNAME_TAKEN. Those retry the login for a few seconds
 * instead of failing. A login that still fails then means the password really differs.
 */
export async function ensureAccount(
  api: APIRequestContext,
  account: Account,
): Promise<'existing' | 'created' | 'created by another run'> {
  const login = await logIn(api, account);
  if (login.ok) return 'existing';
  if (!isWrongLogin(login)) {
    throw new Error(`Logging in as ${account.username} failed: ${login.status} ${login.code}`);
  }

  const signup = await api.post('/auth/signup', {
    data: { username: account.username, email: account.email, password: account.password },
  });
  if (signup.ok()) return 'created';
  const signupError = await errorCode(signup);
  if (!signupError || !TAKEN.has(signupError)) {
    throw new Error(`Signing up ${account.username} failed: ${signup.status()} ${signupError}`);
  }

  for (const delay of RETRY_DELAYS) {
    await new Promise((resolve) => setTimeout(resolve, delay));
    const retry = await logIn(api, account);
    if (retry.ok) return 'created by another run';
    if (!isWrongLogin(retry)) {
      throw new Error(`Logging in as ${account.username} failed: ${retry.status} ${retry.code}`);
    }
  }
  throw new Error(
    `The test account ${account.username} exists with a different password. Check the ` +
      `${account.side === 'white' ? 'E2E_WHITE_PASSWORD' : 'E2E_BLACK_PASSWORD'} secret (docs/test-accounts.md).`,
  );
}

/** GET /health/ready: the backend runs and reaches its database. */
export async function isBackendReady(api: APIRequestContext): Promise<boolean> {
  const response = await api.get('/health/ready').catch(() => undefined);
  return response?.ok() ?? false;
}
