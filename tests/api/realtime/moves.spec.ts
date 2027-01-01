/**
 * Moves on the game WebSocket: a move reaches both players; the rules and the turn are enforced
 * by the server, and a refused move changes nothing.
 */
import { expect, reusePlayers, test } from '#src/fixtures/api.ts';

const players = reusePlayers();

test('a move reaches both players, with the turn passed on', async ({ liveGame }) => {
  const [white, black] = await players.take(2);
  const { ws } = await liveGame(white, black);

  const afterE4 = await ws.white.move('e2e4', 1);

  expect(afterE4).toMatchObject({
    turn: 'black',
    moves: [{ color: 'white', from: 'e2', to: 'e4', san: 'e4' }],
  });
  expect(await ws.black.nextState((g) => g.moves.length === 1)).toMatchObject({ turn: 'black' });
});

test('an illegal move → ILLEGAL_MOVE', async ({ liveGame }) => {
  const [white, black] = await players.take(2);
  const { ws } = await liveGame(white, black);
  await ws.white.move('e2e4', 1);

  ws.black.send({ type: 'move', from: 'e7', to: 'e4' }); // a pawn can't move like that

  await ws.black.nextError('ILLEGAL_MOVE');
});

test('a move on the opponent’s turn → NOT_YOUR_TURN', async ({ liveGame }) => {
  const [white, black] = await players.take(2);
  const { ws } = await liveGame(white, black);
  await ws.white.move('e2e4', 1);

  ws.white.send({ type: 'move', from: 'd2', to: 'd4' });

  await ws.white.nextError('NOT_YOUR_TURN');
});

test('moving the opponent’s piece on your turn → ILLEGAL_MOVE', async ({ liveGame }) => {
  const [white, black] = await players.take(2);
  const { ws } = await liveGame(white, black);

  ws.white.send({ type: 'move', from: 'e7', to: 'e5' });

  await ws.white.nextError('ILLEGAL_MOVE');
});

test('a refused move changes nothing: the same player plays on', async ({ liveGame }) => {
  const [white, black] = await players.take(2);
  const { ws } = await liveGame(white, black);
  await ws.white.move('e2e4', 1);
  ws.black.send({ type: 'move', from: 'e7', to: 'e4' });
  await ws.black.nextError('ILLEGAL_MOVE');

  expect(await ws.black.move('e7e5', 2)).toMatchObject({ turn: 'white' });
});
