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

/**
 * Logs in; if the account doesn't exist yet (first run on this database), signs it up. Leaves
 * the session cookies in `api`. Fails clearly when the username is taken with another password.
 */
export async function ensureAccount(
  api: APIRequestContext,
  account: Account,
): Promise<'existing' | 'created'> {
  const login = await api.post('/auth/login', {
    data: { login: account.username, password: account.password },
  });
  if (login.ok()) return 'existing';
  const loginError = await errorCode(login);
  if (login.status() !== 401 || loginError !== 'INVALID_CREDENTIALS') {
    throw new Error(`Logging in as ${account.username} failed: ${login.status()} ${loginError}`);
  }

  const signup = await api.post('/auth/signup', {
    data: { username: account.username, email: account.email, password: account.password },
  });
  if (signup.ok()) return 'created';
  const signupError = await errorCode(signup);
  if (signupError === 'USERNAME_TAKEN' || signupError === 'EMAIL_TAKEN') {
    throw new Error(
      `The test account ${account.username} exists with a different password. Check the ` +
        `${account.side === 'white' ? 'E2E_WHITE_PASSWORD' : 'E2E_BLACK_PASSWORD'} secret (docs/test-accounts.md).`,
    );
  }
  throw new Error(`Signing up ${account.username} failed: ${signup.status()} ${signupError}`);
}

/** GET /health/ready: the backend runs and reaches its database. */
export async function isBackendReady(api: APIRequestContext): Promise<boolean> {
  const response = await api.get('/health/ready').catch(() => undefined);
  return response?.ok() ?? false;
}
