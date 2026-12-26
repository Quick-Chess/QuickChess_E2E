import { body, createGame, getJson, expectError } from '../../src/api-client.ts';
import { errorCodeOf } from '../../src/api.ts';
import { expect, test } from '../../src/api-fixtures.ts';

/** Games over HTTP: create, view, join, cancel, and your current games. */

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

// Backend #188 closes this route to everyone but the game's players. Until it is merged this test
// covers only what holds before and after it; the signed-out and stranger reads come in the
// follow-up (Quick-Chess/QuickChess_E2E#52).
test('its creator can look at a live game; unknown is 404, malformed is 400', async ({
  newPlayer,
}) => {
  const player = await newPlayer();
  const gameId = await createGame(player);
  const view = await player.http.get(`/games/${gameId}`);
  expect(view.status()).toBe(200);
  expect(await view.json()).toMatchObject({
    gameId,
    status: 'waiting',
    white: { name: player.account.username },
    black: null,
    moves: [],
  });
  await expectError(await player.http.get(`/games/${UNKNOWN_ID}`), 404, 'GAME_NOT_FOUND');
  await expectError(await player.http.get('/games/abc'), 400, 'VALIDATION_ERROR');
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
  // 403 NOT_A_PLAYER before backend #188, 404 GAME_NOT_FOUND after it; the follow-up keeps only
  // the 404 (Quick-Chess/QuickChess_E2E#52).
  const refused = await other.http.delete(`/games/${waiting}`);
  expect([403, 404]).toContain(refused.status());
  expect(['NOT_A_PLAYER', 'GAME_NOT_FOUND']).toContain(await errorCodeOf(refused));
  expect((await creator.http.delete(`/games/${waiting}`)).status()).toBe(204);
  await expectError(await other.http.get(`/games/${waiting}`), 404, 'GAME_NOT_FOUND');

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
