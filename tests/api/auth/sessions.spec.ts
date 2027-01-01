/**
 * One device per account (backend #131, PR #163): signing in on a new device ends the account's
 * other sessions. The session is checked only when a game connection opens (backend #220): the old
 * device plays on until the new device opens the game, which takes it over (4410); reconnecting
 * the old device is refused, saying why (4409).
 *
 * The account that signs in again is brand-new in each test (its old session ends); its opponent is
 * the file's shared account.
 */
import { errorCodeOf } from '#src/api/setup.ts';
import { newHttpClient, sessionCookieOnly, signInPlayer, type ApiPlayer } from '#src/api/http.ts';
import { GameSocket } from '#src/api/socket.ts';
import { expect, reusePlayers, test } from '#src/fixtures/api.ts';

const players = reusePlayers();

const SIGNED_IN_ELSEWHERE = { code: 4409, reason: 'Signed in on another device' };
const OPENED_ELSEWHERE = { code: 4410, reason: 'Game opened on another device' };

const newDevices: ApiPlayer[] = [];

test.afterEach(async () => {
  for (const device of newDevices.splice(0)) await device.http.dispose();
});

/** The same account signed in on a new device. */
async function signInElsewhere(player: ApiPlayer): Promise<ApiPlayer> {
  const device = await signInPlayer(player.account);
  newDevices.push(device);
  return device;
}

test('the old device’s next request → 401 SIGNED_IN_ELSEWHERE, with why', async ({ newPlayer }) => {
  const oldDevice = await newPlayer();
  const oldCookie = await sessionCookieOnly(oldDevice.http);

  const newDevice = await signInElsewhere(oldDevice);

  expect((await newDevice.http.get('/me')).status()).toBe(200);
  const http = await newHttpClient();
  const old = await http.get('/me', { headers: { Cookie: oldCookie } });
  expect(old.status()).toBe(401);
  expect(await errorCodeOf(old)).toBe('SIGNED_IN_ELSEWHERE');
  expect(await old.json()).toMatchObject({ error: { message: 'Signed in on another device' } });
  await http.dispose();
});

test('mid-game, the old device’s connection stays open and still plays', async ({
  newPlayer,
  liveGame,
}) => {
  const [opponent] = await players.take(1);
  const { white, ws } = await liveGame(await newPlayer(), opponent);

  await signInElsewhere(white);

  await ws.white.move('e2e4', 1);
  expect(await ws.black.nextState((g) => g.moves.length === 1)).toMatchObject({ turn: 'black' });
});

test('the new device opening the game takes it over: the old one gets 4410, the new one the game', async ({
  newPlayer,
  liveGame,
}) => {
  const [opponent] = await players.take(1);
  const { gameId, white, ws } = await liveGame(await newPlayer(), opponent);
  await ws.white.move('e2e4', 1);
  await ws.black.move('e7e5', 2);
  const newDevice = await signInElsewhere(white);

  const resumed = await GameSocket.join(gameId, newDevice);

  expect(await ws.white.closed).toEqual(OPENED_ELSEWHERE);
  expect(resumed.received.find((m) => m.type === 'game_state')).toMatchObject({
    yourColor: 'white',
    game: { status: 'active', turn: 'white', moves: [{ san: 'e4' }, { san: 'e5' }] },
  });
});

test('the opponent never sees the player away during the switch, and gets the new device’s moves', async ({
  newPlayer,
  liveGame,
}) => {
  const [opponent] = await players.take(1);
  const { gameId, white, ws } = await liveGame(await newPlayer(), opponent);
  const newDevice = await signInElsewhere(white);
  const resumed = await GameSocket.join(gameId, newDevice);

  await resumed.move('e2e4', 1);

  expect(await ws.black.nextState((g) => g.moves.length === 1)).toMatchObject({
    turn: 'black',
    disconnectMsLeft: { white: null },
  });
  expect(ws.black.received.filter((m) => m.type === 'opponent_presence' && !m.connected)).toEqual(
    [],
  );
});

test('the old device reconnecting → closed with 4409 Signed in on another device', async ({
  newPlayer,
  liveGame,
}) => {
  const [opponent] = await players.take(1);
  const { gameId, white } = await liveGame(await newPlayer(), opponent);
  const oldCookie = await white.cookie();
  await signInElsewhere(white);

  const again = await GameSocket.connect(gameId, { cookie: oldCookie });

  expect(await again.closed).toEqual(SIGNED_IN_ELSEWHERE);
});

test('one account’s sign-in leaves the other player’s session and connection alone', async ({
  newPlayer,
  liveGame,
}) => {
  const [opponent] = await players.take(1);
  const { white, ws } = await liveGame(await newPlayer(), opponent);

  await signInElsewhere(white);

  expect((await opponent.http.get('/me')).status()).toBe(200);
  // Not Black's turn: refused, and the connection stays open.
  await ws.black.move('e7e5');
  await ws.black.nextError('NOT_YOUR_TURN');
});
