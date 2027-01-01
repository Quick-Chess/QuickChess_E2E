/**
 * The API suite's fixtures (tests/api).
 *
 *   reusePlayers()   the file's shared accounts (src/api/pool.ts): call once at the top of a spec
 *                    file; each test takes the players it needs with `await players.take(n)`.
 *   newPlayer()      a brand-new account, for tests that change the account itself (sign-up,
 *                    sign-in and out, sessions, deletion).
 *   liveGame(w, b)   w creates a game (White), b takes the seat over the WebSocket (backend #222),
 *                    both connected: active, White to move.
 *   game()           liveGame between two brand-new players.
 *   openSocket / takeSeat   a player's connection, closed after the test.
 *
 * After every test, whatever connection is still open is closed, and the test's request times are
 * attached for the response-time report (src/api/timing.ts).
 */
import { test as base } from '@playwright/test';
import { createGame, signUpPlayer, type ApiPlayer } from '#src/api/http.ts';
import { PlayerPool } from '#src/api/pool.ts';
import { GameSocket } from '#src/api/socket.ts';
import { takeTimings, TIMINGS_ATTACHMENT } from '#src/api/timing.ts';

export interface TwoPlayerGame {
  gameId: string;
  white: ApiPlayer;
  black: ApiPlayer;
  /** White's and Black's connections, after the opening messages. */
  ws: { white: GameSocket; black: GameSocket };
}

interface ApiFixtures {
  newPlayer: () => Promise<ApiPlayer>;
  /** A player's connection, closed after the test. */
  openSocket: (gameId: string, player: ApiPlayer) => Promise<GameSocket>;
  /**
   * Takes the empty seat over the WebSocket (backend #222: the offer, then 'join'); the
   * connection, now the player's, is closed after the test.
   */
  takeSeat: (gameId: string, player: ApiPlayer) => Promise<GameSocket>;
  /** `white` creates a game (public or private), `black` joins, both connect: active, White to move. */
  liveGame: (
    white: ApiPlayer,
    black: ApiPlayer,
    visibility?: 'public' | 'private',
  ) => Promise<TwoPlayerGame>;
  /** liveGame between two brand-new players. */
  game: () => Promise<TwoPlayerGame>;
  /** Automatic: after the test, closes what is still open and attaches the request times. */
  housekeeping: void;
}

export const test = base.extend<ApiFixtures>({
  // eslint-disable-next-line no-empty-pattern -- Playwright needs the destructuring form
  newPlayer: async ({}, use) => {
    const players: ApiPlayer[] = [];
    await use(async () => {
      const player = await signUpPlayer();
      players.push(player);
      return player;
    });
    for (const player of players) await player.http.dispose();
  },
  // eslint-disable-next-line no-empty-pattern -- Playwright needs the destructuring form
  openSocket: async ({}, use) => {
    const sockets: GameSocket[] = [];
    await use(async (gameId, player) => {
      const socket = await GameSocket.join(gameId, player);
      sockets.push(socket);
      return socket;
    });
    for (const socket of sockets) socket.close();
  },
  // eslint-disable-next-line no-empty-pattern -- Playwright needs the destructuring form
  takeSeat: async ({}, use) => {
    const sockets: GameSocket[] = [];
    await use(async (gameId, player) => {
      const socket = await GameSocket.takeSeat(gameId, player);
      sockets.push(socket);
      return socket;
    });
    for (const socket of sockets) socket.close();
  },
  liveGame: async ({ openSocket, takeSeat }, use) => {
    await use(async (white, black, visibility) => {
      const gameId = await createGame(white, 'white', visibility);
      const whiteSocket = await openSocket(gameId, white);
      const ws = { white: whiteSocket, black: await takeSeat(gameId, black) };
      // White's view up to the start: Black arrived, then the active state.
      await whiteSocket.nextState((g) => g.status === 'active');
      return { gameId, white, black, ws };
    });
  },
  game: async ({ newPlayer, liveGame }, use) => {
    await use(async () => liveGame(await newPlayer(), await newPlayer()));
  },
  housekeeping: [
    // eslint-disable-next-line no-empty-pattern -- Playwright needs the destructuring form
    async ({}, use, testInfo) => {
      await use();
      await GameSocket.closeAll();
      const timings = takeTimings();
      if (timings.length > 0) {
        await testInfo.attach(TIMINGS_ATTACHMENT, {
          body: JSON.stringify(timings),
          contentType: 'application/json',
        });
      }
    },
    { auto: true },
  ],
});

/**
 * The file's shared players (src/api/pool.ts). Call once, at the top of a spec file: the file then
 * runs in order on one worker, and after each test every player's game is ended.
 *
 *   const players = reusePlayers();
 *   test('…', async () => { const [alice, bob] = await players.take(2); … });
 */
export function reusePlayers(): PlayerPool {
  const pool = new PlayerPool();
  test.describe.configure({ mode: 'default' });
  test.afterEach(async () => pool.reset());
  test.afterAll(async () => pool.dispose());
  return pool;
}

export { expect } from '@playwright/test';
