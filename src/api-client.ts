/**
 * The API suite's client (tests/api): a player with their own session, talking to the HTTP API
 * and the game WebSocket directly, as the apps do, without a browser.
 *
 * Every player is a new throwaway account (e2etmp_…), so tests never share state with each other,
 * with the browser suite or with other runs on the shared test database.
 */
import { expect, request, type APIRequestContext, type APIResponse } from '@playwright/test';
import { errorCodeOf } from './api.ts';
import { config, type Account } from './config.ts';
import { throwawayAccount } from './fixtures.ts';

/** A logged-in player: an HTTP client holding their session cookies. */
export interface ApiPlayer {
  account: Account;
  http: APIRequestContext;
  /** The Cookie header for a WebSocket (Node's WebSocket doesn't share the HTTP client's jar). */
  cookie(): Promise<string>;
}

/** An HTTP client like the website's: its Origin, no session yet. */
export function newHttpClient(origin: string = config.frontendUrl): Promise<APIRequestContext> {
  return request.newContext({
    baseURL: config.apiUrl,
    extraHTTPHeaders: { Origin: origin },
    ignoreHTTPSErrors: true,
  });
}

/**
 * Signs up a new throwaway account through better-auth (backend #138); the client keeps its
 * session. better-auth requires a `name`: the username, as the website sends it.
 */
