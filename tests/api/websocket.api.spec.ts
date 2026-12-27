import { createGame, expectError, GameSocket } from '../../src/api-client.ts';
import { expect, test } from '../../src/api-fixtures.ts';

/**
 * The game WebSocket (/ws/games/<id>): who may connect, the opening messages, moves and their
 * refusals, presence, and log-out. Close codes: backend src/websocket/protocol.ts CLOSE_CODES.
 */

const CLOSE = {
  AUTH_FAILED: 4401,
  NOT_FOUND: 4404,
  /** Backend #201: a private game, to someone who isn't one of its players. */
  GAME_PRIVATE: 4403,
  SESSION_ENDED: 4409,
  /** Backend #220: the same player opened the game on another connection, which has it now. */
  GAME_OPENED_ELSEWHERE: 4410,
  GAME_ENDED: 4000,
};

test.describe('connections that are refused', () => {
  test('no session: closed with 4401', async ({ newPlayer }) => {
    const player = await newPlayer();
    const gameId = await createGame(player);
    const socket = await GameSocket.connect(gameId);
    expect((await socket.closed).code).toBe(CLOSE.AUTH_FAILED);
  });

  test('a game that doesn’t exist: closed with 4404', async ({ newPlayer }) => {
    const player = await newPlayer();
    const socket = await GameSocket.connect('Zxcvbnmz', { cookie: await player.cookie() });
    expect((await socket.closed).code).toBe(CLOSE.NOT_FOUND);
  });

  // 4404, the same code as for no such game (backend #188); 4403 GAME_PRIVATE once backend #201
  // (public games) is merged. The follow-up keeps only 4403 (#57, #59).
  test('someone else’s private game: closed, nothing of the game sent', async ({
    game,
    newPlayer,
  }) => {
    const { gameId } = await game();
    const stranger = await newPlayer();
    const socket = await GameSocket.connect(gameId, { cookie: await stranger.cookie() });
    expect([CLOSE.NOT_FOUND, CLOSE.GAME_PRIVATE]).toContain((await socket.closed).code);
    expect(socket.received.filter((m) => m.type === 'game_state')).toEqual([]);
  });

  test('a page on another site: the upgrade itself is refused', async ({ newPlayer }) => {
    const player = await newPlayer();
    const gameId = await createGame(player);
    const socket = await GameSocket.connect(gameId, {
      cookie: await player.cookie(),
      origin: 'https://evil.example',
    });
    expect((await socket.closed).code).toBe(1006); // never opened
    expect(socket.received).toEqual([]);
  });
});

test('on connecting: authenticated, the game state with your colour, and the opponent’s presence', async ({
  newPlayer,
}) => {
  const [white, black] = [await newPlayer(), await newPlayer()];
  const gameId = await createGame(white);
  const ws = await GameSocket.connect(gameId, { cookie: await white.cookie() });
  expect(await ws.next('authenticated')).toMatchObject({
    player: { name: white.account.username },
  });
  expect(await ws.next('game_state')).toMatchObject({
    yourColor: 'white',
    game: { gameId, status: 'waiting' },
  });
  expect(await ws.next('opponent_presence')).toMatchObject({ connected: false });

  // A move before anyone joined is refused.
  ws.send({ type: 'move', from: 'e2', to: 'e4' });
  await ws.nextError('GAME_NOT_ACTIVE');

  // Black joins and connects: White sees the game start and Black arrive.
  await black.http.post(`/games/${gameId}/join`);
  expect(await ws.nextState((game) => game.status === 'active')).toMatchObject({
    black: { name: black.account.username },
    turn: 'white',
    firstMoveMsLeft: expect.any(Number),
  });
  const bws = await GameSocket.join(gameId, black);
  await ws.next('opponent_presence', (m) => m.connected);
  ws.close();
  bws.close();
});

