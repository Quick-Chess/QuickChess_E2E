import type { APIResponse } from '@playwright/test';
import { body, createGame, expectError, GameSocket, newHttpClient } from '../../src/api-client.ts';
import { expect, test } from '../../src/api-fixtures.ts';

/**
 * Games over HTTP: create, read (its players only), cancel. Joining is on the game's WebSocket
 * (backend #222): `POST /games/:id/join` is gone.
 */

const CLOSE = { GAME_PRIVATE: 4403, PLAYING_ANOTHER_GAME: 4431 };

const GAME_ID = /^[A-Za-z0-9]{8}$/;
/** Well-formed, but no such game. */
const UNKNOWN_ID = 'Zxcvbnmz';

test('creating a game: your colour as asked, random by default; a bad colour is 400', async ({
  newPlayer,
}) => {
  // A new player for each game: one game per player (backend #175).
  for (const color of ['white', 'black'] as const) {
    const player = await newPlayer();
    const response = await player.http.post('/games', { data: { color } });
    expect(response.status()).toBe(201);
    const game = await body(response);
    expect(game).toMatchObject({
      status: 'waiting',
      yourColor: color,
      [color]: { name: player.account.username },
    });
    expect(game.gameId).toMatch(GAME_ID);
  }
  for (const data of [{ color: 'random' }, undefined]) {
    const player = await newPlayer();
    const response = await player.http.post('/games', { data });
    expect(response.status()).toBe(201);
    expect(['white', 'black']).toContain((await body(response)).yourColor);
  }
  const player = await newPlayer();
  await expectError(
    await player.http.post('/games', { data: { color: 'red' } }),
    400,
    'VALIDATION_ERROR',
  );
});

/** An error body without its request id, which differs on every request. */
async function errorWithoutRequestId(response: APIResponse) {
  const { error } = await body<{ error: Record<string, unknown> }>(response);
  delete error.requestId;
  return error;
}

// A live game is for its players only (backend #188): anyone else gets the same 404 as for an
// id with no live game. Backend #201 (public games) answers a private game differently: a preview
// of a waiting game (to join it), 403 GAME_PRIVATE for one being played. Until it is merged both
// answers pass; the follow-up keeps only the new ones (#57, #59).
test('a live game: its players read it with their colour; signed out 401; anyone else nothing of it', async ({
  newPlayer,
  takeSeat,
}) => {
  const [white, black, stranger] = [await newPlayer(), await newPlayer(), await newPlayer()];
  const gameId = await createGame(white);

  const view = await white.http.get(`/games/${gameId}`);
  expect(view.status()).toBe(200);
  expect(await view.json()).toMatchObject({
    gameId,
    status: 'waiting',
    white: { name: white.account.username },
    black: null,
    moves: [],
    yourColor: 'white',
  });

  const anonymous = await newHttpClient();
  await expectError(await anonymous.get(`/games/${gameId}`), 401, 'MISSING_TOKEN');
  await anonymous.dispose();

  const unknown = await stranger.http.get(`/games/${UNKNOWN_ID}`);
  await expectError(unknown, 404, 'GAME_NOT_FOUND');
  // Today: the same 404 as an unknown id. Backend #201: a preview, to join the empty seat.
  // Either way, never the moves or the clock.
  const whileWaiting = await stranger.http.get(`/games/${gameId}`);
  const unknownError = await errorWithoutRequestId(unknown);
  const allowedWhileWaiting: Record<number, unknown> = {
    404: { error: { ...unknownError, requestId: expect.any(String) } },
    200: expect.objectContaining({ role: 'visitor', canJoin: true, canWatch: false }),
  };
  const waitingBody = await body<Record<string, unknown>>(whileWaiting);
  expect(waitingBody).toEqual(allowedWhileWaiting[whileWaiting.status()] ?? 'not 404 or 200');
  expect(waitingBody).not.toHaveProperty('moves');
  expect(waitingBody).not.toHaveProperty('clock');

  await takeSeat(gameId, black);
  expect(await body(await white.http.get(`/games/${gameId}`))).toMatchObject({
    status: 'active',
    yourColor: 'white',
  });
  expect(await body(await black.http.get(`/games/${gameId}`))).toMatchObject({
    status: 'active',
    yourColor: 'black',
  });
  // Today: the same 404 as an unknown id. Backend #201: 403 GAME_PRIVATE.
  const whilePlayed = await stranger.http.get(`/games/${gameId}`);
  const allowedWhilePlayed: Record<number, unknown> = {
    404: unknownError,
    403: expect.objectContaining({ code: 'GAME_PRIVATE' }),
  };
  expect(await errorWithoutRequestId(whilePlayed)).toEqual(
    allowedWhilePlayed[whilePlayed.status()] ?? 'not 404 or 403',
  );

  await expectError(await stranger.http.get('/games/abc'), 400, 'VALIDATION_ERROR');
});

