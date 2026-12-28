import {
  body,
  createGame,
  expectError,
  GameSocket,
  getJson,
  type ApiPlayer,
} from '../../src/api-client.ts';
import { expect, test } from '../../src/api-fixtures.ts';
import { config } from '../../src/config.ts';

/**
 * Public games, part 1 (backend #201, E2E #57): public or private at creation, what a game link
 * answers to someone who isn't a player, watching on the game WebSocket (the offer, then 'watch',
 * backend #222), and a spectator taking the empty seat on the same connection ('join'). Close codes: backend src/websocket/protocol.ts.
 */

const CLOSE = { GAME_ENDED: 4000, GAME_PRIVATE: 4403, SPECTATORS_FULL: 4430 };

/** White creates a game with this visibility, Black joins: the game is being played. */
async function playedGame(
  newPlayer: () => Promise<ApiPlayer>,
  visibility: 'public' | 'private',
): Promise<{ gameId: string; white: ApiPlayer; black: ApiPlayer }> {
  const [white, black] = [await newPlayer(), await newPlayer()];
  const gameId = await createGame(white, 'white', visibility);
  (await GameSocket.takeSeat(gameId, black)).close(); // seated; the tests connect as they need
  return { gameId, white, black };
}

/** Connects, answers the offer with 'watch' (backend #222) and waits for the spectator's state. */
const watch = (gameId: string, player: ApiPlayer) => GameSocket.watch(gameId, player);

test.describe('public or private, chosen at creation', () => {
  test('private unless asked; public as asked; anything else is 400', async ({ newPlayer }) => {
    const [first, second, third] = [await newPlayer(), await newPlayer(), await newPlayer()];

    const unasked = await first.http.post('/games', { data: { color: 'white' } });
    expect(await body(unasked)).toMatchObject({ visibility: 'private', spectators: 0 });

    const asked = await second.http.post('/games', { data: { visibility: 'public' } });
    expect(await body(asked)).toMatchObject({ visibility: 'public', role: 'player' });

    await expectError(
      await third.http.post('/games', { data: { visibility: 'friends' } }),
      400,
      'VALIDATION_ERROR',
    );
  });
});

test.describe('GET /games/:id for someone who isn’t a player', () => {
  test('a waiting game: a preview, join only when private, join or watch when public', async ({
    newPlayer,
  }) => {
    const [alice, bob, visitor] = [await newPlayer(), await newPlayer(), await newPlayer()];
    const privateId = await createGame(alice, 'white', 'private');
    const publicId = await createGame(bob, 'black', 'public');

    const privately = await getJson(visitor, `/games/${privateId}`);
    expect(privately).toEqual({
      role: 'visitor',
      gameId: privateId,
      status: 'waiting',
      visibility: 'private',
      creator: expect.objectContaining({ name: alice.account.username }),
      creatorColor: 'white',
      timeControl: expect.any(Object),
      canJoin: true,
      canWatch: false,
    });
    expect(await getJson(visitor, `/games/${publicId}`)).toMatchObject({
      role: 'visitor',
      visibility: 'public',
      creatorColor: 'black',
      canJoin: true,
      canWatch: true,
    });
  });

  test('a public game being played: the spectator view, no colour', async ({ newPlayer }) => {
    const { gameId, white, black } = await playedGame(newPlayer, 'public');
    const visitor = await newPlayer();

    expect(await getJson(visitor, `/games/${gameId}`)).toMatchObject({
      role: 'spectator',
      yourColor: null,
      gameId,
      status: 'active',
      visibility: 'public',
      white: { name: white.account.username },
      black: { name: black.account.username },
    });
  });

  test('a private game being played: 403 GAME_PRIVATE; no such game: 404', async ({
    newPlayer,
  }) => {
    const { gameId } = await playedGame(newPlayer, 'private');
    const visitor = await newPlayer();

    await expectError(await visitor.http.get(`/games/${gameId}`), 403, 'GAME_PRIVATE');
    await expectError(await visitor.http.get('/games/Zxcvbnmz'), 404, 'GAME_NOT_FOUND');
  });

  test('games against the computer too: public watched, private refused', async ({ newPlayer }) => {
    const { enabled } = await getJson<{ enabled: boolean }>(await newPlayer(), '/bots');
    // eslint-disable-next-line playwright/no-skipped-test -- locally, only where the backend has none (CI has them)
    test.skip(!enabled && !process.env.CI, 'This backend has no bot games');
    const [publicly, privately, visitor] = [
      await newPlayer(),
      await newPlayer(),
      await newPlayer(),
    ];
    const start = async (player: ApiPlayer, visibility: string) => {
      const response = await player.http.post('/games/bot', {
        data: { level: 1, color: 'white', visibility },
      });
      expect(response.status(), await response.text()).toBe(201);
      return (await body(response)).gameId;
    };

    const watched = await start(publicly, 'public');
    const refused = await start(privately, 'private');

    expect(await getJson(visitor, `/games/${watched}`)).toMatchObject({
      role: 'spectator',
      yourColor: null,
      bot: expect.any(Object),
    });
    await expectError(await visitor.http.get(`/games/${refused}`), 403, 'GAME_PRIVATE');
  });
});

