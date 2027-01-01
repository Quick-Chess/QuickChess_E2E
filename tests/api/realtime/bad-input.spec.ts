/**
 * Bad input on the game WebSocket (backend docs/websocket.md): anything that isn't a valid message
 * is refused with INVALID_MESSAGE to its sender only, and the connection stays open. Messages over
 * 16 KB close the connection; a flood of messages is answered with RATE_LIMITED.
 */
import { expect, reusePlayers, test } from '#src/fixtures/api.ts';

const players = reusePlayers();

for (const [what, message] of [
  ['an unknown type', { type: 'dance' }],
  ['a square off the board', { type: 'move', from: 'z9', to: 'e4' }],
  ['a move without its target square', { type: 'move', from: 'e2' }],
  ['a message without a type', { from: 'e2', to: 'e4' }],
  // There is no rematch (backend #177).
  ['offer_rematch', { type: 'offer_rematch' }],
  ['accept_rematch', { type: 'accept_rematch' }],
  ['decline_rematch', { type: 'decline_rematch' }],
] as const) {
  test(`${what} → INVALID_MESSAGE`, async ({ liveGame }) => {
    const [white, black] = await players.take(2);
    const { ws } = await liveGame(white, black);

    ws.white.send(message);

    await ws.white.nextError('INVALID_MESSAGE');
  });
}

test('text that isn’t JSON → INVALID_MESSAGE', async ({ liveGame }) => {
  const [white, black] = await players.take(2);
  const { ws } = await liveGame(white, black);

  ws.white.sendRaw('e2e4, please');

  await ws.white.nextError('INVALID_MESSAGE');
});

test('after bad input the connection stays open and the game goes on', async ({ liveGame }) => {
  const [white, black] = await players.take(2);
  const { ws } = await liveGame(white, black);
  ws.white.sendRaw('{not json');
  await ws.white.nextError('INVALID_MESSAGE');

  expect(await ws.white.move('e2e4', 1)).toMatchObject({ status: 'active', turn: 'black' });
});

test('the opponent hears nothing of the other player’s bad input', async ({ liveGame }) => {
  const [white, black] = await players.take(2);
  const { ws } = await liveGame(white, black);

  ws.white.send({ type: 'dance' });
  await ws.white.nextError('INVALID_MESSAGE');
  await ws.white.move('e2e4', 1);

  await ws.black.nextState((g) => g.moves.length === 1);
  expect(ws.black.received.filter((m) => m.type === 'error')).toEqual([]);
});

test('a message over 16 KB closes the connection', async ({ liveGame }) => {
  const [white, black] = await players.take(2);
  const { ws } = await liveGame(white, black);

  ws.white.sendRaw(JSON.stringify({ type: 'move', from: 'e2', to: 'e4', pad: 'x'.repeat(17_000) }));

  expect((await ws.white.closed).code).toBe(1009); // Message Too Big
});

test('a flood of messages → RATE_LIMITED', async ({ liveGame }) => {
  const [white, black] = await players.take(2);
  const { ws } = await liveGame(white, black);

  // Past the burst of 20 at once: the rest is ignored and answered once with RATE_LIMITED.
  for (let i = 0; i < 30; i++) ws.white.send({ type: 'dance' });

  await ws.white.nextError('RATE_LIMITED');
});
