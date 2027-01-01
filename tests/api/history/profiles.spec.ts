/**
 * Player profiles (GET /players/:username) and their public games (…/public-games, backend #202).
 * The file's accounts keep their earlier games: records are compared with the player's own
 * /me/stats, and lists only ever checked for this test's games at the top.
 */
import { createGame, expectError, expectJson, finishGame, newHttpClient } from '#src/api/http.ts';
import { statsOf } from '#src/api/pool.ts';
import { profileGamesSchema, profileSchema } from '#src/api/schemas.ts';
import { expect, reusePlayers, test } from '#src/fixtures/api.ts';

const players = reusePlayers();

test('the profile’s record is the player’s own /me/stats, against people and the computer', async () => {
  const [white, black, visitor] = await players.take(3);
  await finishGame(white, black, 'public');

  const profile = await expectJson(
    await visitor.http.get(`/players/${white.account.username}`),
    200,
    profileSchema,
  );

  expect(profile).toEqual({
    username: white.account.username,
    joinedAt: expect.any(String),
    stats: { human: await statsOf(white, 'human'), bot: await statsOf(white, 'bot') },
  });
});

test('private games count in the record too', async () => {
  const [white, black, visitor] = await players.take(3);
  const before = await statsOf(white);

  await finishGame(white, black, 'private');

  const profile = await expectJson(
    await visitor.http.get(`/players/${white.account.username}`),
    200,
    profileSchema,
  );
  expect(profile.stats.human).toMatchObject({
    played: before.played + 1,
    wins: before.wins + 1,
  });
});

test('the username in any case finds the player', async () => {
  const [player, visitor] = await players.take(2);

  const upper = await expectJson(
    await visitor.http.get(`/players/${player.account.username.toUpperCase()}`),
    200,
    profileSchema,
  );

  expect(upper.username).toBe(player.account.username);
});

test('an unknown username → 404 PLAYER_NOT_FOUND', async () => {
  const [visitor] = await players.take(1);

  await expectError(
    await visitor.http.get('/players/nobody_has_this_name_e2e'),
    404,
    'PLAYER_NOT_FOUND',
  );
});

test('public games only, newest first; the cursor pages on with no repeats or gaps', async () => {
  test.slow(); // four whole games, each saved before the next
  const [white, black, visitor] = await players.take(3);
  const first = await finishGame(white, black, 'public');
  const hidden = await finishGame(white, black, 'private');
  const second = await finishGame(white, black, 'public');
  const third = await finishGame(white, black, 'public');
  const path = `/players/${black.account.username}/public-games`;

  const page1 = await expectJson(
    await visitor.http.get(`${path}?limit=2`),
    200,
    profileGamesSchema,
  );
  const page2 = await expectJson(
    await visitor.http.get(`${path}?limit=2&cursor=${encodeURIComponent(page1.nextCursor!)}`),
    200,
    profileGamesSchema,
  );

  expect(page1.games.map((g) => g.gameId)).toEqual([third, second]);
  expect(page1.games[0]).toMatchObject({
    color: 'black',
    opponent: { name: white.account.username, profile: white.account.username },
  });
  expect(page2.games[0]?.gameId).toBe(first);
  expect([...page1.games, ...page2.games].map((g) => g.gameId)).not.toContain(hidden);
});

test('the same public games are on the other player’s profile', async () => {
  const [white, black, visitor] = await players.take(3);
  const gameId = await finishGame(white, black, 'public');

  const whites = await expectJson(
    await visitor.http.get(`/players/${white.account.username}/public-games`),
    200,
    profileGamesSchema,
  );

  expect(whites.games[0]).toMatchObject({ gameId, color: 'white' });
});

test('a malformed cursor → 400 VALIDATION_ERROR', async () => {
  const [player, visitor] = await players.take(2);

  await expectError(
    await visitor.http.get(`/players/${player.account.username}/public-games?cursor=nonsense`),
    400,
    'VALIDATION_ERROR',
  );
});

test('signed out → 401 on the replay, the profile and its games', async () => {
  const [player] = await players.take(1);
  const gameId = await createGame(player, 'white', 'public');
  const anonymous = await newHttpClient();

  for (const path of [
    `/public-games/${gameId}`,
    `/players/${player.account.username}`,
    `/players/${player.account.username}/public-games`,
  ]) {
    expect((await anonymous.get(path)).status(), path).toBe(401);
  }
  await anonymous.dispose();
});