test('two visitors take the one empty seat at once: one plays, the other is offered watching', async ({
  newPlayer,
}) => {
  const [creator, first, second] = [await newPlayer(), await newPlayer(), await newPlayer()];
  const gameId = await createGame(creator, 'white', 'public');
  const visitors = [
    await GameSocket.connect(gameId, { cookie: await first.cookie() }),
    await GameSocket.connect(gameId, { cookie: await second.cookie() }),
  ];
  for (const visitor of visitors) {
    expect(await visitor.nextOffer()).toEqual({ type: 'seat_available', canWatch: true });
  }

  for (const visitor of visitors) visitor.send({ type: 'join' });

  const outcomes = await Promise.all(
    visitors.map(async (visitor) => {
      const answer = await visitor.next(['game_state', 'seat_taken']);
      return answer.type === 'game_state' ? 'seated' : 'seat_taken';
    }),
  );
  expect([...outcomes].sort()).toEqual(['seat_taken', 'seated']);
  // The one who lost still has the connection, and watches on it.
  const loser = visitors[outcomes.indexOf('seat_taken')]!;
  loser.send({ type: 'watch' });
  expect(await loser.next('game_state')).toMatchObject({
    role: 'spectator',
    game: { status: 'active' },
  });
  for (const visitor of visitors) visitor.close();
});

test("'watch' on a private game: GAME_PRIVATE; the seat is still offered", async ({
  newPlayer,
}) => {
  const [creator, visitor] = [await newPlayer(), await newPlayer()];
  const gameId = await createGame(creator, 'white', 'private');
  const socket = await GameSocket.connect(gameId, { cookie: await visitor.cookie() });
  expect(await socket.nextOffer()).toEqual({ type: 'seat_available', canWatch: false });

  socket.send({ type: 'watch' });

  await socket.nextError('GAME_PRIVATE');
  expect(socket.received.filter((m) => m.type === 'game_state')).toEqual([]);
  socket.close();
});

