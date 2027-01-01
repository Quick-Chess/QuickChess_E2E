/**
 * "/game/<id>": the board, the status line, draw / resign, and the game-over panel (backend #177:
 * the result, "View board" and "Back to lobby"; no rematch).
 *
 * Moves are made by clicking (or, on a touch screen, tapping) the from- and to-squares
 * (react-chessboard marks each square with data-square="e2"), the way a player does on a phone.
 * Before moving, the page waits until it says it's your move, so a click never races the
 * opponent's move arriving.
 */
import { expect, type Locator, type Page } from '@playwright/test';
import type { Move, Square } from '#src/data/chess.ts';

export type PromotionChoice = 'Queen' | 'Rook' | 'Bishop' | 'Knight';

const YOUR_MOVE = /^(Your move\.|Check! Your king is attacked\. Your move\.)$/;
const GAME_URL = /\/game\/([A-Za-z0-9]{8})$/;

export class GamePage {
  readonly board: Locator;
  readonly gameOver: Locator;
  readonly actions: Locator;

  constructor(
    private readonly page: Page,
    /** Tap instead of click (touch screens). */
    private readonly touch = false,
  ) {
    this.board = page.getByTestId('board');
    this.gameOver = page.getByRole('alertdialog', { name: 'Game over' });
    this.actions = page.getByRole('toolbar', { name: 'Game actions' });
  }

  /**
   * Opens the game. Someone who isn't one of its players is asked first (backend #222): a waiting
   * game's **Join as player** is pressed.
   */
  async goto(gameId: string): Promise<void> {
    await this.page.goto(`/game/${gameId}`);
    await this.joinIfAsked();
    await expect(this.board).toBeVisible();
  }

  /** "Join this game?" on screen: press Join as player. A player's game: nothing. */
  async joinIfAsked(): Promise<void> {
    const join = this.page.getByRole('button', { name: 'Join as player' });
    await expect(this.board.or(join).first()).toBeVisible();
    if (await join.isVisible()) await join.click();
  }

  /**
   * Opens a game being played with Spectators On by its link: watched at once, with no "Watch this
   * game?" card (frontend #208).
   */
  async watch(gameId: string): Promise<void> {
    await this.page.goto(`/game/${gameId}`);
    await expect(this.page.getByText('You’re watching this game.')).toBeVisible();
    await expect(this.page.getByRole('heading', { name: 'Watch this game?' })).toHaveCount(0);
  }

  /** The id of the game on screen. */
  gameId(): string {
    const id = GAME_URL.exec(this.page.url())?.[1];
    if (!id) throw new Error(`Not on a game page: ${this.page.url()}`);
    return id;
  }

  square(square: Square): Locator {
    return this.board.locator(`[data-square="${square}"]`);
  }

  piece(square: Square): Locator {
    return this.square(square).locator('[data-piece]');
  }

  /** The status line above the board ("Your move.", "Waiting for an opponent…", …). */
  status(text: string | RegExp): Locator {
    return this.page.getByText(text, { exact: typeof text === 'string' });
  }

  private async press(target: Locator): Promise<void> {
    if (this.touch) await target.tap();
    else await target.click();
  }

  /** A Play search (backend #242, frontend #202): no board, the countdown, Cancel search. */
  async expectSearching(): Promise<void> {
    await expect(this.page.getByText('Searching for an opponent…')).toBeVisible();
    await expect(this.page.getByRole('button', { name: 'Cancel search' })).toBeVisible();
    await expect(this.board).toHaveCount(0);
  }

  /** The searching screen's countdown, e.g. "4:59". */
  searchCountdown(): Locator {
    return this.page.getByText(/^\d+:\d{2}$/);
  }

  /** Matched: the board, and whose move it is. Returns your colour (White moves first). */
  async expectMatched(): Promise<'white' | 'black'> {
    await expect(this.board).toBeVisible();
    const yourMove = this.status(YOUR_MOVE);
    const theirMove = this.status('White to move.');
    await expect(yourMove.or(theirMove).first()).toBeVisible();
    return (await yourMove.isVisible()) ? 'white' : 'black';
  }

  /** "Cancel search" / "Cancel game" on a waiting game (frontend #202). */
  cancelButton(kind: 'search' | 'game'): Locator {
    return this.page.getByRole('button', {
      name: kind === 'search' ? 'Cancel search' : 'Cancel game',
    });
  }

  async expectWaitingForOpponent(): Promise<void> {
    await expect(this.status('Waiting for an opponent. Send them the link.')).toBeVisible();
  }

