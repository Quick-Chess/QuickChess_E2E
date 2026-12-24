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
 * other sessions. A game in progress goes on on the new device; the old one is told why.
 */

const SIGNED_IN_ELSEWHERE = { code: 4409, reason: 'Signed in on another device' };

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

test('mid-game: the old device is closed, the new device takes over the game and plays on', async ({
  game,
}) => {
  const { gameId, white, ws } = await game();
  await ws.white.move('e2e4', 1);
  await ws.black.move('e7e5', 2);

  const newDevice = await signInPlayer(white.account);

  expect(await ws.white.closed).toEqual(SIGNED_IN_ELSEWHERE);
  const resumed = await GameSocket.join(gameId, newDevice);
  const state = resumed.received.find((m) => m.type === 'game_state');
  expect(state).toMatchObject({
    yourColor: 'white',
    game: { status: 'active', turn: 'white', moves: [{ san: 'e4' }, { san: 'e5' }] },
  });
  // The opponent stays connected and sees the new device's move.
  await resumed.move('g1f3', 3);
  expect(await ws.black.nextState((g) => g.moves.length === 3)).toMatchObject({ turn: 'black' });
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

  await ws.black.next('opponent_presence', (m) => !m.connected);
  expect((await black.http.get('/me')).status()).toBe(200);
  await ws.black.move('e7e5'); // not Black's turn: refused, and the connection stays open
  await ws.black.nextError('NOT_YOUR_TURN');
  await newDevice.http.dispose();
});
