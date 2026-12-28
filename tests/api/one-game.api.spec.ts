import {
  body,
  createGame,
  expectError,
  getJson,
  GameSocket,
  newHttpClient,
  type ApiPlayer,
} from '../../src/api-client.ts';
import { expect, test } from '../../src/api-fixtures.ts';

/**
 * One game per player (backend #175, E2E #62): a game waiting for an opponent or being played,
 * against a person or the computer. Creating, joining or starting a bot game while you have one
 * is 409 GAME_IN_PROGRESS with your game's id and status; your game is never touched. Your game:
 * GET /me/game, one or null.
 */

/** The 409 and the game it points at. */
async function expectInProgress(
  response: Awaited<ReturnType<ApiPlayer['http']['post']>>,
  gameId: string,
  status: 'waiting' | 'active',
) {
  await expectError(response, 409, 'GAME_IN_PROGRESS');
  const { error } = await body<{ error: { details: unknown } }>(response);
  expect(error.details).toEqual({ gameId, status });
}

/** Whether bot games are on here (CI: always; e2e.yml). */
async function botGamesOn(player: ApiPlayer): Promise<boolean> {
  const { enabled } = await getJson<{ enabled: boolean }>(player, '/bots');
  if (process.env.CI) expect(enabled, 'GET /bots: bot games are switched on in CI').toBe(true);
  return enabled;
}

test.describe('while you have a game waiting for an opponent', () => {
  test('creating another → 409 GAME_IN_PROGRESS; yours still waits', async ({ newPlayer }) => {
    const alice = await newPlayer();
    const mine = await createGame(alice);

    await expectInProgress(await alice.http.post('/games', { data: {} }), mine, 'waiting');

    expect(await getJson(alice, `/games/${mine}`)).toMatchObject({
      status: 'waiting',
      yourColor: 'white',
    });
  });

  test('starting a game against the computer → 409 GAME_IN_PROGRESS', async ({ newPlayer }) => {
    const alice = await newPlayer();
    // eslint-disable-next-line playwright/no-skipped-test -- locally, only where the backend has none (CI has them)
    test.skip(!(await botGamesOn(alice)), 'This backend has no bot games');
    const mine = await createGame(alice);

    await expectInProgress(
      await alice.http.post('/games/bot', { data: { level: 1, color: 'white' } }),
      mine,
      'waiting',
    );
  });

  test('opening someone else’s game → 409 GAME_IN_PROGRESS (its socket: 4431); both games stay', async ({
    newPlayer,
  }) => {
    const [alice, bob] = [await newPlayer(), await newPlayer()];
    const mine = await createGame(alice);
    const theirs = await createGame(bob, 'black');

    await expectInProgress(await alice.http.get(`/games/${theirs}`), mine, 'waiting');
    const socket = await GameSocket.connect(theirs, { cookie: await alice.cookie() });
    expect((await socket.closed).code).toBe(4431);

    expect(await getJson(alice, `/games/${mine}`)).toMatchObject({ status: 'waiting' });
    expect(await getJson(bob, `/games/${theirs}`)).toMatchObject({
      status: 'waiting',
      white: null,
    });
  });

  test('opening your own game’s link again is fine: the same game, unchanged', async ({
    newPlayer,
  }) => {
    const alice = await newPlayer();
    const mine = await createGame(alice);

    const again = await alice.http.get(`/games/${mine}`);
    expect(await body(again)).toMatchObject({ gameId: mine, status: 'waiting', black: null });
    // Its socket: the player's state at once, no offer (backend #222).
    const socket = await GameSocket.join(mine, alice);
    expect(socket.received.map((m) => m.type)).not.toContain('seat_available');
    socket.close();
  });
});

