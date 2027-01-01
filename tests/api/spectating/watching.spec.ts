/**
 * Watching on the game WebSocket (backend #201, #222, #243): a visitor to a public game is offered
 * the seat or watching; a spectator gets every move and both players' presence, and can do
 * nothing in the game. Close codes: backend docs/websocket.md.
 */
import { botGamesOn, startBotGame } from '#src/api/bots.ts';
import { createGame, expectJson } from '#src/api/http.ts';
import { visitorPreviewSchema } from '#src/api/schemas.ts';
import { GameSocket } from '#src/api/socket.ts';
import { config } from '#src/config/env.ts';
import { expect, reusePlayers, test } from '#src/fixtures/api.ts';

const players = reusePlayers();

const CLOSE = { GAME_ENDED: 4000, SPECTATORS_FULL: 4430 };

test('two visitors take the one empty seat at once: one plays, the other is told seat_taken', async () => {
  const [creator, first, second] = await players.take(3);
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
  // The one who lost keeps the connection and watches on it.
  const loser = visitors[outcomes.indexOf('seat_taken')]!;
  loser.send({ type: 'watch' });
  expect(await loser.next('game_state')).toMatchObject({
    role: 'spectator',
    game: { status: 'active' },
  });
});

test("'watch' on a private game → GAME_PRIVATE, nothing of the game sent", async () => {
  const [creator, visitor] = await players.take(2);
  const gameId = await createGame(creator, 'white', 'private');
  const socket = await GameSocket.connect(gameId, { cookie: await visitor.cookie() });
  expect(await socket.nextOffer()).toEqual({ type: 'seat_available', canWatch: false });

  socket.send({ type: 'watch' });

  await socket.nextError('GAME_PRIVATE');
  expect(socket.received.filter((m) => m.type === 'game_state')).toEqual([]);
});

test('everyone hears how many watch: the spectator and the players', async ({ liveGame }) => {
  const [white, black, watcher] = await players.take(3);
  const { gameId, ws } = await liveGame(white, black, 'public');

  const spectator = await GameSocket.watch(gameId, watcher);

  expect(await spectator.seen('spectators', (m) => m.count === 1)).toBeTruthy();
  expect(await ws.white.seen('spectators', (m) => m.count === 1)).toBeTruthy();
});

test('a spectator gets every move', async ({ liveGame }) => {
  const [white, black, watcher] = await players.take(3);
  const { gameId, ws } = await liveGame(white, black, 'public');
  const spectator = await GameSocket.watch(gameId, watcher);

  await ws.white.move('e2e4', 1);
  expect(await spectator.nextState((game) => game.moves.length === 1)).toMatchObject({
    turn: 'black',
    spectators: 1,
  });
  await ws.black.move('e7e5', 2);

  await spectator.nextState((game) => game.moves.length === 2);
});

test('a spectator hears both players’ presence, never opponent_presence', async ({ liveGame }) => {
  const [white, black, watcher] = await players.take(3);
  const { gameId, ws } = await liveGame(white, black, 'public');
  const spectator = await GameSocket.watch(gameId, watcher);
  expect(await spectator.seen('presence', (m) => m.white && m.black)).toBeTruthy();

  ws.black.close();

  expect(await spectator.seen('presence', (m) => m.white && !m.black)).toBeTruthy();
  expect(spectator.received.filter((m) => m.type === 'opponent_presence')).toEqual([]);
});

for (const message of [
  { type: 'move', from: 'e2', to: 'e4' },
  { type: 'resign' },
  { type: 'offer_draw' },
]) {
  test(`a spectator’s ${message.type} → NOT_A_PLAYER`, async ({ liveGame }) => {
    const [white, black, watcher] = await players.take(3);
    const { gameId } = await liveGame(white, black, 'public');
    const spectator = await GameSocket.watch(gameId, watcher);

    spectator.send(message);

    await spectator.nextError('NOT_A_PLAYER');
  });
}

test('after a refused action the spectator stays connected and the game is untouched', async ({
  liveGame,
}) => {
  const [white, black, watcher] = await players.take(3);
  const { gameId, ws } = await liveGame(white, black, 'public');
  const spectator = await GameSocket.watch(gameId, watcher);
  spectator.send({ type: 'resign' });
  await spectator.nextError('NOT_A_PLAYER');

  await ws.white.move('d2d4', 1);

  expect(await spectator.nextState((game) => game.moves.length === 1)).toMatchObject({
    status: 'active',
    moves: [expect.objectContaining({ san: 'd4' })],
  });
});