test.describe('watching on the game WebSocket', () => {
  test('a spectator: its own state, the count, every move, both players’ presence', async ({
    newPlayer,
    openSocket,
  }) => {
    const { gameId, white, black } = await playedGame(newPlayer, 'public');
    const ws = { white: await openSocket(gameId, white), black: await openSocket(gameId, black) };
    const spectator = await watch(gameId, await newPlayer());

    // Everyone in the game hears how many watch (players see the number, never who).
    expect(await spectator.seen('spectators', (m) => m.count === 1)).toBeTruthy();
    expect(await ws.white.seen('spectators', (m) => m.count === 1)).toBeTruthy();

    await ws.white.move('e2e4', 1);
    expect(await spectator.nextState((game) => game.moves.length === 1)).toMatchObject({
      turn: 'black',
      spectators: 1,
    });
    await ws.black.move('e7e5', 2);
    await spectator.nextState((game) => game.moves.length === 2);

    expect(spectator.received.filter((m) => m.type === 'opponent_presence')).toEqual([]);
    // Which players have the game open, as the players hear it (backend #220).
    expect(await spectator.seen('presence', (m) => m.white && m.black)).toBeTruthy();
    ws.black.close();
    expect(await spectator.seen('presence', (m) => m.white && !m.black)).toBeTruthy();
    spectator.close();
  });

  test('a spectator’s actions are refused with NOT_A_PLAYER; the connection stays open', async ({
    newPlayer,
    openSocket,
  }) => {
    const { gameId, white } = await playedGame(newPlayer, 'public');
    const ws = await openSocket(gameId, white);
    const spectator = await watch(gameId, await newPlayer());

    for (const message of [
      { type: 'move', from: 'e2', to: 'e4' },
      { type: 'resign' },
      { type: 'offer_draw' },
    ]) {
      spectator.send(message);
      await spectator.nextError('NOT_A_PLAYER');
    }

    // Still connected: the next move arrives, and the game is untouched by the refused ones.
    await ws.move('d2d4', 1);
    expect(await spectator.nextState((game) => game.moves.length === 1)).toMatchObject({
      status: 'active',
      moves: [expect.objectContaining({ san: 'd4' })],
    });
    spectator.close();
  });

  test("a player's 'watch' is refused with ALREADY_A_PLAYER; still the player, nobody counted", async ({
    newPlayer,
    openSocket,
  }) => {
    const { gameId, white } = await playedGame(newPlayer, 'public');
    const ws = await openSocket(gameId, white);

    ws.send({ type: 'watch' });

    await ws.nextError('ALREADY_A_PLAYER');
    // Still White on the same connection: the move is played; the game has no spectator.
    expect(await ws.move('e2e4', 1)).toMatchObject({ spectators: 0 });
  });

  test('a spectator who takes the empty seat keeps the connection, and plays on it', async ({
    newPlayer,
    openSocket,
  }) => {
    const creator = await newPlayer();
    const gameId = await createGame(creator, 'white', 'public');
    const ws = await openSocket(gameId, creator);
    const visitor = await newPlayer();
    const spectator = await watch(gameId, visitor);

    spectator.send({ type: 'join' });

    // The same connection becomes the player's: their colour, and the opponent's presence (sent
    // just before that state).
    expect(
      await spectator.next('game_state', (m) => m.role === 'player' && m.yourColor === 'black'),
    ).toMatchObject({ game: { status: 'active' } });
    expect(await spectator.seen('opponent_presence')).toMatchObject({ connected: true });
    await ws.move('e2e4', 1);
    await spectator.nextState((game) => game.moves.length === 1);
    await spectator.move('e7e5', 2);

    // The move made on the spectator's connection reached White: it was never closed.
    expect(await ws.nextState((game) => game.moves.length === 2)).toBeTruthy();
    spectator.close();
  });

  test('a private game: closed with 4403, nothing of the game sent', async ({ newPlayer }) => {
    const { gameId } = await playedGame(newPlayer, 'private');
    const visitor = await newPlayer();

    const socket = await GameSocket.connect(gameId, { cookie: await visitor.cookie() });

    expect((await socket.closed).code).toBe(CLOSE.GAME_PRIVATE);
    expect(socket.received.filter((m) => m.type === 'game_state')).toEqual([]);
  });

  test('one spectator over the limit: closed with 4430; the players never are', async ({
    newPlayer,
    openSocket,
  }) => {
    const limit = config.maxSpectatorsPerGame;
    // eslint-disable-next-line playwright/no-skipped-test -- only runs where the limit is known and low (CI)
    test.skip(limit === undefined, 'MAX_SPECTATORS_PER_GAME is not set for this run (CI sets 2)');
    const { gameId, white } = await playedGame(newPlayer, 'public');
    const watching: GameSocket[] = [];
    for (let i = 0; i < limit!; i++) watching.push(await watch(gameId, await newPlayer()));

    const oneMore = await GameSocket.connect(gameId, {
      cookie: await (await newPlayer()).cookie(),
    });
    // Offered watching like anyone; refused when they answer (backend #222).
    expect(await oneMore.nextOffer()).toEqual({ type: 'seat_taken' });
    oneMore.send({ type: 'watch' });

    expect((await oneMore.closed).code).toBe(CLOSE.SPECTATORS_FULL);
    // A player still gets in, and a watcher's place is free again once they leave.
    expect(await openSocket(gameId, white)).toBeTruthy();
    watching[0]!.close();
    await watching[0]!.closed;
    const later = await watch(gameId, await newPlayer());
    for (const socket of [...watching, later]) socket.close();
  });

  test('the waiting game is cancelled: spectators are closed with 4000', async ({ newPlayer }) => {
    const creator = await newPlayer();
    const gameId = await createGame(creator, 'white', 'public');
    const spectator = await watch(gameId, await newPlayer());

    expect((await creator.http.delete(`/games/${gameId}`)).status()).toBe(204);

    expect((await spectator.closed).code).toBe(CLOSE.GAME_ENDED);
  });

  test('a public game against the computer: the player’s hint never reaches a spectator', async ({
    newPlayer,
    openSocket,
  }) => {
    const { enabled } = await getJson<{ enabled: boolean }>(await newPlayer(), '/bots');
    // eslint-disable-next-line playwright/no-skipped-test -- locally, only where the backend has none (CI has them)
    test.skip(!enabled && !process.env.CI, 'This backend has no bot games');
    const player = await newPlayer();
    const started = await player.http.post('/games/bot', {
      data: { level: 1, color: 'white', visibility: 'public' },
    });
    expect(started.status(), await started.text()).toBe(201);
    const { gameId } = await body(started);
    const ws = await openSocket(gameId, player);
    const spectator = await watch(gameId, await newPlayer());

    ws.send({ type: 'request_hint' });
    await ws.next('hint');
    await ws.move('f2f3', 1);
    // The spectator has seen everything up to the move after the hint: still no hint.
    await spectator.nextState((game) => game.moves.length >= 1);

    expect(spectator.received.filter((m) => m.type === 'hint')).toEqual([]);
    spectator.close();
  });
});
