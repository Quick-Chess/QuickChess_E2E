import type { APIResponse } from '@playwright/test';
import { body, createGame, getJson, expectError, newHttpClient } from '../../src/api-client.ts';
import { expect, test } from '../../src/api-fixtures.ts';

/** Games over HTTP: create, read (its players only), join, cancel, and your current games. */

const GAME_ID = /^[A-Za-z0-9]{8}$/;
/** Well-formed, but no such game. */
const UNKNOWN_ID = 'Zxcvbnmz';

test('creating a game: your colour as asked, random by default; a bad colour is 400', async ({
  newPlayer,
}) => {
  const player = await newPlayer();
  for (const color of ['white', 'black'] as const) {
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
    const response = await player.http.post('/games', { data });
    expect(response.status()).toBe(201);
    expect(['white', 'black']).toContain((await body(response)).yourColor);
  }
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

  await black.http.post(`/games/${gameId}/join`);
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

test('joining: the empty seat; your own game again is fine; a third player is 409 GAME_FULL', async ({
  newPlayer,
}) => {
  const [white, black, third] = [await newPlayer(), await newPlayer(), await newPlayer()];
  const gameId = await createGame(white);

  const joined = await black.http.post(`/games/${gameId}/join`);
  expect(joined.status()).toBe(200);
  expect(await joined.json()).toMatchObject({
    status: 'active',
    yourColor: 'black',
    white: { name: white.account.username },
    black: { name: black.account.username },
  });
  const again = await white.http.post(`/games/${gameId}/join`);
  expect(again.status()).toBe(200);
  expect((await body(again)).yourColor).toBe('white');

  await expectError(await third.http.post(`/games/${gameId}/join`), 409, 'GAME_FULL');
  await expectError(await third.http.post(`/games/${UNKNOWN_ID}/join`), 404, 'GAME_NOT_FOUND');
});

test('cancelling: only the creator, only before anyone joined; then the game is gone', async ({
  newPlayer,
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
  await other.http.post(`/games/${active}/join`);
  await expectError(await creator.http.delete(`/games/${active}`), 409, 'GAME_NOT_WAITING');
});

test('GET /me/games lists your games waiting or in progress, not other people’s', async ({
  newPlayer,
}) => {
  const [alice, bob, carol] = [await newPlayer(), await newPlayer(), await newPlayer()];
  const waiting = await createGame(alice, 'white');
  const playing = await createGame(alice, 'black');
  await bob.http.post(`/games/${playing}/join`);

  const mine = await getJson<{ gameId: string }[]>(alice, '/me/games');
  expect(mine.map((game) => game.gameId).sort()).toEqual([waiting, playing].sort());
  const bobs = await getJson<{ gameId: string }[]>(bob, '/me/games');
  expect(bobs.map((game) => game.gameId)).toEqual([playing]);
  expect(await getJson(carol, '/me/games')).toEqual([]);
});
