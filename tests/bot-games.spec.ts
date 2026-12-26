/**
 * Play vs computer (QuickChess_E2E#14; backend #16, frontend #9).
 *
 * The backend runs with the fake engine and a fixed line (e2e.yml: BOT_ENGINE=fake,
 * BOT_FAKE_LINE=e7e5,d8h4): the bot's n-th move is the line's n-th move while it is legal, then
 * the first legal move in alphabetical order (a2a3, a7a5, …). So as Black it answers 1. f3 with
 * e5 and 2. g4 with Qh4#, and as White it opens with a3. Hints come from the same fake engine.
 *
 * Every test here plays on a throwaway account of its own (extraPlayer).
 *
 * Analysis (frontend #130) uses the real Stockfish in the browser (WebAssembly, from the
 * frontend's build): Fool's mate has 5 positions, a few seconds.
 */
import type { Move } from '../src/chess.ts';
import { FOOLS_MATE } from '../src/chess.ts';
import { expect, test, type Player } from '../src/fixtures.ts';

/** Juno, level 3: "Juno · Level 3" in the game, "Juno · Level 3 (≈1000)" in Past games. */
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

test('the lobby offers Play vs computer; the setup lists the characters', async ({
  extraPlayer,
}) => {
  const me = await extraPlayer();
  await me.lobby.goto();
  await expect(me.page.getByRole('heading', { name: 'Play vs computer' })).toBeVisible();
  await me.page.getByRole('link', { name: 'Choose a level' }).click();

  await me.botSetup.expectOpen();
  // Eight levels and Custom.
  await expect(me.botSetup.opponents.getByRole('radio')).toHaveCount(9);
  await expect(me.botSetup.character(JUNO)).toHaveAccessibleName('Juno, Level 3, about 1000 Elo');
});

test("as White: the bot answers, mates with Fool's mate; Play again keeps the settings; then history", async ({
  extraPlayer,
}) => {
  const me = await extraPlayer();
  const crashes: Error[] = [];
  me.page.on('pageerror', (error) => crashes.push(error));

  const lost = await me.botSetup.startGame(JUNO, 'White');
  await me.game.expectOpponent(JUNO_IN_GAME);
  await me.game.expectNoDrawOffer();
  await loseToFoolsMate(me);
  // The bot game's result panel: Play again, Analyse; no rematch.
  await expect(me.game.gameOver.getByRole('link', { name: 'Analyse' })).toHaveAttribute(
    'href',
    `/past-games/${lost}/analysis`,
  );

  // Play again: the same character and colour, at once.
  const second = await me.game.playAgain(lost);
  await me.game.expectOpponent(JUNO_IN_GAME);
  await me.game.expectYourMove();

  // A takeback makes it assisted; then resign.
  await playAndWait(me, ['b1', 'c3'], 'e5', 'bP');
  await me.game.takeBack(1);
  await me.game.expectPieceOn('b1', 'wN');
  await me.game.expectPieceOn('e7', 'bP');
  await me.game.expectAssisted();
  await me.game.resign();
  await me.game.expectResult('Juno wins', 'You resigned.');
  await expect(me.game.gameOver).toContainText(
    'Assisted game: not counted (played with 1 takeback)',
  );
  expect(crashes).toEqual([]);

  // History: both games under Computer, the second marked Assisted; none under People.
  await me.pastGames.expectGame(lost, {
    outcome: 'Lost',
    opponent: JUNO_IN_GAME,
    reason: 'Checkmate',
  });
  await me.pastGames.openWith(second);
  await me.pastGames.filterOpponent('Computer');
  await expect(me.pastGames.row(lost)).toBeVisible();
  await expect(me.pastGames.row(second)).toContainText('Assisted');
  await expect(me.pastGames.row(lost)).not.toContainText('Assisted');
  await me.pastGames.filterOpponent('People');
  await expect(me.pastGames.row(lost)).toHaveCount(0);
  await expect(me.pastGames.row(second)).toHaveCount(0);
  // The record counts the mate only (the assisted game doesn't count); nothing vs people.
  await me.pastGames.expectComputerRecord({ games: 1, won: 0, lost: 1, drawn: 0 });
  await expect(me.pastGames.record).toHaveCount(0);
});

