/**
 * "/play/computer": the opponent (a character), the colour, and Start game (frontend #59,
 * #127). Starting opens the game at once: the computer is always there.
 *
 * The character and colour inputs are radio buttons drawn as cards (visually hidden inputs):
 * they are checked through their labels, the way a player clicks the card.
 */
import { expect, type Locator, type Page } from '@playwright/test';

export type BotColour = 'White' | 'Black' | 'Random';

const GAME_URL = /\/game\/([A-Za-z0-9]{8})$/;

export class BotSetupPage {
  readonly opponents: Locator;
  readonly colours: Locator;

  constructor(private readonly page: Page) {
    this.opponents = page.getByRole('group', { name: 'Opponent' });
    this.colours = page.getByRole('group', { name: 'Play as' });
  }

  async goto(): Promise<void> {
    await this.page.goto('/play/computer');
    await this.expectOpen();
  }

  async expectOpen(): Promise<void> {
    await expect(this.opponents).toBeVisible();
    await expect(this.page.getByRole('button', { name: 'Start game' })).toBeEnabled();
  }

  /** A character by name ("Juno"): its radio is named "Juno, Level 3, about 1000 Elo". */
  character(name: string): Locator {
    return this.opponents.getByRole('radio', { name: new RegExp(`^${name}, `) });
  }

  async choose(name: string, colour: BotColour): Promise<void> {
    await this.check(this.character(name));
    await this.check(this.colours.getByRole('radio', { name: colour, exact: true }));
  }

  private async check(radio: Locator): Promise<void> {
    // The card around the input is its <label>.
    await radio.locator('xpath=ancestor::label[1]').click();
    await expect(radio).toBeChecked();
  }

  /** Start game: the game opens at once. Returns its id. */
  async start(): Promise<string> {
    await this.page.getByRole('button', { name: 'Start game' }).click();
    await expect(this.page).toHaveURL(GAME_URL);
    await expect(this.page.getByTestId('board')).toBeVisible();
    return GAME_URL.exec(this.page.url())![1]!;
  }

  /** Choose, start, and return the new game's id. */
  async startGame(name: string, colour: BotColour): Promise<string> {
    await this.goto();
    await this.choose(name, colour);
    return this.start();
  }

  /** Start game refused: you already have a game (one per player, backend #175); a link to it. */
  async expectAlreadyPlaying(gameId: string): Promise<void> {
    await this.page.getByRole('button', { name: 'Start game' }).click();
    await expect(this.page.getByRole('link', { name: 'Go to your game' })).toHaveAttribute(
      'href',
      `/game/${gameId}`,
    );
  }
}
