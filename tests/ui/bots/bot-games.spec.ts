/**
 * Play vs computer (QuickChess_E2E#14; backend #16, frontend #9).
 *
 * The backend runs with the fake engine and a fixed line (e2e.yml: BOT_ENGINE=fake,
 * BOT_FAKE_LINE=e7e5,d8h4): the bot's n-th move is the line's n-th move while it is legal, then
 * the first legal move in alphabetical order (a2a3, a7a5, …). So as Black it answers 1. f3 with
 * e5 and 2. g4 with Qh4#, and as White it opens with a3. Hints come from the same fake engine.
 *
 * The file's tests share one player (extraPlayer, reuseAccounts()); the history test, which reads
 * the record, has a new account.
 *
 * Analysis (frontend #130) uses the real Stockfish in the browser (WebAssembly, from the
 * frontend's build): Fool's mate has 5 positions, a few seconds.
 */
import type { Move } from '#src/data/chess.ts';
import { FOOLS_MATE } from '#src/data/chess.ts';
import { expect, reuseAccounts, test, type Player } from '#src/fixtures/ui.ts';

reuseAccounts();

/** Juno, level 3: "Juno · Level 3" in the game, "Juno · Level 3 (≈1200)" in Past games. */
const JUNO = 'Juno';
const JUNO_IN_GAME = 'Juno · Level 3';

/** Fool's mate as White: f3, (e5), g4, (Qh4#). The bot's moves arrive on the board. */
async function loseToFoolsMate(me: Player): Promise<void> {
  const [f3, , g4] = FOOLS_MATE.moves;
  await me.game.play(f3);
  await me.game.expectPieceOn('e5', 'bP');
  await me.game.play(g4);
  await me.game.expectPieceOn('h4', 'bQ');
  await me.game.expectResult(`${JUNO} wins`, 'Checkmate');
}

/** Plays `move`, then waits for the bot's reply to land on `replySquare`. */
async function playAndWait(me: Player, move: Move, replySquare: Move[1], piece: string) {
  await me.game.play(move);
  await me.game.expectPieceOn(replySquare, piece);
}

/** As White against Juno, lost to Fool's mate. Returns the game's id. */
async function lostGame(me: Player): Promise<string> {
  const gameId = await me.botSetup.startGame(JUNO, 'White');
  await loseToFoolsMate(me);
  return gameId;
}

test('the lobby offers Play vs computer; the setup lists eight levels and Custom', async ({
  extraPlayer,
}) => {
  const me = await extraPlayer();
  await me.lobby.goto();
  await expect(me.page.getByRole('heading', { name: 'Play vs computer' })).toBeVisible();

  await me.page.getByRole('link', { name: 'Choose a level' }).click();

  await me.botSetup.expectOpen();
  await expect(me.botSetup.opponents.getByRole('radio')).toHaveCount(9);
  await expect(me.botSetup.character(JUNO)).toHaveAccessibleName('Juno, Level 3, about 1200 Elo');
});

test("as White: the bot answers and mates with Fool's mate, with no crash and no draw offers", async ({
  extraPlayer,
}) => {
  const me = await extraPlayer();
  const crashes: Error[] = [];
  me.page.on('pageerror', (error) => crashes.push(error));
  await me.botSetup.startGame(JUNO, 'White');
  await me.game.expectOpponent(JUNO_IN_GAME);
  await me.game.expectNoDrawOffer();

  await loseToFoolsMate(me);

  expect(crashes).toEqual([]);
});

test('the result panel offers Analyse for this game', async ({ extraPlayer }) => {
  const me = await extraPlayer();

  const gameId = await lostGame(me);

  await expect(me.game.gameOver.getByRole('link', { name: 'Analyse' })).toHaveAttribute(
    'href',
    `/past-games/${gameId}/analysis`,
  );
});

test('Play again starts a new game at once, with the same character and colour', async ({
  extraPlayer,
}) => {
  const me = await extraPlayer();
  const lost = await lostGame(me);

  await me.game.playAgain(lost);

  await me.game.expectOpponent(JUNO_IN_GAME);
  await me.game.expectYourMove();
});

test('a takeback undoes your move and the reply, and makes the game assisted', async ({
  extraPlayer,
}) => {
  const me = await extraPlayer();
  await me.botSetup.startGame(JUNO, 'White');
  await playAndWait(me, ['b1', 'c3'], 'e5', 'bP');

  await me.game.takeBack(1);

  await me.game.expectPieceOn('b1', 'wN');
  await me.game.expectPieceOn('e7', 'bP');
  await me.game.expectAssisted();
});

test('an assisted game’s result says it is not counted, and why', async ({ extraPlayer }) => {
  const me = await extraPlayer();
  await me.botSetup.startGame(JUNO, 'White');
  await playAndWait(me, ['b1', 'c3'], 'e5', 'bP');
  await me.game.takeBack(1);

  await me.game.resign();

  await me.game.expectResult('Juno wins', 'You resigned.');
  await expect(me.game.gameOver).toContainText(
    'Assisted game: not counted (played with 1 takeback)',
  );
});

