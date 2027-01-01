/**
 * Throwaway API players for a browser test (the API suite has its own fixture, `newPlayer`):
 * `apiPlayer()` signs one up; `disposeApiPlayers` (in afterEach) closes their HTTP clients.
 */
import { signUpPlayer, type ApiPlayer } from '#src/api/client.ts';

const players: ApiPlayer[] = [];

export async function apiPlayer(): Promise<ApiPlayer> {
  const player = await signUpPlayer();
  players.push(player);
  return player;
}

export async function disposeApiPlayers(): Promise<void> {
  for (const player of players.splice(0)) await player.http.dispose();
}
