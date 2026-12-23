import { expectError, getJson } from '../../src/api-client.ts';
import { expect, test } from '../../src/api-fixtures.ts';

/** Finished games over HTTP: the list, its filters and pages, the replay, and the stats. */

interface PastGames {
  games: {
    gameId: string;
    outcome: string;
    yourColor: string;
    opponent: { name: string };
    result: { reason: string };
    movesPlayed: number;
  }[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

test('a finished game is saved for both players, with the right outcome, and counted in the stats', async ({
  game,
}) => {
  const { gameId, white, black, ws } = await game();
  await ws.white.move('e2e4', 1);
  ws.black.send({ type: 'resign' });
  await ws.white.nextState((g) => g.status === 'finished');

  // Saved in the background: poll until it is there.
  await expect.poll(async () => (await getJson<PastGames>(white, '/me/past-games')).total).toBe(1);
  const list = await getJson<PastGames>(white, '/me/past-games');
  expect(list).toMatchObject({ page: 1, pageSize: 20, total: 1, totalPages: 1 });
  expect(list.games[0]).toMatchObject({
    gameId,
    yourColor: 'white',
    outcome: 'win',
    opponent: { name: black.account.username },
    result: { reason: 'resignation' },
    movesPlayed: 1,
  });
  await expect
    .poll(async () => (await getJson<PastGames>(black, '/me/past-games')).games[0]?.outcome)
    .toBe('loss');

  expect(await getJson(white, '/me/stats')).toEqual({
    played: 1,
    wins: 1,
    losses: 0,
    draws: 0,
  });
  expect(await getJson(black, '/me/stats')).toEqual({
    played: 1,
    wins: 0,
    losses: 1,
    draws: 0,
  });

  const replay = await white.http.get(`/me/past-games/${gameId}`);
  expect(replay.status()).toBe(200);
  expect(await replay.json()).toMatchObject({ gameId, moves: [{ san: 'e4' }] });
});

test('the result filters and pages; bad parameters are 400', async ({ game }) => {
  const { gameId, white, ws } = await game();
  await ws.white.move('e2e4', 1);
  await ws.black.move('e7e5', 2);
  ws.white.send({ type: 'offer_draw' });
  await ws.black.nextState((g) => g.drawOffer === 'white');
  ws.black.send({ type: 'accept_draw' });
  await ws.white.nextState((g) => g.status === 'finished');

  const ids = async (query: string) =>
    (await getJson<PastGames>(white, `/me/past-games${query}`)).games.map((g) => g.gameId);
  await expect.poll(() => ids('?result=draw')).toEqual([gameId]);
  expect(await ids('?result=win')).toEqual([]);
  expect(await ids('?result=loss')).toEqual([]);
  expect(await ids('?result=all')).toEqual([gameId]);
  expect(await ids('?page=2')).toEqual([]); // past the end: empty, not an error
  expect((await getJson<{ draws: number }>(white, '/me/stats')).draws).toBe(1);

  for (const query of ['?result=lost', '?page=0', '?page=abc', '?page=1.5']) {
    await expectError(await white.http.get(`/me/past-games${query}`), 400, 'VALIDATION_ERROR');
  }
});

test('a past game is only for its players: anyone else gets 404', async ({ game, newPlayer }) => {
  const { gameId, white, ws } = await game();
  await ws.white.move('e2e4', 1);
  ws.black.send({ type: 'resign' });
  await ws.white.nextState((g) => g.status === 'finished');
  await expect
    .poll(async () => (await white.http.get(`/me/past-games/${gameId}`)).status())
    .toBe(200);

  const stranger = await newPlayer();
  await expectError(await stranger.http.get(`/me/past-games/${gameId}`), 404, 'GAME_NOT_FOUND');
  await expectError(await white.http.get('/me/past-games/abc'), 400, 'VALIDATION_ERROR');
});
