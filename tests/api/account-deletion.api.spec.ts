import {
  body,
  createGame,
  expectError,
  GameSocket,
  getJson,
  newHttpClient,
  sessionCookieOnly,
  type ApiPlayer,
} from '../../src/api-client.ts';
import { expect, test } from '../../src/api-fixtures.ts';

/**
 * Deleting an account (backend #17) while a game is open (backend #216, #217): refused while the
 * user has a game, or any game page open (playing, watching, or only looking at the offer), and
 * nothing is closed or ended for it. Once they leave, the same request deletes the account.
 * Every player here is a throwaway account, so deleting one touches no other test.
 */

const DELETE = '/api/auth/delete-user';
const AUTH_FAILED = 4401;

const sockets: GameSocket[] = [];
const keep = (socket: GameSocket) => (sockets.push(socket), socket);

test.afterEach(() => {
  for (const socket of sockets.splice(0)) socket.close();
});

/** A public game being played: White created it, Black took the seat; both connected. */
async function publicGame(newPlayer: () => Promise<ApiPlayer>) {
  const [white, black] = [await newPlayer(), await newPlayer()];
  const gameId = await createGame(white, 'white', 'public');
  const whiteSocket = keep(await GameSocket.join(gameId, white));
  keep(await GameSocket.takeSeat(gameId, black));
  await whiteSocket.nextState((g) => g.status === 'active');
  return { gameId, whiteSocket };
}

const deleteAccount = (player: ApiPlayer) => player.http.post(DELETE, { data: {} });

test('a game waiting for an opponent → 409 GAME_IN_PROGRESS; the account and the game stay', async ({
  newPlayer,
}) => {
  const player = await newPlayer();
  const gameId = await createGame(player, 'white', 'public');

  const refused = await deleteAccount(player);

  await expectError(refused, 409, 'GAME_IN_PROGRESS');
  expect(await body(refused)).toMatchObject({ details: { gameId, status: 'waiting' } });
  expect(await getJson(player, '/me/game')).toMatchObject({ gameId, status: 'waiting' });
});

test('watching a public game → 409 CONNECTED_TO_GAME (spectator); the watching goes on', async ({
  newPlayer,
}) => {
  const { gameId, whiteSocket } = await publicGame(newPlayer);
  const watcher = await newPlayer();
  const watching = keep(await GameSocket.watch(gameId, watcher));

  const refused = await deleteAccount(watcher);

  await expectError(refused, 409, 'CONNECTED_TO_GAME');
  expect(await body(refused)).toMatchObject({ details: { gameId, role: 'spectator' } });
  // Nothing was closed: the next move still reaches the spectator.
  await whiteSocket.move('e2e4', 1);
  expect(await watching.nextState((g) => g.moves.length === 1)).toMatchObject({
    moves: [{ san: 'e4' }],
  });
  expect((await watcher.http.get('/me')).status()).toBe(200);
});

test('a game link open, nothing chosen yet (the offer) → 409 CONNECTED_TO_GAME (visitor)', async ({
  newPlayer,
}) => {
  const creator = await newPlayer();
  const gameId = await createGame(creator, 'white', 'private');
  const visitor = await newPlayer();
  const looking = keep(await GameSocket.connect(gameId, { cookie: await visitor.cookie() }));
  await looking.next('authenticated');
  await looking.nextOffer();

  const refused = await deleteAccount(visitor);

  await expectError(refused, 409, 'CONNECTED_TO_GAME');
  expect(await body(refused)).toMatchObject({ details: { gameId, role: 'visitor' } });
  // Still offered the seat: the connection is open, and taking the seat works.
  looking.send({ type: 'join' });
  expect(await looking.next('game_state', (m) => m.role === 'player')).toMatchObject({
    game: { status: 'active' },
  });
});

test('after leaving the game page the same request deletes it; the old cookie is refused on HTTP and the socket', async ({
  newPlayer,
}) => {
  const { gameId } = await publicGame(newPlayer);
  const watcher = await newPlayer();
  const watching = await GameSocket.watch(gameId, watcher);
  // Only the session cookie: with the 5-minute cache cookie (qc.session_data) HTTP still passes
  // for a while after the deletion (backend auth.ts cookieCache; #215). The socket never uses it.
  const cookie = await sessionCookieOnly(watcher.http);
  const withCache = await watcher.cookie();
  await expectError(await deleteAccount(watcher), 409, 'CONNECTED_TO_GAME');

  watching.close();
  await watching.closed;
  // The server notes the close a moment after the client sees it.
  await expect.poll(async () => (await deleteAccount(watcher)).status()).toBe(200);

  const http = await newHttpClient();
  try {
    expect((await http.get('/me', { headers: { Cookie: cookie } })).status()).toBe(401);
  } finally {
    await http.dispose();
  }
  const again = keep(await GameSocket.connect(gameId, { cookie: withCache }));
  expect((await again.closed).code).toBe(AUTH_FAILED);
});
