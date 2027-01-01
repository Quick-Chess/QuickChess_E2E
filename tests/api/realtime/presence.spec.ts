/**
 * Presence on the game WebSocket (backend #220): each player hears the other leave and come back,
 * with the time left to return; a game opened again on another connection takes it over (4410)
 * without the opponent seeing the player away.
 */
import { GameSocket } from '#src/api/socket.ts';
import { expect, reusePlayers, test } from '#src/fixtures/api.ts';

const players = reusePlayers();

const GAME_OPENED_ELSEWHERE = { code: 4410, reason: 'Game opened on another device' };

test('on connecting, both players’ presence', async ({ liveGame }) => {
  const [white, black] = await players.take(2);
  const { ws } = await liveGame(white, black);

  expect(await ws.white.seen('presence', (m) => m.white && m.black)).toBeTruthy();
});

test('the opponent leaving: announced, with 50-60 s left to return', async ({ liveGame }) => {
  const [white, black] = await players.take(2);
  const { ws } = await liveGame(white, black);
  await ws.white.move('e2e4', 1);

  ws.black.close();

  await ws.white.next('opponent_presence', (m) => !m.connected);
  expect(await ws.white.seen('presence', (m) => m.white && !m.black)).toBeTruthy();
  const away = await ws.white.nextState((g) => g.disconnectMsLeft.black !== null);
  expect(away.disconnectMsLeft.black).toBeGreaterThan(50_000);
  expect(away.disconnectMsLeft.black).toBeLessThanOrEqual(60_000);
});

test('the opponent coming back: announced, the clock to return cleared, and they play on', async ({
  liveGame,
}) => {
  const [white, black] = await players.take(2);
  const { gameId, ws } = await liveGame(white, black);
  await ws.white.move('e2e4', 1);
  ws.black.close();
  await ws.white.nextState((g) => g.disconnectMsLeft.black !== null);

  const back = await GameSocket.join(gameId, black);

  await ws.white.next('opponent_presence', (m) => m.connected);
  await ws.white.nextState((g) => g.disconnectMsLeft.black === null);
  expect(await back.move('e7e5', 2)).toMatchObject({ status: 'active' });
});

test('the same game opened again takes it over: the old connection gets 4410', async ({
  liveGame,
}) => {
  const [white, black] = await players.take(2);
  const { gameId, ws } = await liveGame(white, black);

  await GameSocket.join(gameId, white);

  expect(await ws.white.closed).toEqual(GAME_OPENED_ELSEWHERE);
});

test('after a takeover the opponent never saw the player away, and the new connection plays', async ({
  liveGame,
}) => {
  const [white, black] = await players.take(2);
  const { gameId, ws } = await liveGame(white, black);
  await ws.white.move('e2e4', 1);
  const second = await GameSocket.join(gameId, white);
  await ws.white.closed;

  await ws.black.move('e7e5', 2);

  expect(await second.move('g1f3', 3)).toMatchObject({ disconnectMsLeft: { white: null } });
  expect(ws.black.received.filter((m) => m.type === 'opponent_presence' && !m.connected)).toEqual(
    [],
  );
});
