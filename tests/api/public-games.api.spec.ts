import {
  createGame,
  expectError,
  finishGame,
  getJson,
  newHttpClient,
} from '../../src/api-client.ts';
import { expect, test } from '../../src/api-fixtures.ts';

/**
 * Public games, part 2 (backend #202, E2E #58): a finished game's public replay, player profiles
 * and their public games. Every route needs a session.
 */

interface PublicGames {
  games: { gameId: string; color: string; opponent: { name: string; profile: string | null } }[];
  nextCursor: string | null;
}

test.describe('GET /public-games/:id', () => {
  test('a public game: 200 for anyone signed in, youPlayed for its players; never ids or emails', async ({
    newPlayer,
  }) => {
    const [white, black, visitor] = [await newPlayer(), await newPlayer(), await newPlayer()];
    const gameId = await finishGame(white, black, 'public');

    const seen = await getJson(visitor, `/public-games/${gameId}`);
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
    const text = JSON.stringify(seen);
    expect(text).not.toContain(white.account.email);
    expect(text).not.toMatch(/userId|playerId|email/);

    for (const player of [white, black]) {
      expect(await getJson(player, `/public-games/${gameId}`)).toMatchObject({ youPlayed: true });
    }
  });

  test('a private game: 404 for anyone else, the same as no game; its players still get it', async ({
    newPlayer,
  }) => {
    const [white, black, visitor] = [await newPlayer(), await newPlayer(), await newPlayer()];
    const gameId = await finishGame(white, black, 'private');

    await expectError(await visitor.http.get(`/public-games/${gameId}`), 404, 'GAME_NOT_FOUND');
    await expectError(await visitor.http.get('/public-games/ZZZZ2345'), 404, 'GAME_NOT_FOUND');
    expect(await getJson(white, `/public-games/${gameId}`)).toMatchObject({
      visibility: 'private',
      youPlayed: true,
    });
  });
});

test.describe('GET /players/:username', () => {
  test('the record matches the player’s own /me/stats; any case finds them; unknown is 404', async ({
    newPlayer,
  }) => {
    const [white, black, visitor] = [await newPlayer(), await newPlayer(), await newPlayer()];
    await finishGame(white, black, 'public');
    await finishGame(white, black, 'private');

    const profile = await getJson(visitor, `/players/${white.account.username}`);
    expect(profile).toEqual({
      username: white.account.username,
      joinedAt: expect.any(String),
      stats: {
        human: await getJson(white, '/me/stats?opponent=human'),
        bot: await getJson(white, '/me/stats?opponent=bot'),
      },
    });
    expect(profile).toMatchObject({ stats: { human: { played: 2, wins: 2 } } });

    const upper = await getJson(visitor, `/players/${white.account.username.toUpperCase()}`);
    expect(upper).toMatchObject({ username: white.account.username });
    await expectError(
      await visitor.http.get('/players/nobody_has_this_name_e2e'),
      404,
      'PLAYER_NOT_FOUND',
    );
  });
});

test.describe('GET /players/:username/public-games', () => {
  test('public games only, newest first; the cursor pages through 3 with limit 2, no repeats or gaps', async ({
    newPlayer,
  }) => {
    test.slow(); // four whole games, each saved before the next: near the normal limit on a busy test database
    const [white, black, visitor] = [await newPlayer(), await newPlayer(), await newPlayer()];
    const first = await finishGame(white, black, 'public');
    await finishGame(white, black, 'private');
    const second = await finishGame(white, black, 'public');
    const third = await finishGame(white, black, 'public');

    const path = `/players/${black.account.username}/public-games`;
    const page1 = await getJson<PublicGames>(visitor, `${path}?limit=2`);
    expect(page1.games.map((g) => g.gameId)).toEqual([third, second]);
    expect(page1.games[0]).toMatchObject({
      color: 'black',
      opponent: { name: white.account.username, profile: white.account.username },
    });
    expect(page1.nextCursor).toEqual(expect.any(String));

    const page2 = await getJson<PublicGames>(
      visitor,
      `${path}?limit=2&cursor=${encodeURIComponent(page1.nextCursor!)}`,
    );
    expect(page2).toEqual({
      games: [expect.objectContaining({ gameId: first })],
      nextCursor: null,
    });

    // The same games on the other player's profile.
    const whites = await getJson<PublicGames>(
      visitor,
      `/players/${white.account.username}/public-games`,
    );
    expect(whites.games.map((g) => g.gameId)).toEqual([third, second, first]);
    await expectError(await visitor.http.get(`${path}?cursor=nonsense`), 400, 'VALIDATION_ERROR');
  });
});

test('signed out: 401 on all three routes', async ({ newPlayer }) => {
  const player = await newPlayer();
  const gameId = await createGame(player, 'white', 'public');
  const anonymous = await newHttpClient();
  try {
    for (const path of [
      `/public-games/${gameId}`,
      `/players/${player.account.username}`,
      `/players/${player.account.username}/public-games`,
    ]) {
      expect((await anonymous.get(path)).status(), path).toBe(401);
    }
  } finally {
    await anonymous.dispose();
  }
});