test('moves reach both players; illegal moves, the wrong turn and bad messages are refused', async ({
  game,
}) => {
  const { ws } = await game();
  const afterE4 = await ws.white.move('e2e4', 1);
  expect(afterE4).toMatchObject({
    turn: 'black',
    moves: [{ color: 'white', from: 'e2', to: 'e4', san: 'e4' }],
  });
  expect(await ws.black.nextState((g) => g.moves.length === 1)).toMatchObject({ turn: 'black' });

  ws.black.send({ type: 'move', from: 'e7', to: 'e4' }); // a pawn can't move like that
  await ws.black.nextError('ILLEGAL_MOVE');
  ws.white.send({ type: 'move', from: 'd2', to: 'd4' }); // Black's turn
  await ws.white.nextError('NOT_YOUR_TURN');
  ws.white.send({ type: 'dance' });
  await ws.white.nextError('INVALID_MESSAGE');
  ws.white.send({ type: 'move', from: 'z9', to: 'e4' });
  await ws.white.nextError('INVALID_MESSAGE');

  // Nothing changed: Black plays on.
  expect(await ws.black.move('e7e5', 2)).toMatchObject({ turn: 'white' });
});

test("a full game: Fool's mate ends in checkmate for both players", async ({ game }) => {
  const { ws } = await game();
  await ws.white.move('f2f3', 1);
  await ws.black.move('e7e5', 2);
  await ws.white.move('g2g4', 3);
  await ws.black.move('d8h4');
  for (const socket of [ws.white, ws.black]) {
    expect(await socket.nextState((g) => g.status === 'finished')).toMatchObject({
      result: { winner: 'black', reason: 'checkmate' },
      moves: [{ san: 'f3' }, { san: 'e5' }, { san: 'g4' }, { san: 'Qh4#' }],
    });
  }
  // A move after the end (backend #177): the connection closes with 4000 right after the
  // result; a move that arrives just before the close gets GAME_NOT_FOUND.
  ws.white.send({ type: 'move', from: 'e2', to: 'e4' });
  const error = await ws.white.nextError().catch(() => undefined); // undefined: closed first
  expect([undefined, 'GAME_NOT_FOUND']).toContain(error?.code);
  expect((await ws.white.closed).code).toBe(CLOSE.GAME_ENDED);
});

test('resigning ends the game: the opponent wins', async ({ game }) => {
  const { ws } = await game();
  await ws.white.move('e2e4', 1);
  ws.black.send({ type: 'resign' });
  for (const socket of [ws.white, ws.black]) {
    expect(await socket.nextState((g) => g.status === 'finished')).toMatchObject({
      result: { winner: 'white', reason: 'resignation' },
    });
  }
});

// Backend #177, #221: a finished game is saved, the players are told, then it leaves server memory;
// it is read only from Past games.
test('the end of a game: the result, the save status, then 4000; the game is no longer live', async ({
  game,
}) => {
  const { gameId, white, ws } = await game();
  await ws.white.move('e2e4', 1);
  ws.black.send({ type: 'resign' });
  for (const socket of [ws.white, ws.black]) {
    await socket.nextState((g) => g.status === 'finished');
    expect(await socket.next('game_saved')).toEqual({ type: 'game_saved', saved: true });
    expect(await socket.closed).toEqual({ code: CLOSE.GAME_ENDED, reason: 'Game ended' });
    // The save status was the last message: nothing after it.
    expect(socket.received.at(-1)).toEqual({ type: 'game_saved', saved: true });
  }

  // A new connection (a second tab, a reload) is refused like an unknown game, with no state.
  const late = await GameSocket.connect(gameId, { cookie: await white.cookie() });
  expect(await late.closed).toEqual({ code: CLOSE.NOT_FOUND, reason: 'Game not found' });
  expect(late.received).toEqual([]);
  await expectError(await white.http.get(`/games/${gameId}`), 404, 'GAME_NOT_FOUND');
});

test('there is no rematch: the rematch messages are refused as invalid', async ({ game }) => {
  const { ws } = await game();
  for (const type of ['offer_rematch', 'accept_rematch', 'decline_rematch']) {
    ws.white.send({ type });
    await ws.white.nextError('INVALID_MESSAGE');
  }
  // Nothing changed: the game goes on.
  expect(await ws.white.move('e2e4', 1)).toMatchObject({ status: 'active' });
});

