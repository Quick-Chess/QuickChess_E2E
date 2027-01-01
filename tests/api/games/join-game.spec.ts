/**
 * Joining a game: only over its WebSocket (backend #222). A visitor is offered the empty seat,
 * sees nothing of the game until they answer, and takes it with 'join'.
 */
import { body, createGame, expectError, expectJson } from '#src/api/http.ts';
import { playerGameSchema } from '#src/api/schemas.ts';
import { GameSocket } from '#src/api/socket.ts';
import { expect, reusePlayers, test } from '#src/fixtures/api.ts';

const players = reusePlayers();

const CLOSE = { GAME_PRIVATE: 4403, PLAYING_ANOTHER_GAME: 4431 };

/** A visitor's connection, after the offer. */
async function visit(gameId: string, cookie: string) {
  const visitor = await GameSocket.connect(gameId, { cookie });
  await visitor.next('authenticated');
  return { visitor, offer: await visitor.nextOffer() };
}

test('a visitor is offered the seat of a private game, with no watching, and nothing else', async () => {
  const [white, visitorPlayer] = await players.take(2);
  const gameId = await createGame(white, 'white', 'private');

  const { visitor, offer } = await visit(gameId, await visitorPlayer.cookie());

  expect(offer).toEqual({ type: 'seat_available', canWatch: false });
  expect(visitor.received.filter((m) => m.type === 'game_state')).toEqual([]);
});

test('a visitor’s move before joining is refused with NOT_A_PLAYER', async () => {
  const [white, visitorPlayer] = await players.take(2);
  const gameId = await createGame(white);
  const { visitor } = await visit(gameId, await visitorPlayer.cookie());

  visitor.send({ type: 'move', from: 'e2', to: 'e4' });

  await visitor.nextError('NOT_A_PLAYER');
  expect(visitor.received.filter((m) => m.type === 'game_state')).toEqual([]);
});

test('join: the visitor plays the empty side, and the creator sees the game start', async ({
  openSocket,
}) => {
  const [white, black] = await players.take(2);
  const gameId = await createGame(white, 'white');
  const creator = await openSocket(gameId, white);
  const { visitor } = await visit(gameId, await black.cookie());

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
});

test('POST /games/:id/join is gone → 404 ROUTE_NOT_FOUND, and the seat stays empty', async () => {
  const [white, black] = await players.take(2);
  const gameId = await createGame(white);

  await expectError(await black.http.post(`/games/${gameId}/join`), 404, 'ROUTE_NOT_FOUND');

  expect(
    await expectJson(await white.http.get(`/games/${gameId}`), 200, playerGameSchema),
  ).toMatchObject({ status: 'waiting', black: null });
});

test('two visitors join a private game at once: one sits; the other gets GAME_FULL, then 4403', async () => {
  const [creator, first, second] = await players.take(3);
  const gameId = await createGame(creator, 'white', 'private');
  const visitors = [
    (await visit(gameId, await first.cookie())).visitor,
    (await visit(gameId, await second.cookie())).visitor,
  ];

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
});

test('someone with a game of their own is closed with 4431 at another game; its seat stays empty', async () => {
  const [alice, bob] = await players.take(2);
  await createGame(alice);
  const theirs = await createGame(bob, 'white');

  const socket = await GameSocket.connect(theirs, { cookie: await alice.cookie() });

  expect((await socket.closed).code).toBe(CLOSE.PLAYING_ANOTHER_GAME);
  expect(await body(await bob.http.get(`/games/${theirs}`))).toMatchObject({
    status: 'waiting',
    black: null,
  });
});
