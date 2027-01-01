/**
 * Public or private games (backend #201): chosen at creation, private unless asked. What a game
 * link answers to someone who isn't one of its players: a preview while it waits, then the
 * spectator view of a public game, or 403 GAME_PRIVATE.
 */
import { botGamesOn, startBotGame } from '#src/api/bots.ts';
import { createGame, expectError, expectJson } from '#src/api/http.ts';
import { playerGameSchema, spectatorGameSchema, visitorPreviewSchema } from '#src/api/schemas.ts';
import { expect, reusePlayers, test } from '#src/fixtures/api.ts';

const players = reusePlayers();

test('a game created without asking is private, with no spectators', async () => {
  const [alice] = await players.take(1);

  const game = await expectJson(
    await alice.http.post('/games', { data: { color: 'white' } }),
    201,
    playerGameSchema,
  );

  expect(game).toMatchObject({ visibility: 'private', spectators: 0 });
});

test('a game created public is public', async () => {
  const [alice] = await players.take(1);

  const game = await expectJson(
    await alice.http.post('/games', { data: { visibility: 'public' } }),
    201,
    playerGameSchema,
  );

  expect(game).toMatchObject({ visibility: 'public', role: 'player' });
});

test('any other visibility → 400 VALIDATION_ERROR', async () => {
  const [alice] = await players.take(1);

  await expectError(
    await alice.http.post('/games', { data: { visibility: 'friends' } }),
    400,
    'VALIDATION_ERROR',
  );
});

test('a private waiting game, to a visitor: the preview, join only', async () => {
  const [alice, visitor] = await players.take(2);
  const gameId = await createGame(alice, 'white', 'private');

  const preview = await expectJson(
    await visitor.http.get(`/games/${gameId}`),
    200,
    visitorPreviewSchema,
  );

  expect(preview).toEqual({
    role: 'visitor',
    gameId,
    status: 'waiting',
    visibility: 'private',
    creator: expect.objectContaining({ name: alice.account.username }),
    creatorColor: 'white',
    timeControl: expect.any(Object),
    canJoin: true,
    canWatch: false,
  });
});

test('a public waiting game, to a visitor: join or watch', async () => {
  const [bob, visitor] = await players.take(2);
  const gameId = await createGame(bob, 'black', 'public');

  const preview = await expectJson(
    await visitor.http.get(`/games/${gameId}`),
    200,
    visitorPreviewSchema,
  );

  expect(preview).toMatchObject({
    visibility: 'public',
    creatorColor: 'black',
    canJoin: true,
    canWatch: true,
  });
});

test('a public game being played, to a visitor: the spectator view, no colour', async ({
  liveGame,
}) => {
  const [white, black, visitor] = await players.take(3);
  const { gameId } = await liveGame(white, black, 'public');

  const view = await expectJson(
    await visitor.http.get(`/games/${gameId}`),
    200,
    spectatorGameSchema,
  );

  expect(view).toMatchObject({
    role: 'spectator',
    yourColor: null,
    gameId,
    status: 'active',
    visibility: 'public',
    white: { name: white.account.username },
    black: { name: black.account.username },
  });
});

test('a private game being played, to a visitor → 403 GAME_PRIVATE', async ({ liveGame }) => {
  const [white, black, visitor] = await players.take(3);
  const { gameId } = await liveGame(white, black, 'private');

  await expectError(await visitor.http.get(`/games/${gameId}`), 403, 'GAME_PRIVATE');
});

test('a public game against the computer: the spectator view, with the bot', async () => {
  const [player, visitor] = await players.take(2);
  // eslint-disable-next-line playwright/no-skipped-test -- locally, only where the backend has none (CI has them)
  test.skip(!(await botGamesOn(player)), 'This backend has no bot games');
  const { gameId } = await startBotGame(player, { level: 1, color: 'white', visibility: 'public' });

  expect(
    await expectJson(await visitor.http.get(`/games/${gameId}`), 200, spectatorGameSchema),
  ).toMatchObject({ role: 'spectator', yourColor: null, bot: expect.any(Object) });
});

test('a private game against the computer, to a visitor → 403 GAME_PRIVATE', async () => {
  const [player, visitor] = await players.take(2);
  // eslint-disable-next-line playwright/no-skipped-test -- locally, only where the backend has none (CI has them)
  test.skip(!(await botGamesOn(player)), 'This backend has no bot games');
  const { gameId } = await startBotGame(player, {
    level: 1,
    color: 'white',
    visibility: 'private',
  });

  await expectError(await visitor.http.get(`/games/${gameId}`), 403, 'GAME_PRIVATE');
});
