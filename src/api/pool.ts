/**
 * Accounts shared by the tests of one spec file (DECISIONS Step 25). A new account costs two
 * requests (sign-up, then the email code) and several seconds against the shared test database,
 * so a file signs up only as many players as its busiest test needs, and every test reuses them.
 *
 * How it stays safe:
 *   - the file runs in order on one worker (`reusePlayers` in src/fixtures/api.ts), so two tests
 *     never use an account at once;
 *   - after each test, `reset` closes every WebSocket still open and ends whatever game a player
 *     still has (cancels a waiting game or search, resigns one being played), then checks that
 *     `GET /me/game` is empty for each: the next test starts from "no current game";
 *   - when a test fails, Playwright moves the rest of the file to a new worker, which signs up new
 *     accounts: an account left in a bad state is never reused;
 *   - tests that count (stats, Past games, profiles) check the change, not the total.
 *
 * Tests that sign up, sign in or out, test sessions or delete the account use brand-new accounts
 * instead (`newPlayer`): those change the account itself.
 */
import { expect } from '@playwright/test';
import { signUpPlayer, type ApiPlayer } from './http.ts';
import { currentGameSchema, statsResponseSchema, type Stats } from './schemas.ts';
import { GameSocket } from './socket.ts';

export class PlayerPool {
  private readonly players: ApiPlayer[] = [];
  private signingUp: Promise<void> = Promise.resolve();
  private used = 0;

  /**
   * The file's first `count` players, signing up any that don't exist yet (at the same time).
   * Every call in a test returns the same accounts, in the same order.
   */
  async take<N extends number>(count: N): Promise<Tuple<ApiPlayer, N>> {
    this.signingUp = this.signingUp.then(async () => {
      const missing = Math.max(0, count - this.players.length);
      this.players.push(...(await Promise.all(Array.from({ length: missing }, signUpPlayer))));
    });
    await this.signingUp;
    this.used = Math.max(this.used, count);
    return this.players.slice(0, count) as Tuple<ApiPlayer, N>;
  }

  /** After each test: no connection open, and no player with a game. */
  async reset(): Promise<void> {
    await GameSocket.closeAll();
    const used = this.players.slice(0, this.used);
    this.used = 0;
    await Promise.all(used.map(endGameOf));
  }

  /** After the file: the HTTP clients. */
  async dispose(): Promise<void> {
    await Promise.all(this.players.map((player) => player.http.dispose()));
    this.players.length = 0;
  }
}

/**
 * A tuple of N items, so `const [a, b] = await pool.take(2)` needs no checks. A count known only
 * at run time (`take(2 + limit)`) gives a plain array.
 */
export type Tuple<T, N extends number, R extends T[] = []> = number extends N
  ? T[]
  : R['length'] extends N
    ? R
    : Tuple<T, N, [...R, T]>;

/** The player's current game (GET /me/game), or null. */
export async function currentGameOf(player: ApiPlayer) {
  const response = await player.http.get('/me/game');
  expect(response.status(), await response.text()).toBe(200);
  return currentGameSchema.parse(await response.json());
}

/**
 * Ends the player's game, if any: cancels a waiting game (or a Play search), resigns one being
 * played (against a person or the computer). Then `GET /me/game` must be empty.
 */
export async function endGameOf(player: ApiPlayer): Promise<void> {
  const game = await currentGameOf(player);
  if (game?.status === 'waiting') {
    const cancelled = await player.http.delete(`/games/${game.gameId}`);
    expect([204, 404], 'cancelling the waiting game left by the test').toContain(
      cancelled.status(),
    );
  } else if (game?.status === 'active') {
    const socket = await GameSocket.connect(game.gameId, { cookie: await player.cookie() });
    // The server ignores anything sent before 'authenticated' (backend ws-server.ts), silently.
    await socket.next('authenticated');
    socket.send({ type: 'resign' });
    // Saved before the next test reads the record or Past games (game_saved comes just before
    // the close, backend #221).
    await Promise.race([
      socket.next('game_saved').catch(() => undefined),
      new Promise((resolve) => setTimeout(resolve, 10_000)),
    ]);
    socket.close();
  }
  if (game) {
    await expect
      .poll(() => currentGameOf(player), {
        message: `${player.account.username} still has a game after the test`,
      })
      .toBeNull();
  }
}

/** GET /me/stats?opponent=…: a player's record against people (default) or the computer. */
export async function statsOf(
  player: ApiPlayer,
  opponent: 'human' | 'bot' = 'human',
): Promise<Stats> {
  const response = await player.http.get(`/me/stats?opponent=${opponent}`);
  expect(response.status(), await response.text()).toBe(200);
  return statsResponseSchema.parse(await response.json());
}
