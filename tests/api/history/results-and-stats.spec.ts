/**
 * The result filter (GET /me/past-games?result=) and the record (GET /me/stats). The file's
 * accounts keep their earlier games, so the record is checked as the change a game makes.
 */
import { expectJson, finishGame } from '#src/api/http.ts';
import { statsOf } from '#src/api/pool.ts';
import { pastGamesPageSchema } from '#src/api/schemas.ts';
import { expect, reusePlayers, test } from '#src/fixtures/api.ts';

const players = reusePlayers();

const idsOf = async (player: Parameters<typeof statsOf>[0], result: string) =>
  (
    await expectJson(
      await player.http.get(`/me/past-games?result=${result}`),
      200,
      pastGamesPageSchema,
    )
  ).games.map((g) => g.gameId);

test('a win and a loss are counted for their players', async () => {
  const [white, black] = await players.take(2);
  const before = { white: await statsOf(white), black: await statsOf(black) };

  await finishGame(white, black, 'private');

  await expect
    .poll(() => statsOf(white))
    .toEqual({
      ...before.white,
      played: before.white.played + 1,
      wins: before.white.wins + 1,
    });
  expect(await statsOf(black)).toEqual({
    ...before.black,
    played: before.black.played + 1,
    losses: before.black.losses + 1,
  });
});

test('a win is listed under result=win, not under loss or draw', async () => {
  const [white, black] = await players.take(2);

  const gameId = await finishGame(white, black, 'private');

  expect(await idsOf(white, 'win')).toContain(gameId);
  expect(await idsOf(white, 'loss')).not.toContain(gameId);
  expect(await idsOf(white, 'draw')).not.toContain(gameId);
  expect(await idsOf(white, 'all')).toContain(gameId);
});

test('a draw by agreement: listed under result=draw, and counted as a draw for both', async ({
  liveGame,
}) => {
  const [white, black] = await players.take(2);
  const before = { white: await statsOf(white), black: await statsOf(black) };
  const { gameId, ws } = await liveGame(white, black);
  await ws.white.move('e2e4', 1);
  ws.white.send({ type: 'offer_draw' });
  await ws.black.nextState((g) => g.drawOffer === 'white');

  ws.black.send({ type: 'accept_draw' });
  await ws.white.nextState((g) => g.status === 'finished');

  await expect.poll(() => idsOf(white, 'draw')).toContain(gameId);
  expect(await idsOf(white, 'win')).not.toContain(gameId);
  for (const side of ['white', 'black'] as const) {
    expect(await statsOf(side === 'white' ? white : black)).toMatchObject({
      played: before[side].played + 1,
      draws: before[side].draws + 1,
    });
  }
});
