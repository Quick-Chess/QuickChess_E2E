import { errorCodeOf } from '../../src/api.ts';
import {
  GameSocket,
  newHttpClient,
  sessionCookieOnly,
  signInPlayer,
} from '../../src/api-client.ts';
import { expect, test } from '../../src/api-fixtures.ts';

/**
 * One device per account (backend #131, PR #163): signing in on a new device ends the account's
 * other sessions. The session is checked only when a game connection opens (backend #220): the old
 * device keeps playing until the new device opens the game, which takes it over (4410). Reconnecting
 * the old device is refused, saying why (4409).
 */

const SIGNED_IN_ELSEWHERE = { code: 4409, reason: 'Signed in on another device' };
const OPENED_ELSEWHERE = { code: 4410, reason: 'Game opened on another device' };

test('a sign-in on a new device ends the old session: 401 SIGNED_IN_ELSEWHERE', async ({
  newPlayer,
}) => {
  const oldDevice = await newPlayer();
  const oldCookie = await sessionCookieOnly(oldDevice.http);

  const newDevice = await signInPlayer(oldDevice.account);

  expect((await newDevice.http.get('/me')).status()).toBe(200);
  const http = await newHttpClient();
  const old = await http.get('/me', { headers: { Cookie: oldCookie } });
  expect(old.status()).toBe(401);
  expect(await errorCodeOf(old)).toBe('SIGNED_IN_ELSEWHERE');
  expect(await old.json()).toMatchObject({ error: { message: 'Signed in on another device' } });
  await http.dispose();
  await newDevice.http.dispose();
});

test('mid-game: the old device plays on until the new device opens the game, which takes it over', async ({
  game,
}) => {
  const { gameId, white, ws } = await game();
  await ws.white.move('e2e4', 1);
  await ws.black.move('e7e5', 2);

  const newDevice = await signInPlayer(white.account);

  // The old device's connection stays open and still plays.
  await ws.white.move('g1f3', 3);
  await ws.black.move('b8c6', 4);

  const resumed = await GameSocket.join(gameId, newDevice);
  expect(await ws.white.closed).toEqual(OPENED_ELSEWHERE);
  const state = resumed.received.find((m) => m.type === 'game_state');
  expect(state).toMatchObject({
    yourColor: 'white',
    game: {
      status: 'active',
      turn: 'white',
      moves: [{ san: 'e4' }, { san: 'e5' }, { san: 'Nf3' }, { san: 'Nc6' }],
    },
  });
  // The opponent never saw White away, and sees the new device's move.
  await resumed.move('f1c4', 5);
  expect(await ws.black.nextState((g) => g.moves.length === 5)).toMatchObject({
    turn: 'black',
    disconnectMsLeft: { white: null },
  });
  expect(ws.black.received.filter((m) => m.type === 'opponent_presence' && !m.connected)).toEqual(
    [],
  );
  resumed.close();
  await newDevice.http.dispose();
});

test('the old device reconnecting is told it signed in elsewhere, not just refused', async ({
  game,
}) => {
  const { gameId, white } = await game();
  const oldCookie = await white.cookie();
  const newDevice = await signInPlayer(white.account);

  const again = await GameSocket.connect(gameId, { cookie: oldCookie });

  expect(await again.closed).toEqual(SIGNED_IN_ELSEWHERE);
  await newDevice.http.dispose();
});

test("one account's sign-in doesn't touch another player's session", async ({ game }) => {
  const { white, black, ws } = await game();
  const newDevice = await signInPlayer(white.account);

  expect((await black.http.get('/me')).status()).toBe(200);
  await ws.black.move('e7e5'); // not Black's turn: refused, and the connection stays open
  await ws.black.nextError('NOT_YOUR_TURN');
  await newDevice.http.dispose();
});