  async expectYourMove(): Promise<void> {
    await expect(this.status(YOUR_MOVE)).toBeVisible();
  }

  /** It's the other player's turn: "<Colour> to move." */
  async expectOpponentToMove(colour: 'White' | 'Black'): Promise<void> {
    await expect(this.status(`${colour} to move.`)).toBeVisible();
  }

  async expectInCheck(): Promise<void> {
    await expect(this.status('Check! Your king is attacked. Your move.')).toBeVisible();
  }

  /** Waits for your turn, plays the move, and checks the piece landed. */
  async play([from, to]: Move): Promise<void> {
    await this.expectYourMove();
    await expect(this.piece(from)).toHaveCount(1);
    await this.press(this.square(from));
    await this.press(this.square(to));
    await expect(this.piece(to)).toHaveCount(1);
    await expect(this.piece(from)).toHaveCount(0);
  }

  /**
   * Moves a pawn to the last rank and picks the piece it becomes in the "Promote to" chooser.
   */
  async promote([from, to]: Move, piece: PromotionChoice): Promise<void> {
    await this.expectYourMove();
    await this.press(this.square(from));
    await this.press(this.square(to));
    await expect(this.promotionChooser).toBeVisible();
    await this.press(this.promotionChooser.getByRole('button', { name: piece, exact: true }));
    await expect(this.promotionChooser).toBeHidden();
    await expect(this.piece(from)).toHaveCount(0);
  }

  /** The "Promote to" chooser over the board. */
  get promotionChooser(): Locator {
    return this.board
      .locator('div', { has: this.page.getByText('Promote to', { exact: true }) })
      .last();
  }

  /** Tries a move without expecting it to work (illegal moves, the wrong turn). */
  async attempt([from, to]: Move): Promise<void> {
    await this.press(this.square(from));
    await this.press(this.square(to));
  }

  /** The other player's move has arrived on this board. */
  async expectPieceOn(square: Square, piece: string): Promise<void> {
    await expect(this.square(square).locator(`[data-piece="${piece}"]`)).toHaveCount(1);
  }

  async expectEmpty(square: Square): Promise<void> {
    await expect(this.piece(square)).toHaveCount(0);
  }

  async expectResult(headline: string, reason: string): Promise<void> {
    await expect(this.gameOver).toBeVisible();
    await expect(this.gameOver).toContainText(headline);
    await expect(this.gameOver).toContainText(reason);
  }

  /**
   * The game-over panel's actions: "View board" and "Back to lobby", plus "Copy replay link" for
   * a game with Spectators On (the default since frontend #204), nothing else: no rematch.
   */
  async expectResultActions({ spectators = true }: { spectators?: boolean } = {}): Promise<void> {
    await expect(this.gameOver.getByRole('button', { name: 'View board' })).toBeVisible();
    await expect(this.gameOver.getByRole('link', { name: 'Back to lobby' })).toBeVisible();
    const names = spectators ? ['Copy replay link', 'View board'] : ['View board'];
    await expect(this.gameOver.getByRole('button')).toHaveText(names);
    await expect(this.gameOver.getByText(/rematch|new game/i)).toHaveCount(0);
  }

  /** The panel says the game was saved (backend #221, frontend #195). */
  async expectSaved(): Promise<void> {
    await expect(this.gameOver.getByText('Saved in your past games.')).toBeVisible();
  }

  async viewBoard(): Promise<void> {
    await this.press(this.gameOver.getByRole('button', { name: 'View board' }));
  }

  /** A click on the dark area around the panel (over the board's corner). */
  async pressOutsideResult(): Promise<void> {
    if (this.touch) await this.gameOver.tap({ position: { x: 5, y: 5 } });
    else await this.gameOver.click({ position: { x: 5, y: 5 } });
  }

  async backToLobby(): Promise<void> {
    await this.press(this.gameOver.getByRole('link', { name: 'Back to lobby' }));
  }

  async resign(): Promise<void> {
    await this.press(this.actions.getByRole('button', { name: 'Resign' }));
    const confirm = this.page.getByRole('alertdialog', { name: 'Resign this game?' });
    await expect(confirm).toBeVisible();
    await this.press(confirm.getByRole('button', { name: 'Yes, resign' }));
  }

  async offerDraw(): Promise<void> {
    await this.press(this.page.getByRole('button', { name: 'Offer draw' }));
    await expect(this.status('You offered a draw. Waiting for an answer…')).toBeVisible();
  }

