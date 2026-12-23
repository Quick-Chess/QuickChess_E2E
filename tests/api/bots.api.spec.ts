import {
  body,
  expectError,
  GameSocket,
  getJson,
  newHttpClient,
  type ApiPlayer,
} from '../../src/api-client.ts';
import { expect, test } from '../../src/api-fixtures.ts';

/**
 * Games against the computer (backend #60–#62, #94). CI starts the backend with the fake engine
 * (BOT_ENGINE=fake BOT_FAKE_LINE=e7e5,d8h4: as Black it answers 1. f3 with e5 and 2. g4 with
 * Qh4#). Skipped on a backend without bot games (before backend #160) or with them switched off.
 */

interface Catalogue {
  enabled: boolean;
  engine: { name: string } | null;
  levels: { level: number; name: string }[];
  timeControls: { initialMs: number; incrementMs: number }[];
}

test.beforeEach(async () => {
  const http = await newHttpClient();
  const response = await http.get('/bots');
  const enabled = response.status() === 200 && (await body<Catalogue>(response)).enabled === true;
  await http.dispose();
  // eslint-disable-next-line playwright/no-skipped-test -- skipped only where the backend has no bot games
  test.skip(!enabled, 'This backend has no bot games, or they are switched off');
});

const startBotGame = (player: ApiPlayer, data: object) => player.http.post('/games/bot', { data });

test('GET /bots: switched on, the engine, 8 levels, 10+0', async () => {
  const http = await newHttpClient();
  const catalogue = await body<Catalogue>(await http.get('/bots'));
  expect(catalogue.enabled).toBe(true);
  expect(catalogue.engine?.name).toEqual(expect.any(String));
  expect(catalogue.levels.map((level) => level.level)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  expect(catalogue.timeControls).toEqual([{ initialMs: 600_000, incrementMs: 0 }]);
  await http.dispose();
});

test('POST /games/bot: refused without a session, with a bad body, and a second game at once', async ({
  newPlayer,
}) => {
  const anonymous = await newHttpClient();
  await expectError(
    await anonymous.post('/games/bot', { data: { level: 1 } }),
    401,
    'MISSING_TOKEN',
  );
  await anonymous.dispose();

  const player = await newPlayer();
  for (const data of [{}, { level: 9 }, { level: 1, elo: 1500 }, { level: 1, color: 'red' }]) {
    await expectError(await startBotGame(player, data), 400, 'VALIDATION_ERROR');
  }
  const first = await startBotGame(player, { level: 1, color: 'white' });
  expect(first.status()).toBe(201);
  const response = await startBotGame(player, { level: 2 });
  await expectError(response, 409, 'BOT_GAME_LIMIT');
});

test("a game against the computer: active at once, Fool's mate by the bot, then history and stats by opponent", async ({
  newPlayer,
}) => {
  const player = await newPlayer();
  const created = await startBotGame(player, { level: 1, color: 'white' });
  expect(created.status()).toBe(201);
  const game = await body<{ gameId: string; status: string; yourColor: string; bot: unknown }>(
    created,
  );
  expect(game).toMatchObject({ status: 'active', yourColor: 'white', bot: expect.any(Object) });

  const ws = await GameSocket.join(game.gameId, player);
  await ws.move('f2f3', 2); // the bot answers e5
  await ws.move('g2g4');
  expect(await ws.nextState((g) => g.status === 'finished')).toMatchObject({
    result: { winner: 'black', reason: 'checkmate' },
    moves: [{ san: 'f3' }, { san: 'e5' }, { san: 'g4' }, { san: 'Qh4#' }],
  });
  ws.close();

  await expect
    .poll(
      async () => (await getJson<{ total: number }>(player, '/me/past-games?opponent=bot')).total,
    )
    .toBe(1);
  expect((await getJson<{ total: number }>(player, '/me/past-games?opponent=human')).total).toBe(0);
  expect(await getJson(player, '/me/stats?opponent=bot')).toEqual({
    played: 1,
    wins: 0,
    losses: 1,
    draws: 0,
  });
  expect(await getJson(player, '/me/stats')).toMatchObject({ played: 0 }); // against people
});

test('takebacks in a bot game (backend #94): nothing to take back yet, then one move back', async ({
  newPlayer,
}) => {
  const player = await newPlayer();
  const { gameId } = await body(await startBotGame(player, { level: 1, color: 'white' }));
  const ws = await GameSocket.join(gameId, player);
  ws.send({ type: 'takeback' });
  const refused = await ws.nextError();
  // eslint-disable-next-line playwright/no-skipped-test -- skipped only before backend #94
  test.skip(refused.code === 'INVALID_MESSAGE', 'This backend has no takebacks yet');
  expect(refused.code).toBe('TAKEBACK_NOT_AVAILABLE');

  await ws.move('f2f3', 2);
  ws.send({ type: 'takeback' });
  expect(await ws.nextState((g) => (g.takebacks ?? 0) === 1)).toMatchObject({
    moves: [],
    turn: 'white',
  });
  ws.close();
});
