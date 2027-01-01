/**
 * How a game ends on the WebSocket: checkmate and resignation, then the save and the close
 * (backend #177, #221): the result, whether it was saved, then 4000. The game then leaves memory
 * and is read only from Past games. Draws: ./draws.spec.ts.
 */
import { expectError } from '#src/api/http.ts';
import { GameSocket } from '#src/api/socket.ts';
import { FOOLS_MATE } from '#src/data/chess.ts';
import { expect, reusePlayers, test } from '#src/fixtures/api.ts';

const players = reusePlayers();

const GAME_ENDED = 4000;

test("Fool's mate: checkmate, Black wins, for both players", async ({ liveGame }) => {
  const [white, black] = await players.take(2);
  const { ws } = await liveGame(white, black);

  const last = FOOLS_MATE.moves.length - 1;
  for (const [i, [from, to]] of FOOLS_MATE.moves.entries()) {
    // The mating move's state is finished: read below, not waited for here.
    await (i % 2 === 0 ? ws.white : ws.black).move(`${from}${to}`, i < last ? i + 1 : undefined);
  }

  for (const socket of [ws.white, ws.black]) {
    expect(await socket.nextState((g) => g.status === 'finished')).toMatchObject({
      result: { winner: 'black', reason: 'checkmate' },
      moves: FOOLS_MATE.san.map((san) => ({ san })),
    });
  }
});

test('resigning: the opponent wins, for both players', async ({ liveGame }) => {
  const [white, black] = await players.take(2);
  const { ws } = await liveGame(white, black);
  await ws.white.move('e2e4', 1);

  ws.black.send({ type: 'resign' });

  for (const socket of [ws.white, ws.black]) {
    expect(await socket.nextState((g) => g.status === 'finished')).toMatchObject({
      result: { winner: 'white', reason: 'resignation' },
    });
  }
});

test('after the result: the save status, then the close with 4000, nothing after', async ({
  liveGame,
}) => {
  const [white, black] = await players.take(2);
  const { ws } = await liveGame(white, black);
  await ws.white.move('e2e4', 1);

  ws.black.send({ type: 'resign' });

  for (const socket of [ws.white, ws.black]) {
    await socket.nextState((g) => g.status === 'finished');
    expect(await socket.next('game_saved')).toEqual({ type: 'game_saved', saved: true });
    expect(await socket.closed).toEqual({ code: GAME_ENDED, reason: 'Game ended' });
    expect(socket.received.at(-1)).toEqual({ type: 'game_saved', saved: true });
  }
});

test('a move after the end is refused, or the connection has closed', async ({ liveGame }) => {
  const [white, black] = await players.take(2);
  const { ws } = await liveGame(white, black);
  await ws.white.move('e2e4', 1);
  ws.black.send({ type: 'resign' });
  await ws.white.nextState((g) => g.status === 'finished');

  ws.white.send({ type: 'move', from: 'd2', to: 'd4' });

  // GAME_OVER while the game is saved (backend #221), GAME_NOT_FOUND once it has left memory,
  // just before the close; undefined: closed first.
  const error = await ws.white.nextError().catch(() => undefined);
  expect([undefined, 'GAME_OVER', 'GAME_NOT_FOUND']).toContain(error?.code);
  expect((await ws.white.closed).code).toBe(GAME_ENDED);
});

test('a finished game is no longer live: a new connection → 4404, GET → 404', async ({
  liveGame,
}) => {
  const [white, black] = await players.take(2);
  const { gameId, ws } = await liveGame(white, black);
  ws.black.send({ type: 'resign' });
  await ws.white.closed;

  const late = await GameSocket.connect(gameId, { cookie: await white.cookie() });

  expect(await late.closed).toEqual({ code: 4404, reason: 'Game not found' });
  expect(late.received).toEqual([]);
  await expectError(await white.http.get(`/games/${gameId}`), 404, 'GAME_NOT_FOUND');
});
