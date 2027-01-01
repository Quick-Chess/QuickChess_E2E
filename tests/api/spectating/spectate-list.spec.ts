/**
 * GET /games/spectate (#84; Quick-Chess/QuickChess_Backend#243): the Spectate list over the API.
 * In the browser: tests/ui/spectating/spectate.spec.ts. 30 requests a minute per player.
 *
 * The list is the whole server's, and other tests run at the same time: each test looks only for
 * its own games (by id), never at the list's length or its first tile.
 */
import {
  createGame,
  expectError,
  expectJson,
  newHttpClient,
  type ApiPlayer,
} from '#src/api/http.ts';
import { spectateListSchema } from '#src/api/schemas.ts';
import { GameSocket } from '#src/api/socket.ts';
import { expect, reusePlayers, test } from '#src/fixtures/api.ts';

const players = reusePlayers();

const spectateList = async (viewer: ApiPlayer, query = '') =>
  (await expectJson(await viewer.http.get(`/games/spectate${query}`), 200, spectateListSchema))
    .games;

test('a public game being played: a tile with names, moves and watchers', async ({ liveGame }) => {
  const [white, black, viewer] = await players.take(3);
  const { gameId } = await liveGame(white, black, 'public');

  const tile = (await spectateList(viewer)).find((t) => t.gameId === gameId);

  expect(tile).toMatchObject({
    status: 'active',
    white: { name: white.account.username },
    black: { name: black.account.username },
    bot: null,
    moves: 0,
    spectators: 0,
  });
});

test('a tile has no ids and no emails', async ({ liveGame }) => {
  const [white, black, viewer] = await players.take(3);
  const { gameId } = await liveGame(white, black, 'public');

  const tile = (await spectateList(viewer)).find((t) => t.gameId === gameId);

  expect(JSON.stringify(tile)).not.toMatch(/playerId|userId|email/);
});

test('a private game is never listed', async ({ liveGame }) => {
  const [white, black, viewer] = await players.take(3);
  const { gameId } = await liveGame(white, black, 'private');

  expect((await spectateList(viewer)).map((t) => t.gameId)).not.toContain(gameId);
});

test('your own game is not listed for you, only for others', async ({ liveGame }) => {
  const [white, black, viewer] = await players.take(3);
  const { gameId } = await liveGame(white, black, 'public');

  expect((await spectateList(white)).map((t) => t.gameId)).not.toContain(gameId);
  expect((await spectateList(viewer)).map((t) => t.gameId)).toContain(gameId);
});

test('a waiting game: listed by default, left out with waiting=false', async ({ openSocket }) => {
  const [creator, viewer] = await players.take(2);
  const gameId = await createGame(creator, 'white', 'public');
  await openSocket(gameId, creator); // the creator stays on the page

  const withWaiting = (await spectateList(viewer)).find((t) => t.gameId === gameId);
  const without = (await spectateList(viewer, '?waiting=false')).map((t) => t.gameId);

  expect(withWaiting).toMatchObject({ status: 'waiting', black: null, moves: 0 });
  expect(without).not.toContain(gameId);
});

test('the watcher count is on the tile', async ({ liveGame }) => {
  const [white, black, watcher, viewer] = await players.take(4);
  const { gameId } = await liveGame(white, black, 'public');
  await GameSocket.watch(gameId, watcher);

  const tile = (await spectateList(viewer)).find((t) => t.gameId === gameId);

  expect(tile?.spectators).toBe(1);
});

test('the more watched game comes first', async ({ liveGame }) => {
  const [a, b, c, d, watcher, viewer] = await players.take(6);
  const quiet = await liveGame(a, b, 'public');
  const watched = await liveGame(c, d, 'public');
  await GameSocket.watch(watched.gameId, watcher);

  const ids = (await spectateList(viewer, '?waiting=false')).map((t) => t.gameId);

  expect(ids.indexOf(watched.gameId)).toBeGreaterThanOrEqual(0);
  expect(ids.indexOf(watched.gameId)).toBeLessThan(ids.indexOf(quiet.gameId));
});

test('waiting=maybe → 400 VALIDATION_ERROR', async () => {
  const [viewer] = await players.take(1);

  await expectError(
    await viewer.http.get('/games/spectate?waiting=maybe'),
    400,
    'VALIDATION_ERROR',
  );
});

test('signed out → 401 MISSING_TOKEN', async () => {
  const anonymous = await newHttpClient();

  await expectError(await anonymous.get('/games/spectate'), 401, 'MISSING_TOKEN');
  await anonymous.dispose();
});
