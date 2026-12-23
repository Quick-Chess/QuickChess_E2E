import { body, createGame, GameSocket } from '../../src/api-client.ts';
import { expect, test } from '../../src/api-fixtures.ts';

/**
 * The game WebSocket (/ws/games/<id>): who may connect, the opening messages, moves and their
 * refusals, presence, and log-out. Close codes: backend src/websocket/protocol.ts CLOSE_CODES.
 */

const CLOSE = {
  GAME_ENDED: 4000,
  AUTH_FAILED: 4401,
  NOT_A_PLAYER: 4403,
  NOT_FOUND: 4404,
  TOKEN_EXPIRED: 4409,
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

  test('someone else’s game: closed with 4403', async ({ game, newPlayer }) => {
    const { gameId } = await game();
    const stranger = await newPlayer();
    const socket = await GameSocket.connect(gameId, { cookie: await stranger.cookie() });
    expect((await socket.closed).code).toBe(CLOSE.NOT_A_PLAYER);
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
  ws.white.send({ type: 'move', from: 'e2', to: 'e4' });
  await ws.white.nextError('GAME_OVER');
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

test('rematch: not during the game; declined; then accepted: a new game, colours swapped, old connections closed', async ({
  game,
}) => {
  const { ws, white, black } = await game();
  ws.white.send({ type: 'offer_rematch' });
  await ws.white.nextError('GAME_NOT_FINISHED');
  await ws.white.move('e2e4', 1);
  ws.black.send({ type: 'resign' });
  await ws.white.nextState((g) => g.status === 'finished');

  ws.black.send({ type: 'accept_rematch' });
  await ws.black.nextError('NO_REMATCH_OFFER');
  ws.white.send({ type: 'offer_rematch' });
  await ws.black.nextState((g) => g.rematch.offeredBy === 'white');
  ws.white.send({ type: 'offer_rematch' });
  await ws.white.nextError('REMATCH_ALREADY_OFFERED');
  ws.black.send({ type: 'decline_rematch' });
  await ws.white.nextState((g) => g.rematch.declinedBy === 'black' && g.rematch.offeredBy === null);

  ws.black.send({ type: 'offer_rematch' });
  await ws.white.nextState((g) => g.rematch.offeredBy === 'black');
  ws.white.send({ type: 'accept_rematch' });
  const { rematch } = await ws.white.nextState((g) => g.rematch.nextGameId !== null);
  expect((await ws.white.closed).code).toBe(CLOSE.GAME_ENDED);
  expect((await ws.black.closed).code).toBe(CLOSE.GAME_ENDED);

  const next = await body(await white.http.get(`/games/${rematch.nextGameId}`));
  expect(next).toMatchObject({
    status: 'active',
    white: { name: black.account.username },
    black: { name: white.account.username },
  });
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

test('logging out closes the open game connection at once, and a new one is refused', async ({
  game,
}) => {
  // A sign-out is one of the two things that end a game connection mid-game (backend #163).
  const { gameId, white, ws } = await game();
  await ws.white.move('e2e4', 1);
  const cookie = await white.cookie();
  expect((await white.http.post('/auth/logout')).status()).toBe(204);
  expect(await ws.white.closed).toEqual({ code: CLOSE.TOKEN_EXPIRED, reason: 'Signed out' });
  const again = await GameSocket.connect(gameId, { cookie });
  expect(await again.closed).toEqual({ code: CLOSE.AUTH_FAILED, reason: 'Not logged in' });
});
