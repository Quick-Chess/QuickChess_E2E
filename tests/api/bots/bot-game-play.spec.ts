/**
 * Playing the computer over the WebSocket. CI's fake engine (BOT_FAKE_LINE=e7e5,d8h4) answers as
 * Black 1. f3 with e5 and 2. g4 with Qh4#. Takebacks (backend #94): one move back at a time, not
 * before the first move. No draws (backend #185).
 */
import { botGamesHere, startBotGame } from '#src/api/bots.ts';
import { expectJson } from '#src/api/http.ts';
import { statsOf } from '#src/api/pool.ts';
import { pastGamesPageSchema } from '#src/api/schemas.ts';
import { FOOLS_MATE } from '#src/data/chess.ts';
import { expect, reusePlayers, test } from '#src/fixtures/api.ts';

const players = reusePlayers();

const STARTING_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

test.beforeEach(async () => {
  // eslint-disable-next-line playwright/no-skipped-test -- locally, only where the backend has none (CI has them)
  test.skip(!(await botGamesHere()), 'This backend has no bot games, or they are switched off');
});

test('the bot answers each move', async ({ openSocket }) => {
  const [player] = await players.take(1);
  const { gameId } = await startBotGame(player);
  const ws = await openSocket(gameId, player);

  const after = await ws.move('f2f3', 2);

  expect(after?.moves.map((m) => m.san)).toEqual(['f3', 'e5']);
});

test("the bot's Fool's mate ends the game: checkmate, the bot wins", async ({ openSocket }) => {
  const [player] = await players.take(1);
  const { gameId } = await startBotGame(player);
  const ws = await openSocket(gameId, player);
  await ws.move('f2f3', 2);

  await ws.move('g2g4');

  expect(await ws.nextState((g) => g.status === 'finished')).toMatchObject({
    result: { winner: 'black', reason: 'checkmate' },
    moves: FOOLS_MATE.san.map((san) => ({ san })),
  });
});

// A new account: the file's shared player finishes bot games in other tests, saved in the
// background, so a before-and-after count on it could catch one of them late.
test('a finished bot game: in past games against the computer, and in the bot record only', async ({
  newPlayer,
  openSocket,
}) => {
  const player = await newPlayer();
  const { gameId } = await startBotGame(player);
  const ws = await openSocket(gameId, player);
  await ws.move('f2f3', 2);
  await ws.move('g2g4');
  await ws.nextState((g) => g.status === 'finished');

  const listed = async (opponent: string) =>
    (
      await expectJson(
        await player.http.get(`/me/past-games?opponent=${opponent}`),
        200,
        pastGamesPageSchema,
      )
    ).games.map((g) => g.gameId);
  await expect.poll(() => listed('bot')).toContain(gameId);
  expect(await listed('human')).not.toContain(gameId);
  expect(await statsOf(player, 'bot')).toEqual({ played: 1, wins: 0, losses: 1, draws: 0 });
  expect(await statsOf(player, 'human')).toEqual({ played: 0, wins: 0, losses: 0, draws: 0 });
});

test('a takeback before any move → TAKEBACK_NOT_AVAILABLE', async ({ openSocket }) => {
  const [player] = await players.take(1);
  const { gameId } = await startBotGame(player);
  const ws = await openSocket(gameId, player);

  ws.send({ type: 'takeback' });

  await ws.nextError('TAKEBACK_NOT_AVAILABLE');
});

test('a takeback undoes your move and the bot’s answer: the start position, White to move', async ({
  openSocket,
}) => {
  const [player] = await players.take(1);
  const { gameId } = await startBotGame(player);
  const ws = await openSocket(gameId, player);
  await ws.move('b1c3', 2);

  ws.send({ type: 'takeback' });

  expect(await ws.nextState((g) => g.takebacks === 1)).toMatchObject({
    moves: [],
    turn: 'white',
    fen: STARTING_FEN,
  });
});

test('after a takeback to the start, play goes on and the bot answers as at the start', async ({
  openSocket,
}) => {
  const [player] = await players.take(1);
  const { gameId } = await startBotGame(player);
  const ws = await openSocket(gameId, player);
  await ws.move('b1c3', 2);
  ws.send({ type: 'takeback' });
  await ws.nextState((g) => g.takebacks === 1);

  const after = await ws.move('g1f3', 2);

  expect(after?.moves.map((m) => m.san)).toEqual(['Nf3', 'e5']);
});

for (const type of ['offer_draw', 'accept_draw', 'decline_draw']) {
  test(`${type} in a bot game → NO_DRAW_IN_BOT_GAME`, async ({ openSocket }) => {
    const [player] = await players.take(1);
    const { gameId } = await startBotGame(player);
    const ws = await openSocket(gameId, player);
    await ws.move('e2e4', 2);

    ws.send({ type });

    await ws.nextError('NO_DRAW_IN_BOT_GAME');
  });
}

test('after a refused draw the bot game goes on', async ({ openSocket }) => {
  const [player] = await players.take(1);
  const { gameId } = await startBotGame(player);
  const ws = await openSocket(gameId, player);
  await ws.move('e2e4', 2);
  ws.send({ type: 'offer_draw' });
  await ws.nextError('NO_DRAW_IN_BOT_GAME');

  expect(await ws.move('d2d4', 4)).toMatchObject({ status: 'active', drawOffer: null });
});