  async acceptDraw(): Promise<void> {
    await expect(this.status('Your opponent offers a draw.')).toBeVisible();
    await this.press(this.page.getByRole('button', { name: 'Accept' }));
  }

  async declineDraw(): Promise<void> {
    await expect(this.status('Your opponent offers a draw.')).toBeVisible();
    await this.press(this.page.getByRole('button', { name: 'Decline' }));
  }

  /** No draw offer is open: "Offer draw" is back. */
  async expectCanOfferDraw(): Promise<void> {
    await expect(this.page.getByRole('button', { name: 'Offer draw' })).toBeEnabled();
  }

  /**
   * Leaving the page asks first: "Leave the game?" (in progress) or "Leave and cancel this
   * game?" (nobody joined yet). Returns that dialog.
   */
  leaveDialog(kind: 'active' | 'waiting'): Locator {
    return this.page.getByRole('alertdialog', {
      name: kind === 'active' ? 'Leave the game?' : 'Leave and cancel this game?',
    });
  }

  /** The 60-second rule before White's first move: "Make your first move within 57 s, …". */
  firstMoveNotice(): Locator {
    return this.page.getByText(
      /(Make your first move|White must make their first move) within \d+ s/,
    );
  }

  async expectOpponentAway(colour: 'White' | 'Black'): Promise<void> {
    await expect(
      this.page.getByText(new RegExp(`^${colour} disconnected\\. Waiting for them to reconnect`)),
    ).toBeVisible();
  }

  async expectOpponentBack(colour: 'White' | 'Black'): Promise<void> {
    await expect(this.page.getByText(new RegExp(`^${colour} disconnected`))).toHaveCount(0);
  }

  // ── Games against the computer (QuickChess_E2E#14) ─────────────────────────────────

  /** The opponent's name above the board ("Juno · Level 3"). */
  async expectOpponent(name: string): Promise<void> {
    await expect(this.page.getByText(name, { exact: true }).first()).toBeVisible();
  }

  /** "Hint (3 left)". */
  hintButton(): Locator {
    return this.actions.getByRole('button', { name: /^Hint \(\d+ left\)/ });
  }

  /**
   * Uses a hint on your move: the first one asks "Use a hint?" (the game then won't count);
   * later ones don't (the game is already assisted). The hint is said in words.
   */
  async useHint(left: number): Promise<void> {
    await this.expectYourMove();
    await expect(this.hintButton()).toHaveAccessibleName(`Hint (${left} left)`);
    await this.press(this.hintButton());
    const question = this.page.getByRole('alertdialog', { name: 'Use a hint?' });
    if (left === 3) {
      await expect(question).toBeVisible();
      await this.press(question.getByRole('button', { name: 'Use hint' }));
    }
    await expect(question).toBeHidden();
    await expect(this.actions.getByText(/^Hint: /)).toBeVisible();
    await expect(this.hintButton()).toHaveAccessibleName(`Hint (${left - 1} left)`);
  }

  /** Take back: on your turn, the computer's reply and your move. Shows the new count. */
  async takeBack(count: number): Promise<void> {
    await this.press(this.actions.getByRole('button', { name: /Take back/ }));
    await expect(this.actions.getByText(`Takebacks: ${count}`)).toBeVisible();
  }

  /** The "Assisted" badge (takebacks or hints): the game won't count in the record. */
  async expectAssisted(): Promise<void> {
    await expect(this.page.getByText('Assisted', { exact: true }).first()).toBeVisible();
  }

  /** No draw offers against the computer (frontend #171, backend #185); Resign is there. */
  async expectNoDrawOffer(): Promise<void> {
    await expect(this.actions.getByRole('button', { name: 'Resign' })).toBeVisible();
    await expect(this.page.getByRole('button', { name: 'Offer draw' })).toHaveCount(0);
  }

  /** The result panel's Play again: a new game with the same settings. Returns its id. */
  async playAgain(previousId: string): Promise<string> {
    await this.press(this.gameOver.getByRole('button', { name: /Play again/ }));
    await expect(this.page).not.toHaveURL(new RegExp(`/game/${previousId}$`));
    await expect(this.page).toHaveURL(GAME_URL);
    await expect(this.board).toBeVisible();
    return this.gameId();
  }

  /** An error instead of the game (unknown id, game full, …). */
  async expectError(message: string): Promise<void> {
    await expect(this.page.getByText(message)).toBeVisible();
  }
}