test('as Black: the bot makes the first move by itself', async ({ extraPlayer }) => {
  const me = await extraPlayer();
  await me.botSetup.startGame(JUNO, 'Black');
  // The fake engine's first legal move for White: a3.
  await me.game.expectPieceOn('a3', 'wP');
  await me.game.expectEmpty('a2');
  await me.game.expectYourMove();
  await playAndWait(me, ['e7', 'e5'], 'a2', 'wR');
  await me.game.expectNoDrawOffer();
  await me.game.resign();
  await me.game.expectResult('Juno wins', 'You resigned.');
});

test('hints: the first asks, three per game, then none left; the game is assisted', async ({
  extraPlayer,
}) => {
  const me = await extraPlayer();
  await me.botSetup.startGame(JUNO, 'White');

  await me.game.useHint(3); // asks first
  await me.game.expectAssisted();
  await playAndWait(me, ['b1', 'c3'], 'e5', 'bP');
  await me.game.useHint(2); // no question: already assisted
  await playAndWait(me, ['d2', 'd3'], 'h4', 'bQ');
  await me.game.useHint(1);
  await playAndWait(me, ['c1', 'e3'], 'a5', 'bP');

  // None left: the button says so and can't be used.
  await me.game.expectYourMove();
  await expect(me.game.hintButton()).toHaveAccessibleName('Hint (0 left)');
  await expect(me.game.hintButton()).toBeDisabled();

  await me.game.resign();
  await expect(me.game.gameOver).toContainText('Assisted game: not counted (played with 3 hints)');
});

// On hold for the switch to one game per player (backend #175): the Continue links read
// GET /me/games and BOT_GAME_LIMIT, which become GET /me/game and GAME_IN_PROGRESS, so the old
// website can't show them with the new backend until frontend #183. #62 turns it back on.
test.fixme('already in a game against the computer: the lobby and the setup lead back to it', async ({
  extraPlayer,
}) => {
  const me = await extraPlayer();
  const gameId = await me.botSetup.startGame(JUNO, 'White');
  await me.game.play(['e2', 'e4']);
  await me.game.expectPieceOn('e5', 'bP');

  await me.lobby.goto();
  // The Play vs computer card offers Continue instead of a new game (one at a time).
  await expect(me.page.getByRole('link', { name: 'Continue', exact: true })).toHaveAttribute(
    'href',
    `/game/${gameId}`,
  );

  await me.botSetup.goto();
  await me.botSetup.choose(JUNO, 'White');
  await me.botSetup.expectAlreadyPlaying(gameId);
  await me.page.getByRole('link', { name: 'Continue that game' }).click();
  await expect(me.page).toHaveURL(new RegExp(`/game/${gameId}$`));
  await me.game.expectPieceOn('e4', 'wP');
  await me.game.expectPieceOn('e5', 'bP');
  await me.game.resign();
  await me.game.expectResult('Juno wins', 'You resigned.');
});

test("analysis: Stockfish on the device classifies Fool's mate; the graph opens a move", async ({
  extraPlayer,
}) => {
  const me = await extraPlayer();
  const gameId = await me.botSetup.startGame(JUNO, 'White');
  await loseToFoolsMate(me);

  await me.page.goto(`/past-games/${gameId}`);
  await me.pastGames.expectSavedGameOpen(gameId);
  await me.analysis.openFromReplay(gameId);
  await me.analysis.expectDone();

  // g4 allows mate in one: a blunder; the mate itself is the best move.
  await expect(me.analysis.move('Move 3: White g4, Blunder')).toBeVisible();
  await expect(me.analysis.move('Move 4: Black Qh4#, Best')).toBeVisible();
  await expect(me.page.getByRole('region', { name: /accuracy$/ })).toHaveCount(2);

  // Opens on the final position; a tap on the graph opens move 1.
  await expect(me.analysis.verdict()).toContainText('4. Qh4#');
  await me.analysis.pickOnGraph(1);
  await expect(me.analysis.verdict()).toContainText('1. f3');
  await expect(me.analysis.move(/^Move 1: White f3/)).toHaveAttribute('aria-current', 'step');

  // Reopening is instant: the result is saved on this device.
  await me.page.reload();
  await expect(me.page.getByText(/saved on this device/)).toBeVisible();
});