export async function signUpPlayer(account: Account = throwawayAccount()): Promise<ApiPlayer> {
  const http = await newHttpClient();
  const { username, email, password } = account;
  const response = await http.post('/api/auth/sign-up/email', {
    data: { username, email, password, name: username },
  });
  expect(response.status(), await response.text()).toBe(200);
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

/** Expects a refusal: this status and error code. */
export async function expectError(response: APIResponse, status: number, code: string) {
  expect(response.status(), await response.text()).toBe(status);
  expect(await errorCodeOf(response)).toBe(code);
}

// ── The game WebSocket ──────────────────────────────────────────────────────

/** A message from the server (the protocol: backend src/websocket/protocol.ts). */
export type ServerMessage =
  | { type: 'authenticated'; player: { name: string } }
  | {
      type: 'game_state';
      game: GameView;
      /** A spectator of a public game (backend #201): no colour. Older servers send no role. */
      role?: 'player' | 'spectator';
      yourColor: 'white' | 'black' | null;
    }
  | { type: 'opponent_presence'; connected: boolean }
  /** To everyone, spectators too (backend #220): which players have the game open. */
  | { type: 'presence'; white: boolean; black: boolean }
  /** Players only, after the result (backend #221): whether the finished game was saved. */
  | { type: 'game_saved'; saved: boolean }
  | { type: 'spectators'; count: number }
  /**
   * To someone who isn't one of the game's players (backend #222): a waiting game's seat is free.
   * Nothing of the game comes until they answer 'join' (or 'watch' when canWatch).
   */
  | { type: 'seat_available'; canWatch: boolean }
  /** To someone who isn't one of its players (backend #222): a public game being played. */
  | { type: 'seat_taken' }
  | { type: 'hint'; from: string; to: string; hintsLeft: number }
  | { type: 'error'; code: string; message: string; details?: unknown };

/** The parts of the game view the tests read. */
export interface GameView {
  gameId: string;
  status: 'waiting' | 'active' | 'finished';
  turn: 'white' | 'black';
  fen: string;
  moves: { color: string; from: string; to: string; san: string; promotion?: string }[];
  white: { name: string } | null;
  black: { name: string } | null;
  result: { winner: 'white' | 'black' | null; reason: string } | null;
  drawOffer: 'white' | 'black' | null;
  disconnectMsLeft: { white: number | null; black: number | null };
  firstMoveMsLeft: number | null;
  bot?: unknown;
  takebacks?: number;
  /** Backend #201. */
  visibility?: 'public' | 'private';
  spectators?: number;
}

export interface Closed {
  code: number;
  reason: string;
}

/**
 * One connection to /ws/games/<id>. Messages are kept in order; `next` finds the next one that
 * matches, after the last one it returned, so an older state can't satisfy a newer wait.
 */
export class GameSocket {
  readonly received: ServerMessage[] = [];
  readonly closed: Promise<Closed>;
  private cursor = 0;
  private listeners = new Set<() => void>();

  private constructor(private readonly socket: WebSocket) {
    this.closed = new Promise((resolve) => {
      socket.addEventListener('close', (event) => {
        resolve({ code: event.code, reason: event.reason });
        this.notify();
      });
    });
    socket.addEventListener('message', (event) => {
      this.received.push(JSON.parse(String(event.data)) as ServerMessage);
      this.notify();
    });
  }

  /** Connects (with these cookies and Origin); resolves once open, or once refused. */
  static async connect(
    gameId: string,
    { cookie, origin = config.frontendUrl }: { cookie?: string; origin?: string } = {},
  ): Promise<GameSocket> {
    const headers: Record<string, string> = { Origin: origin };
    if (cookie) headers.Cookie = cookie;
    // Node's WebSocket takes headers as an option (undici); the DOM type doesn't know it.
    const socket = new WebSocket(`${config.wsUrl}/ws/games/${gameId}`, {
      headers,
    } as unknown as string[]);
    const client = new GameSocket(socket);
    await new Promise<void>((resolve) => {
      socket.addEventListener('open', () => resolve(), { once: true });
      socket.addEventListener('close', () => resolve(), { once: true });
    });
    return client;
  }

  /**
   * Connects as one of the game's players and waits for the opening messages (authenticated,
   * game_state).
   */
  static async join(gameId: string, player: ApiPlayer): Promise<GameSocket> {
    const client = await GameSocket.connect(gameId, { cookie: await player.cookie() });
    await client.next('authenticated');
    await client.next('game_state');
    return client;
  }

  /**
   * Takes the empty seat of a waiting game (backend #222: there is no HTTP join): connects, gets
   * the offer (seat_available), answers 'join', and waits for the player's state.
   */
  static async takeSeat(gameId: string, player: ApiPlayer): Promise<GameSocket> {
    const client = await GameSocket.connect(gameId, { cookie: await player.cookie() });
    await client.next('authenticated');
    await client.next('seat_available');
    client.send({ type: 'join' });
    expect(await client.next('game_state', (m) => m.role === 'player')).toMatchObject({
      game: { status: 'active' },
    });
    return client;
  }

  /**
   * Watches a public game (backend #222): connects, gets the offer (seat_available for a waiting
   * game, seat_taken for one being played), answers 'watch', and waits for the spectator's state.
   */
  static async watch(gameId: string, player: ApiPlayer): Promise<GameSocket> {
    const client = await GameSocket.connect(gameId, { cookie: await player.cookie() });
    await client.next('authenticated');
    await client.nextOffer();
    client.send({ type: 'watch' });
    expect(await client.next('game_state')).toMatchObject({ role: 'spectator', yourColor: null });
    return client;
  }

  /** The next offer to someone who isn't a player: seat_available or seat_taken (backend #222). */
  nextOffer() {
    return this.next(['seat_available', 'seat_taken']);
  }

  send(message: object): void {
    this.socket.send(JSON.stringify(message));
  }

  close(): void {
    this.socket.close();
  }

  /**
   * The next message of this type (and matching `where`), waiting up to `timeoutMs`. Fails with
   * the messages seen if it doesn't come, or the connection closes first.
   */
  async next<T extends ServerMessage['type']>(
    type: T | readonly T[],
    where: (message: Extract<ServerMessage, { type: T }>) => boolean = () => true,
    timeoutMs = 10_000,
  ): Promise<Extract<ServerMessage, { type: T }>> {
    const deadline = Date.now() + timeoutMs;
    let isClosed = false;
    void this.closed.then(() => (isClosed = true));
    for (;;) {
      for (let i = this.cursor; i < this.received.length; i++) {
        const message = this.received[i]!;
        const types: readonly string[] = typeof type === 'string' ? [type] : type;
        if (types.includes(message.type) && where(message as Extract<ServerMessage, { type: T }>)) {
          this.cursor = i + 1;
          return message as Extract<ServerMessage, { type: T }>;
        }
      }
      const left = deadline - Date.now();
      if (left <= 0 || isClosed) {
        throw new Error(
          `No "${String(type)}" message${isClosed ? ' before the connection closed' : ` within ${timeoutMs} ms`}. ` +
            `Received: ${JSON.stringify(this.received.slice(this.cursor)).slice(0, 1500)}`,
        );
      }
      await new Promise<void>((resolve) => {
        const timer = setTimeout(done, left);
        function done() {
          clearTimeout(timer);
          resolve();
        }
        this.listeners.add(done);
      });
    }
  }

  /**
   * A message of this type (and matching `where`) received at any time on this connection,
   * waiting for it if it hasn't come yet; the order of other waits is left alone. For messages
   * whose order around others isn't part of the protocol (e.g. 'spectators').
   */
  async seen<T extends ServerMessage['type']>(
    type: T,
    where: (message: Extract<ServerMessage, { type: T }>) => boolean = () => true,
    timeoutMs = 10_000,
  ): Promise<Extract<ServerMessage, { type: T }>> {
    const saved = this.cursor;
    this.cursor = 0;
    try {
      return await this.next(type, where, timeoutMs);
    } finally {
      this.cursor = saved;
    }
  }

  /** The next game_state whose game matches. */
  async nextState(where: (game: GameView) => boolean = () => true, timeoutMs?: number) {
    const message = await this.next('game_state', (m) => where(m.game), timeoutMs);
    return message.game;
  }

  /** The next error message (optionally with this code). */
  nextError(code?: string) {
    return this.next('error', (m) => code === undefined || m.code === code);
  }

  /** Sends a move; with `expectMoves`, waits until the game has that many moves. */
  async move(uci: string, expectMoves?: number): Promise<GameView | undefined> {
    this.send({
      type: 'move',
      from: uci.slice(0, 2),
      to: uci.slice(2, 4),
      ...(uci[4] && { promotion: uci[4] }),
    });
    if (expectMoves === undefined) return undefined;
    return this.nextState((game) => game.moves.length === expectMoves);
  }

  private notify(): void {
    const listeners = [...this.listeners];
    this.listeners.clear();
    for (const listener of listeners) listener();
  }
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
