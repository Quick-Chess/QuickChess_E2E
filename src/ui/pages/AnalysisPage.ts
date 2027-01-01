/**
 * "/past-games/<id>/analysis" (frontend #130): Stockfish on the device goes through every move,
 * then the graph, each move's classification, accuracy and key moments. The real engine runs in
 * the browser (WebAssembly); a short game takes a few seconds.
 */
import { expect, type Locator, type Page } from '@playwright/test';

export class AnalysisPage {
  readonly graph: Locator;

  constructor(private readonly page: Page) {
    this.graph = page.getByRole('img', { name: /Evaluation graph/ });
  }

  /** From the replay: "Analyse this game". */
  async openFromReplay(gameId: string): Promise<void> {
    await this.page.getByRole('link', { name: 'Analyse this game' }).click();
    await expect(this.page).toHaveURL(new RegExp(`/past-games/${gameId}/analysis$`));
    await expect(this.page.getByRole('heading', { name: 'Analysis' })).toBeVisible();
  }

  /** The engine has gone through every position ("Analysed: depth 14 or 0.3 s per move."). */
  async expectDone(): Promise<void> {
    await expect(this.page.getByText(/^Analysed: /)).toBeVisible({ timeout: 60_000 });
  }

  /** A move in the move list, with its classification: "Move 3: White g4, Blunder". */
  move(label: string | RegExp): Locator {
    return this.page
      .getByRole('list', { name: 'Moves with their classifications' })
      .getByRole('button', { name: label });
  }

  /** The verdict under the board: what the shown move was ("3. g4 ?? Blunder …"). */
  verdict(): Locator {
    return this.page.locator('[aria-live="polite"]', { hasText: /^(Start position|\d+\. )/ });
  }

  /** A tap on the graph at a position (ply n = after move n). */
  async pickOnGraph(ply: number): Promise<void> {
    await this.graph.locator(`rect[data-ply="${ply}"]`).click();
  }
}
