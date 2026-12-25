/**
 * "/past-games": your finished games, newest first, and "/past-games/<id>": the replay.
 *
 * A finished game is saved in the background, so it can appear a moment after the game ends:
 * the list is reloaded until the game shows up (expect.toPass), never waited for blindly.
 */
import { expect, type Locator, type Page } from '@playwright/test';

export type Outcome = 'Won' | 'Lost' | 'Draw';

export class PastGamesPage {
  constructor(private readonly page: Page) {}

  row(gameId: string): Locator {
    return this.page.locator(`a[href="/past-games/${gameId}"]`);
  }

  /** Opens Past games and waits until `gameId` is listed (it is saved in the background). */
  async openWith(gameId: string): Promise<Locator> {
    await expect(async () => {
      await this.page.goto('/past-games');
      await expect(this.page.getByRole('heading', { name: 'Past games' })).toBeVisible();
      await expect(this.row(gameId)).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 30_000 });
    return this.row(gameId);
  }

  /**
   * "/past-games/<id>" shows this saved game. The game is saved in the background, so a page
   * opened in the moment before the save says "Game not found. Try refreshing the page.": it is
   * reloaded, as a player would (backend #177).
   */
  async expectSavedGameOpen(gameId: string): Promise<void> {
    await expect(this.page).toHaveURL(new RegExp(`/past-games/${gameId}$`));
    const heading = this.page.getByRole('heading', { name: `Game ${gameId}` });
    await expect(async () => {
      if (await this.page.getByText('Game not found. Try refreshing the page.').isVisible()) {
        await this.page.reload();
      }
      await expect(heading).toBeVisible({ timeout: 2_000 });
      // The heading shows even beside "Game not found": the board only once the game is loaded.
      await expect(this.page.getByTestId('board')).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 30_000 });
  }

  /** Shows only Won / Lost / Drawn games (or All again). */
  async filter(label: 'All' | 'Won' | 'Lost' | 'Drawn'): Promise<void> {
    const group = this.page.getByRole('group', { name: 'Filter by result' });
    await group.getByRole('button', { name: label, exact: true }).click();
    await expect(group.getByRole('button', { name: label, exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  }

  /** Shows only games against people or the computer (or All again). */
  async filterOpponent(label: 'All' | 'People' | 'Computer'): Promise<void> {
    const group = this.page.getByRole('group', { name: 'Filter by opponent' });
    await group.getByRole('button', { name: label, exact: true }).click();
    await expect(group.getByRole('button', { name: label, exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  }

  /** "Your record vs computer": counted bot games only (no assisted or aborted ones). */
  async expectComputerRecord(record: { games: number; won: number; lost: number; drawn: number }) {
    const card = this.page.locator('[aria-label="Your record vs computer"]');
    const text = new RegExp(
      `^vs computer\\s*${record.games}\\s*Games\\s*${record.won}\\s*Won\\s*${record.lost}\\s*Lost\\s*${record.drawn}\\s*Drawn$`,
    );
    await expect(async () => {
      await this.page.goto('/past-games');
      await expect(card).toHaveText(text, { timeout: 2_000 });
    }).toPass({ timeout: 30_000 });
  }

  async expectGame(
    gameId: string,
    { outcome, opponent, reason }: { outcome: Outcome; opponent: string; reason: string },
  ): Promise<void> {
    const row = await this.openWith(gameId);
    await expect(row).toContainText(outcome);
    await expect(row).toContainText(`vs ${opponent}`);
    await expect(row).toContainText(reason);
  }

  /**
   * "Your record" against people, above the list: games, won, lost, drawn (hidden before the first
   * game). The frontend now shows two cards, vs people and vs computer (frontend #61); until that
   * is on its `main`, the single record is found too (#28).
   */
  get record(): Locator {
    return this.page.locator('[aria-label="Your record vs people"], [aria-label="Your record"]');
  }

  /** Reloads Past games until "Your record" shows these numbers (games are saved in the background). */
  async expectRecord(record: { games: number; won: number; lost: number; drawn: number }) {
    const text = new RegExp(
      // The card starts with its title, "vs people".
      `^(?:vs people\\s*)?${record.games}\\s*Games\\s*${record.won}\\s*Won\\s*${record.lost}\\s*Lost\\s*${record.drawn}\\s*Drawn$`,
    );
    await expect(async () => {
      await this.page.goto('/past-games');
      await expect(this.record).toHaveText(text, { timeout: 2_000 });
    }).toPass({ timeout: 30_000 });
  }

  /** The replay's step buttons (First position, Previous move, Next move, Last position). */
  step(name: 'First position' | 'Previous move' | 'Next move' | 'Last position'): Locator {
    return this.page.getByRole('button', { name, exact: true });
  }

  /** A move in the replay's move list, by number (1 = White's first). */
  replayMove(ply: number): Locator {
    return this.page.getByRole('list', { name: 'Moves' }).getByRole('button', {
      name: new RegExp(`^Move ${ply}: `),
    });
  }

  /** Opens the replay from the list and checks its moves. */
  async expectReplay(gameId: string, san: readonly string[]): Promise<void> {
    await this.row(gameId).click();
    await expect(this.page).toHaveURL(new RegExp(`/past-games/${gameId}$`));
    await expect(this.page.getByTestId('board')).toBeVisible();
    for (const move of san) {
      await expect(this.page.getByText(move, { exact: true }).first()).toBeVisible();
    }
  }
}