// A new account: the record must count these games only.
test('history: bot games under Computer, the assisted one marked; none under People; the record counts the mate only', async ({
  extraPlayer,
}) => {
  const me = await extraPlayer({ fresh: true });
  const lost = await lostGame(me);
  const assisted = await me.game.playAgain(lost);
  await playAndWait(me, ['b1', 'c3'], 'e5', 'bP');
  await me.game.takeBack(1);
  await me.game.resign();
  await me.game.expectResult('Juno wins', 'You resigned.');

  await me.pastGames.expectGame(lost, {
    outcome: 'Lost',
    opponent: JUNO_IN_GAME,
    reason: 'Checkmate',
  });
  await me.pastGames.openWith(assisted);
  await me.pastGames.filterOpponent('Computer');
  await expect(me.pastGames.row(lost)).toBeVisible();
  await expect(me.pastGames.row(assisted)).toContainText('Assisted');
  await expect(me.pastGames.row(lost)).not.toContainText('Assisted');
  await me.pastGames.filterOpponent('People');
  await expect(me.pastGames.row(lost)).toHaveCount(0);
  await expect(me.pastGames.row(assisted)).toHaveCount(0);
  await me.pastGames.expectComputerRecord({ games: 1, won: 0, lost: 1, drawn: 0 });
  await expect(me.pastGames.record).toHaveCount(0);
});

test('as Black: the bot makes the first move by itself, and answers yours', async ({
  extraPlayer,
}) => {
  const me = await extraPlayer();

  await me.botSetup.startGame(JUNO, 'Black');

  // The fake engine's first legal move for White: a3.
  await me.game.expectPieceOn('a3', 'wP');
  await me.game.expectEmpty('a2');
  await me.game.expectYourMove();
  await playAndWait(me, ['e7', 'e5'], 'a2', 'wR');
  await me.game.expectNoDrawOffer();
});

test('the first hint asks first, and makes the game assisted', async ({ extraPlayer }) => {
  const me = await extraPlayer();
  await me.botSetup.startGame(JUNO, 'White');

  await me.game.useHint(3); // asks first

  await me.game.expectAssisted();
});

test('three hints per game, then none left: the button says so and is disabled', async ({
  extraPlayer,
}) => {
  const me = await extraPlayer();
  await me.botSetup.startGame(JUNO, 'White');
  await me.game.useHint(3);
  await playAndWait(me, ['b1', 'c3'], 'e5', 'bP');
  await me.game.useHint(2); // no question: already assisted
  await playAndWait(me, ['d2', 'd3'], 'h4', 'bQ');

  await me.game.useHint(1);
  await playAndWait(me, ['c1', 'e3'], 'a5', 'bP');

  await me.game.expectYourMove();
  await expect(me.game.hintButton()).toHaveAccessibleName('Hint (0 left)');
  await expect(me.game.hintButton()).toBeDisabled();
});

test('a game with hints is not counted, and the result says why', async ({ extraPlayer }) => {
  const me = await extraPlayer();
  await me.botSetup.startGame(JUNO, 'White');
  await me.game.useHint(3);

  await me.game.resign();

  await expect(me.game.gameOver).toContainText('Assisted game: not counted');
});

// One game per player (backend #175, frontend #183).
test('in a game against the computer, the lobby’s card offers Continue to it', async ({
  extraPlayer,
}) => {
  const me = await extraPlayer();
  const gameId = await me.botSetup.startGame(JUNO, 'White');
  await me.game.play(['e2', 'e4']);
  await me.game.expectPieceOn('e5', 'bP');

  await me.lobby.goto();

  await expect(me.page.getByRole('link', { name: 'Continue', exact: true })).toHaveAttribute(
    'href',
    `/game/${gameId}`,
  );
});

test('in a game against the computer, the setup refuses a new one and leads to yours', async ({
  extraPlayer,
}) => {
  const me = await extraPlayer();
  const gameId = await me.botSetup.startGame(JUNO, 'White');
  await me.game.play(['e2', 'e4']);
  await me.game.expectPieceOn('e5', 'bP');
  await me.botSetup.goto();

  await me.botSetup.choose(JUNO, 'White');
  await me.botSetup.expectAlreadyPlaying(gameId);
  await me.page.getByRole('link', { name: 'Go to your game' }).click();

  await expect(me.page).toHaveURL(new RegExp(`/game/${gameId}$`));
  await me.game.expectPieceOn('e4', 'wP');
  await me.game.expectPieceOn('e5', 'bP');
});

/** Lost to Fool's mate, then its analysis open and done. */
async function analysedGame(me: Player): Promise<string> {
  const gameId = await lostGame(me);
  await me.page.goto(`/past-games/${gameId}`);
  await me.pastGames.expectSavedGameOpen(gameId);
  await me.analysis.openFromReplay(gameId);
  await me.analysis.expectDone();
  return gameId;
}

test('analysis: Stockfish on the device calls g4 a blunder and the mate the best move', async ({
  extraPlayer,
}) => {
  const me = await extraPlayer();

  await analysedGame(me);

  await expect(me.analysis.move('Move 3: White g4, Blunder')).toBeVisible();
  await expect(me.analysis.move('Move 4: Black Qh4#, Best')).toBeVisible();
  await expect(me.page.getByRole('region', { name: /accuracy$/ })).toHaveCount(2);
});

test('analysis opens on the final position; a tap on the graph opens move 1', async ({
  extraPlayer,
}) => {
  const me = await extraPlayer();
  await analysedGame(me);
  await expect(me.analysis.verdict()).toContainText('4. Qh4#');

  await me.analysis.pickOnGraph(1);

  await expect(me.analysis.verdict()).toContainText('1. f3');
  await expect(me.analysis.move(/^Move 1: White f3/)).toHaveAttribute('aria-current', 'step');
});

test('reopening an analysis is instant: it is saved on this device', async ({ extraPlayer }) => {
  const me = await extraPlayer();
  await analysedGame(me);

  await me.page.reload();

  await expect(me.page.getByText(/saved on this device/)).toBeVisible();
});
