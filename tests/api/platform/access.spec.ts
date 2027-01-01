/**
 * Who may call each route, route by route: the public ones without a session, the players' ones
 * only signed in (401 MISSING_TOKEN), the admin ones only as an admin (401 ADMIN_LOGIN_REQUIRED
 * signed out, 403 NOT_AN_ADMIN for a player). A new route belongs in one of these lists.
 */
import { expectError, newHttpClient } from '#src/api/http.ts';
import { expect, reusePlayers, test } from '#src/fixtures/api.ts';

const players = reusePlayers();

const ID = 'Zxcvbnmz';
const NAME = 'nobody_e2e';

/** A body only where the method takes one. */
const options = (method: string) => (method === 'GET' ? { method } : { method, data: {} });

const PUBLIC = ['/health', '/health/ready', '/app/version', '/bots'];

const PLAYERS_ONLY = [
  ['GET', '/me'],
  ['GET', '/me/game'],
  ['GET', '/me/stats'],
  ['GET', '/me/past-games'],
  ['GET', `/me/past-games/${ID}`],
  ['POST', '/games'],
  ['POST', '/games/play'],
  ['POST', '/games/bot'],
  ['GET', '/games/spectate'],
  ['GET', `/games/${ID}`],
  ['DELETE', `/games/${ID}`],
  ['GET', `/players/${NAME}`],
  ['GET', `/players/${NAME}/public-games`],
  ['GET', `/public-games/${ID}`],
  ['GET', '/insights/summary'],
  ['GET', '/insights/trends?range=7d'],
] as const;

const ADMINS_ONLY = [
  ['GET', '/admin/session'],
  ['GET', '/admin/live'],
  ['GET', '/admin/bots'],
  ['GET', '/admin/logs'],
  ['GET', '/admin/logs/summary'],
  ['GET', '/admin/users'],
  ['POST', '/admin/test-email'],
  ['POST', `/admin/users/${NAME}/ban`],
  ['POST', `/admin/users/${NAME}/unban`],
  ['POST', `/admin/users/${NAME}/end-sessions`],
] as const;

test('the public routes answer 200 without a session', async () => {
  const http = await newHttpClient();

  for (const path of PUBLIC) expect((await http.get(path)).status(), path).toBe(200);
  await http.dispose();
});

for (const [method, path] of PLAYERS_ONLY) {
  test(`${method} ${path}, signed out → 401 MISSING_TOKEN`, async () => {
    const http = await newHttpClient();

    await expectError(await http.fetch(path, options(method)), 401, 'MISSING_TOKEN');
    await http.dispose();
  });
}

for (const [method, path] of ADMINS_ONLY) {
  test(`${method} ${path}, signed out → 401 ADMIN_LOGIN_REQUIRED`, async () => {
    const http = await newHttpClient();

    await expectError(await http.fetch(path, options(method)), 401, 'ADMIN_LOGIN_REQUIRED');
    await http.dispose();
  });

  test(`${method} ${path}, as a player → 403 NOT_AN_ADMIN`, async () => {
    const [player] = await players.take(1);

    await expectError(await player.http.fetch(path, options(method)), 403, 'NOT_AN_ADMIN');
  });
}