test("a player's 'watch' → ALREADY_A_PLAYER; still the player, nobody counted", async ({
  liveGame,
}) => {
  const [white, black] = await players.take(2);
  const { ws } = await liveGame(white, black, 'public');

  ws.white.send({ type: 'watch' });

  await ws.white.nextError('ALREADY_A_PLAYER');
  expect(await ws.white.move('e2e4', 1)).toMatchObject({ spectators: 0 });
});

test('a spectator’s join → NOT_A_PLAYER; the seat stays empty (backend #243)', async ({
  openSocket,
}) => {
  const [creator, watcher, visitor] = await players.take(3);
  const gameId = await createGame(creator, 'white', 'public');
  await openSocket(gameId, creator);
  const spectator = await GameSocket.watch(gameId, watcher);

  spectator.send({ type: 'join' });

  await spectator.nextError('NOT_A_PLAYER');
  expect(
    await expectJson(await visitor.http.get(`/games/${gameId}`), 200, visitorPreviewSchema),
  ).toMatchObject({ role: 'visitor', status: 'waiting', canJoin: true });
});

test('one spectator over the limit → closed with 4430 after answering watch', async ({
  liveGame,
}) => {
  const limit = config.maxSpectatorsPerGame;
  // eslint-disable-next-line playwright/no-skipped-test -- only where the limit is known and low (CI sets 2)
  test.skip(limit === undefined, 'MAX_SPECTATORS_PER_GAME is not set for this run (CI sets 2)');
  const [white, black] = await players.take(2);
  // The pool hands out the same accounts in order: these come after White and Black.
  const watchers = (await players.take(3 + limit!)).slice(2);
  const { gameId } = await liveGame(white, black, 'public');
  for (const watcher of watchers.slice(0, limit)) await GameSocket.watch(gameId, watcher);

  const oneMore = await GameSocket.connect(gameId, { cookie: await watchers.at(-1)!.cookie() });
  expect(await oneMore.nextOffer()).toEqual({ type: 'seat_taken' });
  oneMore.send({ type: 'watch' });

  expect((await oneMore.closed).code).toBe(CLOSE.SPECTATORS_FULL);
});

test('at the spectator limit a player still gets in, and a place frees when a watcher leaves', async ({
  liveGame,
}) => {
  const limit = config.maxSpectatorsPerGame;
  // eslint-disable-next-line playwright/no-skipped-test -- only where the limit is known and low (CI sets 2)
  test.skip(limit === undefined, 'MAX_SPECTATORS_PER_GAME is not set for this run (CI sets 2)');
  const [white, black] = await players.take(2);
  // The pool hands out the same accounts in order: these come after White and Black.
  const watchers = (await players.take(3 + limit!)).slice(2);
  const { gameId } = await liveGame(white, black, 'public');
  const watching: GameSocket[] = [];
  for (const watcher of watchers.slice(0, limit)) {
    watching.push(await GameSocket.watch(gameId, watcher));
  }

  expect(await GameSocket.join(gameId, white)).toBeTruthy();
  watching[0]!.close();
  await watching[0]!.closed;

  expect(await GameSocket.watch(gameId, watchers.at(-1)!)).toBeTruthy();
});

test('a cancelled waiting game closes its spectators with 4000', async () => {
  const [creator, watcher] = await players.take(2);
  const gameId = await createGame(creator, 'white', 'public');
  const spectator = await GameSocket.watch(gameId, watcher);

  expect((await creator.http.delete(`/games/${gameId}`)).status()).toBe(204);

  expect((await spectator.closed).code).toBe(CLOSE.GAME_ENDED);
});

test('a public game against the computer: the player’s hint never reaches a spectator', async ({
  openSocket,
}) => {
  const [player, watcher] = await players.take(2);
  // eslint-disable-next-line playwright/no-skipped-test -- locally, only where the backend has none (CI has them)
  test.skip(!(await botGamesOn(player)), 'This backend has no bot games');
  const { gameId } = await startBotGame(player, { level: 1, color: 'white', visibility: 'public' });
  const ws = await openSocket(gameId, player);
  const spectator = await GameSocket.watch(gameId, watcher);

  ws.send({ type: 'request_hint' });
  await ws.next('hint');
  await ws.move('f2f3', 1);
  // Everything up to the move after the hint has reached the spectator.
  await spectator.nextState((game) => game.moves.length >= 1);

  expect(spectator.received.filter((m) => m.type === 'hint')).toEqual([]);
});
