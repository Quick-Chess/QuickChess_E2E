/**
 * A finished game's public replay (GET /public-games/:id, backend #202): a public game for anyone
 * signed in, a private one only for its players (404 to anyone else, as for no game). Never an
 * id or an email.
 */
import { expectError, expectJson, finishGame } from '#src/api/http.ts';
import { publicGameSchema } from '#src/api/schemas.ts';
import { expect, reusePlayers, test } from '#src/fixtures/api.ts';

const players = reusePlayers();

test('a public game, to someone else: names with profile links, result, moves; youPlayed false', async () => {
  const [white, black, visitor] = await players.take(3);
  const gameId = await finishGame(white, black, 'public');

  const seen = await expectJson(
    await visitor.http.get(`/public-games/${gameId}`),
    200,
    publicGameSchema,
  );

  expect(seen).toMatchObject({
    gameId,
    visibility: 'public',
    white: { name: white.account.username, profile: white.account.username },
    black: { name: black.account.username, profile: black.account.username },
    result: { winner: 'white', reason: 'resignation' },
    moves: [{ san: 'e4' }],
    bot: null,
    youPlayed: false,
  });
});

test('a public game’s replay has no ids and no emails', async () => {
  const [white, black, visitor] = await players.take(3);
  const gameId = await finishGame(white, black, 'public');

  const text = await (await visitor.http.get(`/public-games/${gameId}`)).text();

  expect(text).not.toContain(white.account.email);
  expect(text).not.toContain(black.account.email);
  expect(text).not.toMatch(/userId|playerId|email/);
});

test('a public game, to its players: youPlayed true', async () => {
  const [white, black] = await players.take(2);
  const gameId = await finishGame(white, black, 'public');

  for (const player of [white, black]) {
    expect(
      await expectJson(await player.http.get(`/public-games/${gameId}`), 200, publicGameSchema),
    ).toMatchObject({ youPlayed: true });
  }
});

test('a private game, to someone else → 404 GAME_NOT_FOUND', async () => {
  const [white, black, visitor] = await players.take(3);
  const gameId = await finishGame(white, black, 'private');

  await expectError(await visitor.http.get(`/public-games/${gameId}`), 404, 'GAME_NOT_FOUND');
});

test('a private game, to its players: the replay, marked private', async () => {
  const [white, black] = await players.take(2);
  const gameId = await finishGame(white, black, 'private');

  expect(
    await expectJson(await white.http.get(`/public-games/${gameId}`), 200, publicGameSchema),
  ).toMatchObject({ visibility: 'private', youPlayed: true });
});

test('no such game → 404 GAME_NOT_FOUND', async () => {
  const [visitor] = await players.take(1);

  await expectError(await visitor.http.get('/public-games/ZZZZ2345'), 404, 'GAME_NOT_FOUND');
});
