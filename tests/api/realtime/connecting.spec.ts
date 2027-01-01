/**
 * Connecting to the game WebSocket (/ws/games/<id>): who may, the opening messages, and the
 * session, which is checked only when a connection opens (backend #220). Close codes: backend
 * docs/websocket.md.
 */
import { createGame } from '#src/api/http.ts';
import { GameSocket } from '#src/api/socket.ts';
import { expect, reusePlayers, test } from '#src/fixtures/api.ts';

const players = reusePlayers();

const CLOSE = { AUTH_FAILED: 4401, GAME_PRIVATE: 4403, NOT_FOUND: 4404 };

test('no session → closed with 4401', async () => {
  const [player] = await players.take(1);
  const gameId = await createGame(player);

  const socket = await GameSocket.connect(gameId);

  expect((await socket.closed).code).toBe(CLOSE.AUTH_FAILED);
});

test('a game that doesn’t exist → closed with 4404', async () => {
  const [player] = await players.take(1);

  const socket = await GameSocket.connect('Zxcvbnmz', { cookie: await player.cookie() });

  expect((await socket.closed).code).toBe(CLOSE.NOT_FOUND);
});

test('someone else’s private game being played → closed with 4403, nothing of the game sent', async ({
  liveGame,
}) => {
  const [white, black, stranger] = await players.take(3);
  const { gameId } = await liveGame(white, black, 'private');

  const socket = await GameSocket.connect(gameId, { cookie: await stranger.cookie() });

  expect((await socket.closed).code).toBe(CLOSE.GAME_PRIVATE);
  expect(socket.received.filter((m) => m.type === 'game_state')).toEqual([]);
});

test('a page on another site → the upgrade itself is refused, nothing received', async () => {
  const [player] = await players.take(1);
  const gameId = await createGame(player);

  const socket = await GameSocket.connect(gameId, {
    cookie: await player.cookie(),
    origin: 'https://evil.example',
  });

  expect((await socket.closed).code).toBe(1006); // never opened
  expect(socket.received).toEqual([]);
});

test('on connecting: authenticated, the game with your colour, and the opponent’s presence', async () => {
  const [white] = await players.take(1);
  const gameId = await createGame(white, 'white');

  const ws = await GameSocket.connect(gameId, { cookie: await white.cookie() });

  expect(await ws.next('authenticated')).toMatchObject({
    player: { name: white.account.username },
  });
  expect(await ws.next('game_state')).toMatchObject({
    yourColor: 'white',
    game: { gameId, status: 'waiting' },
  });
  expect(await ws.next('opponent_presence')).toMatchObject({ connected: false });
});

test('a move before anyone joined → GAME_NOT_ACTIVE', async ({ openSocket }) => {
  const [white] = await players.take(1);
  const gameId = await createGame(white, 'white');
  const ws = await openSocket(gameId, white);

  ws.send({ type: 'move', from: 'e2', to: 'e4' });

  await ws.nextError('GAME_NOT_ACTIVE');
});

test('the opponent arriving: presence, then the active game with the first-move clock', async ({
  openSocket,
  takeSeat,
}) => {
  const [white, black] = await players.take(2);
  const gameId = await createGame(white, 'white');
  const ws = await openSocket(gameId, white);

  await takeSeat(gameId, black);

  await ws.seen('opponent_presence', (m) => m.connected);
  expect(await ws.nextState((game) => game.status === 'active')).toMatchObject({
    black: { name: black.account.username },
    turn: 'white',
    firstMoveMsLeft: expect.any(Number),
  });
});

test('after signing out, the open connection plays on', async ({ newPlayer, liveGame }) => {
  const [opponent] = await players.take(1);
  const { white, ws } = await liveGame(await newPlayer(), opponent);

  expect((await white.http.post('/api/auth/sign-out')).status()).toBe(200);

  expect(await ws.white.move('e2e4', 1)).toMatchObject({ status: 'active' });
});

test('after signing out, a new connection → closed with 4401 Not logged in', async ({
  newPlayer,
  liveGame,
}) => {
  const [opponent] = await players.take(1);
  const { gameId, white } = await liveGame(await newPlayer(), opponent);
  const cookie = await white.cookie();
  await white.http.post('/api/auth/sign-out');

  const again = await GameSocket.connect(gameId, { cookie });

  expect(await again.closed).toEqual({ code: CLOSE.AUTH_FAILED, reason: 'Not logged in' });
});
