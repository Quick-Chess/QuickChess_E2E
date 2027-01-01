/**
 * The game WebSocket (/ws/games/<id>), as the apps use it: connect, the offer, join or watch,
 * moves, and waiting for messages in order (`next`). The protocol: backend docs/websocket.md.
 *
 * Every connection is registered until it closes, so the fixtures can close whatever a test left
 * open (`GameSocket.closeAll`): a reused account would otherwise run into the server's limit of
 * connections per player.
 */
import { expect } from '@playwright/test';
import { config } from '#src/config/env.ts';
import type { ApiPlayer } from './http.ts';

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
  /** Every connection not yet closed, in this worker (closeAll). */
  private static readonly open = new Set<GameSocket>();

  /**
   * Closes every connection still open and waits (briefly) for each to close: after a test, so
   * the next test on a reused account starts with none of the old ones.
   */
  static async closeAll(): Promise<void> {
    const sockets = [...GameSocket.open];
    for (const socket of sockets) socket.close();
    await Promise.all(
      sockets.map((socket) =>
        Promise.race([socket.closed, new Promise((resolve) => setTimeout(resolve, 2_000))]),
      ),
    );
    GameSocket.open.clear();
  }

  readonly received: ServerMessage[] = [];
  readonly closed: Promise<Closed>;
  private cursor = 0;
  private listeners = new Set<() => void>();

  private constructor(private readonly socket: WebSocket) {
    GameSocket.open.add(this);
    this.closed = new Promise((resolve) => {
      socket.addEventListener('close', (event) => {
        GameSocket.open.delete(this);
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

  /** Sends text as it is, not as JSON: for the protocol's refusals of bad input. */
  sendRaw(text: string): void {
    this.socket.send(text);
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
