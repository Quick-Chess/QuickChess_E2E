/**
 * The API suite's HTTP side: a player with their own session (ApiPlayer), talking to the HTTP API
 * as the apps do, without a browser. The game WebSocket: ./socket.ts.
 *
 * Every client is timed (./timing.ts): each request's route, status and duration go into the
 * run's response-time report (warnings only, never a failure).
 */
import { expect, request, type APIRequestContext, type APIResponse } from '@playwright/test';
import { GameSocket } from './socket.ts';
import { errorCodeOf, signUpAccount } from './setup.ts';
import { timed } from './timing.ts';
import type { z } from 'zod';
import { config } from '#src/config/env.ts';
import { throwawayAccount, type Account } from '#src/data/accounts.ts';

/** A logged-in player: an HTTP client holding their session cookies. */
export interface ApiPlayer {
  account: Account;
  http: APIRequestContext;
  /** The Cookie header for a WebSocket (Node's WebSocket doesn't share the HTTP client's jar). */
  cookie(): Promise<string>;
}

/** A saved session (cookies), as `storageState()` returns it. */
export type SavedSession = Awaited<ReturnType<APIRequestContext['storageState']>>;

/** A new HTTP client as the website calls the API (its Origin); signed in if given a session. */
export function newHttpClient(session?: SavedSession): Promise<APIRequestContext> {
  return request
    .newContext({
      baseURL: config.apiUrl,
      extraHTTPHeaders: { Origin: config.frontendUrl },
      ignoreHTTPSErrors: true,
      // Not actionTimeout's 10 s: a sign-up on the busy shared test database can take longer.
      timeout: 30_000,
      storageState: session,
    })
    .then(timed);
}

/**
 * Signs up a new throwaway account and verifies its email (signUpAccount); the client keeps its
 * session.
 */
export async function signUpPlayer(account: Account = throwawayAccount()): Promise<ApiPlayer> {
  const http = await newHttpClient();
  await signUpAccount(http, account);
  return { account, http, cookie: () => cookieHeader(http) };
}

/** Signs in to an existing account by username on a new client: a new device. */
export async function signInPlayer(account: Account): Promise<ApiPlayer> {
  const http = await newHttpClient();
  const response = await http.post('/api/auth/sign-in/username', {
    data: { username: account.username, password: account.password },
  });
  expect(response.status(), await response.text()).toBe(200);
  return { account, http, cookie: () => cookieHeader(http) };
}

/**
 * Only the session cookie (qc.session_token), without the 5-minute cache cookie: every request
 * with it reads the session from the database, as a device does once its cache runs out.
 */
export async function sessionCookieOnly(http: APIRequestContext): Promise<string> {
  const { cookies } = await http.storageState();
  return cookies
    .filter((cookie) => cookie.name === 'qc.session_token')
    .map((cookie) => `${cookie.name}=${cookie.value}`)
    .join('; ');
}

export async function cookieHeader(http: APIRequestContext): Promise<string> {
  const { cookies } = await http.storageState();
  return cookies.map((cookie) => `${cookie.name}=${cookie.value}`).join('; ');
}

/** A response body as the tests read it: the fields they use, the rest unknown. */
export interface Body {
  gameId: string;
  yourColor: 'white' | 'black';
  [field: string]: unknown;
}

/** The response's JSON body (typed loosely, for the tests). */
export async function body<T = Body>(response: APIResponse): Promise<T> {
  return (await response.json()) as T;
}

/** GET `path` and its JSON body. */
export async function getJson<T = Body>(player: ApiPlayer, path: string): Promise<T> {
  return body<T>(await player.http.get(path));
}

/** Creates a game as `color` (public or private: backend #201, private when not given); returns its id. */
export async function createGame(
  player: ApiPlayer,
  color: 'white' | 'black' | 'random' = 'white',
  visibility?: 'public' | 'private',
): Promise<string> {
  const response = await player.http.post('/games', { data: { color, visibility } });
  expect(response.status(), await response.text()).toBe(201);
  return (await body(response)).gameId;
}

/**
 * Expects this status and a body of this shape (./schemas.ts); returns the body, typed. A wrong
 * status or shape fails with the body, so the failure says what the server answered.
 */
export async function expectJson<T extends z.ZodType>(
  response: APIResponse,
  status: number,
  schema: T,
): Promise<z.infer<T>> {
  const text = await response.text();
  expect(response.status(), `${response.url()}: ${text}`).toBe(status);
  const body: unknown = JSON.parse(text);
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    throw new Error(
      `${response.url()} answered a body of the wrong shape:\n${parsed.error.issues
        .map((issue) => `  ${issue.path.join('.') || '(body)'}: ${issue.message}`)
        .join('\n')}\nBody: ${text.slice(0, 1500)}`,
    );
  }
  // The body as sent, not zod's copy: that drops every field the schema doesn't list.
  return body as z.infer<T>;
}

/** Expects a refusal: this status and error code. */
export async function expectError(response: APIResponse, status: number, code: string) {
  expect(response.status(), await response.text()).toBe(status);
  expect(await errorCodeOf(response)).toBe(code);
}

/**
 * A finished, saved game between two API players (E2E #58): White creates it with this
 * visibility, Black joins, White plays e4 and Black resigns. Waits until it is saved (in the
 * background) and returns its id. Its connections are closed.
 */
export async function finishGame(
  white: ApiPlayer,
  black: ApiPlayer,
  visibility: 'public' | 'private',
): Promise<string> {
  const gameId = await createGame(white, 'white', visibility);
  const ws = {
    white: await GameSocket.join(gameId, white),
    black: await GameSocket.takeSeat(gameId, black),
  };
  try {
    await ws.white.move('e2e4', 1);
    ws.black.send({ type: 'resign' });
    await ws.white.nextState((g) => g.status === 'finished');
  } finally {
    ws.white.close();
    ws.black.close();
  }
  await expect
    .poll(async () => (await white.http.get(`/me/past-games/${gameId}`)).status())
    .toBe(200);
  return gameId;
}
