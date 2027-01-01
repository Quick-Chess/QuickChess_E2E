/**
 * Draws by agreement on the WebSocket: not before the first move; one offer at a time; the
 * opponent accepts or declines, and a declined offer can be made again.
 */
import { expect, reusePlayers, test } from '#src/fixtures/api.ts';

const players = reusePlayers();

test('an offer before the first move → DRAW_TOO_EARLY', async ({ liveGame }) => {
  const [white, black] = await players.take(2);
  const { ws } = await liveGame(white, black);

  ws.white.send({ type: 'offer_draw' });

  await ws.white.nextError('DRAW_TOO_EARLY');
});

test('accepting when nothing was offered → NO_DRAW_OFFER', async ({ liveGame }) => {
  const [white, black] = await players.take(2);
  const { ws } = await liveGame(white, black);
  await ws.white.move('e2e4', 1);

  ws.black.send({ type: 'accept_draw' });

  await ws.black.nextError('NO_DRAW_OFFER');
});

test('an offer reaches the opponent; the game stays active', async ({ liveGame }) => {
  const [white, black] = await players.take(2);
  const { ws } = await liveGame(white, black);
  await ws.white.move('e2e4', 1);
  await ws.black.move('e7e5', 2);

  ws.white.send({ type: 'offer_draw' });

  expect(await ws.black.nextState((g) => g.drawOffer === 'white')).toMatchObject({
    status: 'active',
  });
});

test('offering again while the offer stands → DRAW_ALREADY_OFFERED', async ({ liveGame }) => {
  const [white, black] = await players.take(2);
  const { ws } = await liveGame(white, black);
  await ws.white.move('e2e4', 1);
  ws.white.send({ type: 'offer_draw' });
  await ws.black.nextState((g) => g.drawOffer === 'white');

  ws.white.send({ type: 'offer_draw' });

  await ws.white.nextError('DRAW_ALREADY_OFFERED');
});

test('declining clears the offer, and it can be made again', async ({ liveGame }) => {
  const [white, black] = await players.take(2);
  const { ws } = await liveGame(white, black);
  await ws.white.move('e2e4', 1);
  ws.white.send({ type: 'offer_draw' });
  await ws.black.nextState((g) => g.drawOffer === 'white');

  ws.black.send({ type: 'decline_draw' });
  await ws.white.nextState((g) => g.drawOffer === null);
  ws.white.send({ type: 'offer_draw' });

  await ws.black.nextState((g) => g.drawOffer === 'white');
});

test('accepting ends the game drawn by agreement, for both players', async ({ liveGame }) => {
  const [white, black] = await players.take(2);
  const { ws } = await liveGame(white, black);
  await ws.white.move('e2e4', 1);
  ws.white.send({ type: 'offer_draw' });
  await ws.black.nextState((g) => g.drawOffer === 'white');

  ws.black.send({ type: 'accept_draw' });

  for (const socket of [ws.white, ws.black]) {
    expect(await socket.nextState((g) => g.status === 'finished')).toMatchObject({
      result: { winner: null, reason: 'draw_agreed' },
    });
  }
});