test.describe('while you are playing a game', () => {
  test('as its creator or as the player who joined: creating → 409 with status active', async ({
    game,
  }) => {
    const { gameId, white, black } = await game();

    await expectInProgress(await white.http.post('/games', { data: {} }), gameId, 'active');
    await expectInProgress(await black.http.post('/games', { data: {} }), gameId, 'active');
  });

  // The order of the checks (backend #175): your own game first, then another game, then the
  // seats. So a player with a game hears about it even at a full game.
  test('opening a waiting game or a full one → 409 GAME_IN_PROGRESS, pointing at yours', async ({
    game,
    newPlayer,
  }) => {
    const { gameId, white } = await game();
    const waiting = await createGame(await newPlayer());
    const full = await game();

    await expectInProgress(await white.http.get(`/games/${waiting}`), gameId, 'active');
    await expectInProgress(await white.http.get(`/games/${full.gameId}`), gameId, 'active');
  });

  test('a game against the computer counts too: no game against a person meanwhile', async ({
    newPlayer,
  }) => {
    const player = await newPlayer();
    // eslint-disable-next-line playwright/no-skipped-test -- locally, only where the backend has none (CI has them)
    test.skip(!(await botGamesOn(player)), 'This backend has no bot games');
    const started = await player.http.post('/games/bot', { data: { level: 1, color: 'white' } });
    expect(started.status(), await started.text()).toBe(201);
    const { gameId } = await body(started);
    const someone = await createGame(await newPlayer());

    await expectInProgress(await player.http.post('/games', { data: {} }), gameId, 'active');
    await expectInProgress(await player.http.get(`/games/${someone}`), gameId, 'active');
  });
});

test.describe('free again', () => {
  test('after your game ends (resigned), both players can create again', async ({ game }) => {
    const { white, black, ws } = await game();

    ws.white.send({ type: 'resign' });
    await ws.black.nextState((g) => g.status === 'finished');

    for (const player of [white, black]) {
      expect((await player.http.post('/games', { data: {} })).status()).toBe(201);
    }
  });

  test('after you cancel your waiting game, you can create again', async ({ newPlayer }) => {
    const alice = await newPlayer();
    const mine = await createGame(alice);

    expect((await alice.http.delete(`/games/${mine}`)).status()).toBe(204);

    expect((await alice.http.post('/games', { data: {} })).status()).toBe(201);
  });
});

test.describe('GET /me/game: your game, one at most', () => {
  test('null, then your waiting game, then the game being played; never someone else’s', async ({
    newPlayer,
    openSocket,
    takeSeat,
  }) => {
    const [alice, bob, carol] = [await newPlayer(), await newPlayer(), await newPlayer()];
    expect(await getJson(alice, '/me/game')).toBeNull();

    const gameId = await createGame(alice);
    expect(await getJson(alice, '/me/game')).toEqual({
      gameId,
      status: 'waiting',
      yourColor: 'white',
      opponent: null,
      movesPlayed: 0,
      bot: null,
      takebacks: 0,
      matchmaking: false, // a game by link, not Play (Quick-Chess/QuickChess_Backend#242)
      createdAt: expect.any(String),
    });

    const ws = await openSocket(gameId, alice);
    await takeSeat(gameId, bob);
    await ws.move('e2e4', 1);
    expect(await getJson(alice, '/me/game')).toMatchObject({
      gameId,
      status: 'active',
      yourColor: 'white',
      opponent: { name: bob.account.username },
      movesPlayed: 1,
    });
    expect(await getJson(bob, '/me/game')).toMatchObject({
      gameId,
      yourColor: 'black',
      opponent: { name: alice.account.username },
    });
    expect(await getJson(carol, '/me/game')).toBeNull();
  });

  test('null again once the game is over; the old list route is gone', async ({ game }) => {
    const { white, ws } = await game();
    ws.white.send({ type: 'resign' });
    await ws.white.nextState((g) => g.status === 'finished');

    expect(await getJson(white, '/me/game')).toBeNull();
    expect((await white.http.get('/me/games')).status()).toBe(404);
  });

  test('without a session: 401', async () => {
    const http = await newHttpClient();
    await expectError(await http.get('/me/game'), 401, 'MISSING_TOKEN');
    await http.dispose();
  });
});
