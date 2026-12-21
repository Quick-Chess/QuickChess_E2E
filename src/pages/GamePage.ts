/**
 * "/game/<id>": the board, the status line, draw / resign, and the game-over panel.
 *
 * Moves are made by clicking the from- and to-squares (react-chessboard marks each square with
 * data-square="e2"), the way a player taps on a phone. Before moving, the page waits until it
 * says it's your move, so a click never races the opponent's move arriving.
 */
import { expect, type Locator, type Page } from '@playwright/test';
import type { Move, Square } from '../chess.ts';

export class GamePage {
  readonly board: Locator;
  readonly gameOver: Locator;

  constructor(private readonly page: Page) {
    this.board = page.getByTestId('board');
    this.gameOver = page.getByRole('alertdialog', { name: 'Game over' });
  }

  async goto(gameId: string): Promise<void> {
    await this.page.goto(`/game/${gameId}`);
    await expect(this.board).toBeVisible();
  }

  square(square: Square): Locator {
    return this.board.locator(`[data-square="${square}"]`);
  }

  /** The status line above the board ("Your move.", "Waiting for an opponent…", …). */
  status(text: string | RegExp): Locator {
    return this.page.getByText(text, { exact: typeof text === 'string' });
  }

  async expectWaitingForOpponent(): Promise<void> {
    await expect(this.status('Waiting for an opponent. Send them the link.')).toBeVisible();
  }

  async expectYourMove(): Promise<void> {
    await expect(
      this.status(/^(Your move\.|Check! Your king is attacked\. Your move\.)$/),
    ).toBeVisible();
  }

  /** Waits for your turn, plays the move, and checks the piece landed. */
  async play([from, to]: Move): Promise<void> {
    await this.expectYourMove();
    await expect(this.square(from).locator('[data-piece]')).toHaveCount(1);
    await this.square(from).click();
    await this.square(to).click();
    await expect(this.square(to).locator('[data-piece]')).toHaveCount(1);
    await expect(this.square(from).locator('[data-piece]')).toHaveCount(0);
  }

  /** The other player's move has arrived on this board. */
  async expectPieceOn(square: Square, piece: string): Promise<void> {
    await expect(this.square(square).locator(`[data-piece="${piece}"]`)).toHaveCount(1);
  }

  async expectResult(headline: string, reason: string): Promise<void> {
    await expect(this.gameOver).toBeVisible();
    await expect(this.gameOver).toContainText(headline);
    await expect(this.gameOver).toContainText(reason);
  }

  async resign(): Promise<void> {
    await this.page
      .getByRole('toolbar', { name: 'Game actions' })
      .getByRole('button', { name: 'Resign' })
      .click();
    const confirm = this.page.getByRole('alertdialog', { name: 'Resign this game?' });
    await expect(confirm).toBeVisible();
    await confirm.getByRole('button', { name: 'Yes, resign' }).click();
  }

  async offerDraw(): Promise<void> {
    await this.page.getByRole('button', { name: 'Offer draw' }).click();
    await expect(this.status('You offered a draw. Waiting for an answer…')).toBeVisible();
  }

  async acceptDraw(): Promise<void> {
    await expect(this.status('Your opponent offers a draw.')).toBeVisible();
    await this.page.getByRole('button', { name: 'Accept' }).click();
  }
}
