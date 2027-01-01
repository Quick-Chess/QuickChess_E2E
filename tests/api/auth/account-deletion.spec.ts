/**
 * Deleting an account (POST /api/auth/delete-user, backend #17) while a game is open (backend
 * #216, #217): refused while the user has a game or any game page open (playing, watching, or only
 * looking at the offer), and nothing is closed or ended for them. Once they leave, the same request
 * deletes the account.
 *
 * A refused deletion changes nothing, so those tests use the file's shared accounts; a test that
 * deletes one uses a brand-new account.
 */
import {
  createGame,
  expectError,
  newHttpClient,
  sessionCookieOnly,
  type ApiPlayer,
} from '#src/api/http.ts';
import { currentGameOf } from '#src/api/pool.ts';
import { GameSocket } from '#src/api/socket.ts';
import { expect, reusePlayers, test } from '#src/fixtures/api.ts';

const players = reusePlayers();

const DELETE = '/api/auth/delete-user';
const AUTH_FAILED = 4401;

const deleteAccount = (player: ApiPlayer) => player.http.post(DELETE, { data: {} });

/** A visitor who opened a private game's link and was offered the seat, nothing chosen yet. */
async function lookAtOffer(gameId: string, visitor: ApiPlayer) {
  const looking = await GameSocket.connect(gameId, { cookie: await visitor.cookie() });
  await looking.next('authenticated');
  await looking.nextOffer();
  return looking;
}

test('with a game waiting for an opponent → 409 GAME_IN_PROGRESS; the account and game stay', async () => {
  const [player] = await players.take(1);
  const gameId = await createGame(player, 'white', 'public');

  const refused = await deleteAccount(player);

  await expectError(refused, 409, 'GAME_IN_PROGRESS');
  expect(await refused.json()).toMatchObject({ details: { gameId, status: 'waiting' } });
  expect(await currentGameOf(player)).toMatchObject({ gameId, status: 'waiting' });
});

test('while watching a public game → 409 CONNECTED_TO_GAME, as a spectator', async ({
  liveGame,
}) => {
  const [white, black, watcher] = await players.take(3);
  const { gameId } = await liveGame(white, black, 'public');
  await GameSocket.watch(gameId, watcher);

  const refused = await deleteAccount(watcher);

  await expectError(refused, 409, 'CONNECTED_TO_GAME');
  expect(await refused.json()).toMatchObject({ details: { gameId, role: 'spectator' } });
});

test('a refused deletion closes nothing: the spectator still gets the next move', async ({
  liveGame,
}) => {
  const [white, black, watcher] = await players.take(3);
  const { gameId, ws } = await liveGame(white, black, 'public');
  const watching = await GameSocket.watch(gameId, watcher);
  await deleteAccount(watcher);

  await ws.white.move('e2e4', 1);

  expect(await watching.nextState((g) => g.moves.length === 1)).toMatchObject({
    moves: [{ san: 'e4' }],
  });
  expect((await watcher.http.get('/me')).status()).toBe(200);
});

test('with only the offer open (a game link, nothing chosen) → 409 CONNECTED_TO_GAME, as a visitor', async () => {
  const [creator, visitor] = await players.take(2);
  const gameId = await createGame(creator, 'white', 'private');
  await lookAtOffer(gameId, visitor);

  const refused = await deleteAccount(visitor);

  await expectError(refused, 409, 'CONNECTED_TO_GAME');
  expect(await refused.json()).toMatchObject({ details: { gameId, role: 'visitor' } });
});

test('after a refusal with the offer open, the visitor can still take the seat', async () => {
  const [creator, visitor] = await players.take(2);
  const gameId = await createGame(creator, 'white', 'private');
  const looking = await lookAtOffer(gameId, visitor);
  await deleteAccount(visitor);

  looking.send({ type: 'join' });

  expect(await looking.next('game_state', (m) => m.role === 'player')).toMatchObject({
    game: { status: 'active' },
  });
});

test('after leaving the game page, the same request deletes the account', async ({
  newPlayer,
  liveGame,
}) => {
  const [white, black] = await players.take(2);
  const { gameId } = await liveGame(white, black, 'public');
  const watcher = await newPlayer();
  const watching = await GameSocket.watch(gameId, watcher);
  await expectError(await deleteAccount(watcher), 409, 'CONNECTED_TO_GAME');

  watching.close();
  await watching.closed;

  // The server notes the close a moment after the client sees it.
  await expect.poll(async () => (await deleteAccount(watcher)).status()).toBe(200);
});

test('a deleted account’s session is gone: its cookie → 401', async ({ newPlayer }) => {
  const player = await newPlayer();
  // Only the session cookie: with the 5-minute cache cookie (qc.session_data) HTTP still passes
  // for a while after the deletion (backend auth.ts cookieCache; #215).
  const cookie = await sessionCookieOnly(player.http);

  expect((await deleteAccount(player)).status()).toBe(200);

  const http = await newHttpClient();
  expect((await http.get('/me', { headers: { Cookie: cookie } })).status()).toBe(401);
  await http.dispose();
});

test('a deleted account’s cookies are refused on the game WebSocket: 4401', async ({
  newPlayer,
}) => {
  const [creator] = await players.take(1);
  const gameId = await createGame(creator, 'white', 'public');
  const player = await newPlayer();
  const cookies = await player.cookie();

  expect((await deleteAccount(player)).status()).toBe(200);

  const again = await GameSocket.connect(gameId, { cookie: cookies });
  expect((await again.closed).code).toBe(AUTH_FAILED);
});

test('a deleted account’s profile → 404 PLAYER_NOT_FOUND', async ({ newPlayer }) => {
  const [viewer] = await players.take(1);
  const player = await newPlayer();

  expect((await deleteAccount(player)).status()).toBe(200);

  await expectError(
    await viewer.http.get(`/players/${player.account.username}`),
    404,
    'PLAYER_NOT_FOUND',
  );
});
