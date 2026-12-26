import {
  body,
  expectError,
  GameSocket,
  getJson,
  newHttpClient,
  type ApiPlayer,
} from '../../src/api-client.ts';
import { errorCodeOf } from '../../src/api.ts';
import { expect, test } from '../../src/api-fixtures.ts';

/**
 * Games against the computer (backend #60–#62, #94). CI starts the backend with the fake engine
 * (BOT_ENGINE=fake BOT_FAKE_LINE=e7e5,d8h4: as Black it answers 1. f3 with e5 and 2. g4 with
 * Qh4#). Run locally against a backend with bot games switched off, they are skipped; in CI that
 * fails instead.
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
  // CI switches bot games on (e2e.yml), so there they must be on.
  if (process.env.CI) expect(enabled, 'GET /bots: bot games are switched on in CI').toBe(true);
  // eslint-disable-next-line playwright/no-skipped-test -- locally, only where the backend has none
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
  // BOT_GAME_LIMIT today; GAME_IN_PROGRESS after backend #175 (one game per player). #62 keeps
  // only the new code.
  expect(response.status()).toBe(409);
  expect(['BOT_GAME_LIMIT', 'GAME_IN_PROGRESS']).toContain(await errorCodeOf(response));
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
  await ws.nextError('TAKEBACK_NOT_AVAILABLE');

  await ws.move('f2f3', 2);
  ws.send({ type: 'takeback' });
  expect(await ws.nextState((g) => (g.takebacks ?? 0) === 1)).toMatchObject({
    moves: [],
    turn: 'white',
  });
  ws.close();
});

test('no draw offers in a bot game (backend #185): all three draw messages are refused', async ({
  newPlayer,
}) => {
  const player = await newPlayer();
  const { gameId } = await body(await startBotGame(player, { level: 1, color: 'white' }));
  const ws = await GameSocket.join(gameId, player);
  await ws.move('e2e4', 2);

  for (const type of ['offer_draw', 'accept_draw', 'decline_draw']) {
    ws.send({ type });
    await ws.nextError('NO_DRAW_IN_BOT_GAME');
  }
  // The game goes on: the next move is played and answered.
  expect(await ws.move('d2d4', 4)).toMatchObject({ status: 'active', drawOffer: null });
  ws.close();
});

test('a takeback back to the start (frontend #173): the position and the turn are the start again', async ({
  newPlayer,
}) => {
  const player = await newPlayer();
  const { gameId } = await body(await startBotGame(player, { level: 1, color: 'white' }));
  const ws = await GameSocket.join(gameId, player);
  await ws.move('b1c3', 2);
  ws.send({ type: 'takeback' });
  expect(await ws.nextState((g) => (g.takebacks ?? 0) === 1)).toMatchObject({
    moves: [],
    turn: 'white',
    fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
  });
  // Playing again from there works, and the bot answers as at the start (e5).
  const after = await ws.move('g1f3', 2);
  expect(after?.moves.map((m) => m.san)).toEqual(['Nf3', 'e5']);
  ws.close();
});
