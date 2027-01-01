/**
 * Play over the API (#83; Quick-Chess/QuickChess_Backend#242): pressing Play, and a search's page
 * connecting. Shared by the browser and the API suites' Play tests (tests/api/matchmaking, tests/ui/matchmaking), which
 * run one at a time (the "matchmaking" project): Play pairs ANY two searchers on the server.
 */
import { expect } from '@playwright/test';
import { expectJson, type ApiPlayer } from './http.ts';
import { playerGameSchema } from './schemas.ts';
import { GameSocket } from './socket.ts';

/** A search shorter than this is "short" (the end-to-end backend's); else the expiry tests skip. */
export const SHORT_SEARCH_MS = 60_000;

/** POST /games/play. */
export const play = (player: ApiPlayer) => player.http.post('/games/play');

/** Play over the API, then the search's page connects (as the website does right after). */
export async function search(player: ApiPlayer) {
  const game = await expectJson(await play(player), 201, playerGameSchema);
  expect(game.status).toBe('waiting');
  const socket = await GameSocket.join(game.gameId, player);
  return { game, socket };
}
