/**
 * The API suite's fixtures (tests/api): `newPlayer()` signs up a throwaway account; `game()`
 * creates a game between two new players, both connected (Black takes the seat over the
 * WebSocket, backend #222). Everything opened is closed after the
 * test.
 */
import { test as base } from '@playwright/test';
import { GameSocket, signUpPlayer, type ApiPlayer } from '#src/api/client.ts';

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
  /** White creates a game, Black joins, both connect: the game is active, White to move. */
  game: () => Promise<TwoPlayerGame>;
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
  game: async ({ newPlayer, openSocket, takeSeat }, use) => {
    await use(async () => {
      const [white, black] = [await newPlayer(), await newPlayer()];
      const created = await white.http.post('/games', { data: { color: 'white' } });
      const { gameId } = (await created.json()) as { gameId: string };
      const whiteSocket = await openSocket(gameId, white);
      const ws = { white: whiteSocket, black: await takeSeat(gameId, black) };
      // White's view up to the start: Black arrived, then the active state.
      await whiteSocket.nextState((g) => g.status === 'active');
      return { gameId, white, black, ws };
    });
  },
});

export { expect } from '@playwright/test';
