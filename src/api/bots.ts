/**
 * Games against the computer over the API (backend #62). CI runs the backend with the fake engine
 * (BOT_ENGINE=fake in e2e.yml): as Black it plays BOT_FAKE_LINE (e7e5, d8h4: Fool's mate).
 */
import { expect } from '@playwright/test';
import { expectJson, newHttpClient, type ApiPlayer } from './http.ts';
import { botCatalogueSchema, playerGameSchema } from './schemas.ts';

/**
 * Whether bot games are on here. In CI they must be (e2e.yml): a backend that turned them off
 * fails instead of skipping its bot tests.
 */
export async function botGamesOn(player: ApiPlayer): Promise<boolean> {
  const { enabled } = await expectJson(await player.http.get('/bots'), 200, botCatalogueSchema);
  if (process.env.CI) expect(enabled, 'GET /bots: bot games are switched on in CI').toBe(true);
  return enabled;
}

/** POST /games/bot (level 1 unless asked): the game, already active. */
export async function startBotGame(
  player: ApiPlayer,
  data: Record<string, unknown> = { level: 1, color: 'white' },
) {
  return expectJson(await player.http.post('/games/bot', { data }), 201, playerGameSchema);
}

/**
 * Whether this backend has bot games, asked without a session (GET /bots is public), for a
 * file's beforeEach. In CI they must be on.
 */
export async function botGamesHere(): Promise<boolean> {
  const http = await newHttpClient();
  try {
    const response = await http.get('/bots');
    const enabled =
      response.status() === 200 && botCatalogueSchema.parse(await response.json()).enabled;
    if (process.env.CI) expect(enabled, 'GET /bots: bot games are switched on in CI').toBe(true);
    return enabled;
  } finally {
    await http.dispose();
  }
}
