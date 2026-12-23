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
 * Signs a new account up; the client keeps its session. Every account is new (src/accounts.ts),
 * so any refusal is a real error.
 */
export async function signUpAccount(api: APIRequestContext, account: Account): Promise<void> {
  const response = await api.post('/auth/signup', {
    data: { username: account.username, email: account.email, password: account.password },
  });
  if (response.status() !== 201) {
    throw new Error(
      `Signing up ${account.username} failed: ${response.status()} ${await errorCode(response)}`,
    );
  }
}

/** GET /health/ready: the backend runs and reaches its database. */
export async function isBackendReady(api: APIRequestContext): Promise<boolean> {
  const response = await api.get('/health/ready').catch(() => undefined);
  return response?.ok() ?? false;
}