test('draws: not before the first move; offer, decline, offer again, accept', async ({ game }) => {
  const { ws } = await game();
  ws.white.send({ type: 'offer_draw' });
  await ws.white.nextError('DRAW_TOO_EARLY');
  ws.black.send({ type: 'accept_draw' });
  await ws.black.nextError('NO_DRAW_OFFER');

  await ws.white.move('e2e4', 1);
  await ws.black.move('e7e5', 2);
  ws.white.send({ type: 'offer_draw' });
  expect(await ws.black.nextState((g) => g.drawOffer === 'white')).toMatchObject({
    status: 'active',
  });
  ws.white.send({ type: 'offer_draw' });
  await ws.white.nextError('DRAW_ALREADY_OFFERED');
  ws.black.send({ type: 'decline_draw' });
  await ws.white.nextState((g) => g.drawOffer === null);

  ws.white.send({ type: 'offer_draw' });
  await ws.black.nextState((g) => g.drawOffer === 'white');
  ws.black.send({ type: 'accept_draw' });
  for (const socket of [ws.white, ws.black]) {
    expect(await socket.nextState((g) => g.status === 'finished')).toMatchObject({
      result: { winner: null, reason: 'draw_agreed' },
    });
  }
});

test('presence: the opponent leaving and coming back is announced, with the time left to return', async ({
  game,
}) => {
  const { gameId, black, ws } = await game();
  await ws.white.move('e2e4', 1);
  ws.black.close();
  await ws.white.next('opponent_presence', (m) => !m.connected);
  const away = await ws.white.nextState((g) => g.disconnectMsLeft.black !== null);
  expect(away.disconnectMsLeft.black).toBeGreaterThan(50_000);
  expect(away.disconnectMsLeft.black).toBeLessThanOrEqual(60_000);

  const back = await GameSocket.join(gameId, black);
  await ws.white.next('opponent_presence', (m) => m.connected);
  await ws.white.nextState((g) => g.disconnectMsLeft.black === null);
  expect(await back.move('e7e5', 2)).toMatchObject({ status: 'active' });
  back.close();
});

test('logging out leaves the open game connection playing; a new one is refused', async ({
  game,
}) => {
  // The session is checked only when a connection opens (backend #220).
  const { gameId, white, ws } = await game();
  await ws.white.move('e2e4', 1);
  const cookie = await white.cookie();
  expect((await white.http.post('/api/auth/sign-out')).status()).toBe(200);
  await ws.black.move('e7e5', 2);
  expect(await ws.white.move('g1f3', 3)).toMatchObject({ status: 'active' });
  const again = await GameSocket.connect(gameId, { cookie });
  expect(await again.closed).toEqual({ code: CLOSE.AUTH_FAILED, reason: 'Not logged in' });
});

test('the same game opened again (another tab or device) takes it over: the old one gets 4410', async ({
  game,
}) => {
  const { gameId, white, ws } = await game();
  await ws.white.move('e2e4', 1);

  const second = await GameSocket.join(gameId, white);

  expect(await ws.white.closed).toEqual({
    code: CLOSE.GAME_OPENED_ELSEWHERE,
    reason: 'Game opened on another device',
  });
  // White was never away: Black sees no presence change, and the new connection plays on.
  await ws.black.move('e7e5', 2);
  expect(await second.move('g1f3', 3)).toMatchObject({ disconnectMsLeft: { white: null } });
  expect(ws.black.received.filter((m) => m.type === 'opponent_presence' && !m.connected)).toEqual(
    [],
  );
  second.close();
});

test("presence (backend #220): both players' presence, on connecting and when a player leaves", async ({
  game,
}) => {
  const { ws } = await game();
  expect(await ws.white.seen('presence', (m) => m.white && m.black)).toBeTruthy();

  ws.black.close();

  expect(await ws.white.seen('presence', (m) => m.white && !m.black)).toBeTruthy();
});