test('joining over the WebSocket (backend #222): the offer, then join; nothing before it', async ({
  newPlayer,
  openSocket,
}) => {
  const [white, black] = [await newPlayer(), await newPlayer()];
  const gameId = await createGame(white);
  const creator = await openSocket(gameId, white);

  const visitor = await GameSocket.connect(gameId, { cookie: await black.cookie() });
  await visitor.next('authenticated');
  // A private game: the seat only, no watching. Nothing of the game until the answer.
  expect(await visitor.nextOffer()).toEqual({ type: 'seat_available', canWatch: false });
  visitor.send({ type: 'move', from: 'e2', to: 'e4' });
  await visitor.nextError('NOT_A_PLAYER');
  expect(visitor.received.filter((m) => m.type === 'game_state')).toEqual([]);

  visitor.send({ type: 'join' });
  expect(await visitor.next('game_state')).toMatchObject({
    role: 'player',
    yourColor: 'black',
    game: {
      status: 'active',
      white: { name: white.account.username },
      black: { name: black.account.username },
    },
  });
  expect(await creator.nextState((game) => game.status === 'active')).toMatchObject({
    black: { name: black.account.username },
  });
  visitor.close();
});

test('POST /games/:id/join is gone (backend #222): 404, and the seat stays empty', async ({
  newPlayer,
}) => {
  const [white, black] = [await newPlayer(), await newPlayer()];
  const gameId = await createGame(white);

  await expectError(await black.http.post(`/games/${gameId}/join`), 404, 'ROUTE_NOT_FOUND');
  expect(await body(await white.http.get(`/games/${gameId}`))).toMatchObject({
    status: 'waiting',
    black: null,
  });
});

test('two people join a private game at once: one plays; the other gets GAME_FULL, then 4403', async ({
  newPlayer,
}) => {
  const [creator, first, second] = [await newPlayer(), await newPlayer(), await newPlayer()];
  const gameId = await createGame(creator, 'white', 'private');
  const visitors = [
    await GameSocket.connect(gameId, { cookie: await first.cookie() }),
    await GameSocket.connect(gameId, { cookie: await second.cookie() }),
  ];
  for (const visitor of visitors) await visitor.nextOffer();

  for (const visitor of visitors) visitor.send({ type: 'join' });

  const outcomes = await Promise.all(
    visitors.map(async (visitor) => {
      const answer = await visitor.next(['game_state', 'error']);
      return answer.type === 'game_state' ? 'seated' : answer.code;
    }),
  );
  expect([...outcomes].sort()).toEqual(['GAME_FULL', 'seated']);
  const loser = visitors[outcomes.indexOf('GAME_FULL')]!;
  expect((await loser.closed).code).toBe(CLOSE.GAME_PRIVATE);
  for (const visitor of visitors) visitor.close();
});

test('someone with a game of their own may not join another: closed with 4431', async ({
  newPlayer,
}) => {
  const [alice, bob] = [await newPlayer(), await newPlayer()];
  await createGame(alice);
  const theirs = await createGame(bob);

  const socket = await GameSocket.connect(theirs, { cookie: await alice.cookie() });

  expect((await socket.closed).code).toBe(CLOSE.PLAYING_ANOTHER_GAME);
  // Bob created it as White: the empty seat is Black's, and it stays empty.
  expect(await body(await bob.http.get(`/games/${theirs}`))).toMatchObject({
    status: 'waiting',
    black: null,
  });
});

test('cancelling: only the creator, only before anyone joined; then the game is gone', async ({
  newPlayer,
  takeSeat,
}) => {
  const [creator, other] = [await newPlayer(), await newPlayer()];
  const waiting = await createGame(creator);
  // Someone else is told the same as for no such game (backend #188).
  await expectError(await other.http.delete(`/games/${waiting}`), 404, 'GAME_NOT_FOUND');
  expect((await creator.http.delete(`/games/${waiting}`)).status()).toBe(204);
  // Gone: its creator, who could read it while it was live, now gets 404 (a stranger always
  // would, backend #188).
  await expectError(await creator.http.get(`/games/${waiting}`), 404, 'GAME_NOT_FOUND');

  const active = await createGame(creator);
  await takeSeat(active, other);
  await expectError(await creator.http.delete(`/games/${active}`), 409, 'GAME_NOT_WAITING');
});

// Your current game (GET /me/game) and one game per player: tests/api/one-game.api.spec.ts.
