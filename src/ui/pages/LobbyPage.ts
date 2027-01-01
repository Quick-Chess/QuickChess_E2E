/** "/lobby": create a game (choosing a colour) or join one by its id or link. */
import { expect, type Page } from '@playwright/test';
import type { Side } from '#src/data/accounts.ts';

const GAME_URL = /\/game\/([A-Za-z0-9]{8})$/;

export class LobbyPage {
  constructor(private readonly page: Page) {}

  async goto(): Promise<void> {
    await this.page.goto('/lobby');
    await this.expectOpen();
  }

  async expectOpen(): Promise<void> {
    await expect(this.page.getByRole('heading', { name: 'Lobby' })).toBeVisible();
  }

  /** The Private game card's Spectators switch (frontend #204): On by default. */
  spectatorsSwitch() {
    return this.page.getByRole('switch', { name: 'Spectators' });
  }

  /**
   * Creates a Private game with yourself as `side` (or a random colour); returns its id.
   * `spectators`: On (anyone signed in may watch, and replay it) or Off (only the players,
   * backend #201). Left out: the page's default, which must be On (frontend #204).
   */
  async createGame(
    side: Side | 'random',
    { spectators }: { spectators?: boolean } = {},
  ): Promise<string> {
    const label = { white: 'White', black: 'Black', random: 'Random' }[side];
    const option = this.page.getByRole('button', { name: new RegExp(`${label}$`) });
    await option.click();
    await expect(option).toHaveAttribute('aria-pressed', 'true');
    const toggle = this.spectatorsSwitch();
    await expect(toggle).toHaveAttribute('aria-checked', 'true');
    if (spectators === false) await toggle.click();
    await expect(toggle).toHaveAttribute('aria-checked', String(spectators ?? true));
    await this.page.getByRole('button', { name: 'Create game' }).click();
    await expect(this.page).toHaveURL(GAME_URL);
    const id = GAME_URL.exec(this.page.url())?.[1];
    if (!id) throw new Error(`No game id in ${this.page.url()}`);
    return id;
  }

  /** Types the id (or a pasted link) into "Have a code?" and presses Join. */
  async tryJoin(gameIdOrLink: string): Promise<void> {
    await this.page.getByLabel('Game ID or link').fill(gameIdOrLink);
    await this.page.getByRole('button', { name: 'Join game' }).click();
  }

  /**
   * Joins by the id (or a pasted link): the game page opens and asks first (backend #222), and
   * **Join as player** is pressed.
   */
  async join(gameIdOrLink: string): Promise<void> {
    await this.tryJoin(gameIdOrLink);
    await expect(this.page).toHaveURL(GAME_URL);
    await this.page.getByRole('button', { name: 'Join as player' }).click();
  }

  async expectJoinError(message: string): Promise<void> {
    await expect(this.page.getByRole('alert').filter({ hasText: message })).toBeVisible();
  }

  /**
   * Presses Play (Quick-Chess/QuickChess_Backend#242): the game page opens, matched (the board)
   * or searching. Returns the game's id.
   */
  async play(): Promise<string> {
    await this.page.getByRole('button', { name: 'Play', exact: true }).click();
    await expect(this.page).toHaveURL(GAME_URL);
    const id = GAME_URL.exec(this.page.url())?.[1];
    if (!id) throw new Error(`No game id in ${this.page.url()}`);
    return id;
  }

  /** The one-time line at the top of the lobby, e.g. "Search cancelled." (frontend #202). */
  notice(text: string) {
    return this.page.getByText(text, { exact: true });
  }

  /** Your game's card in "Your current game" (one at most, backend #175). */
  currentGame(gameId: string) {
    return this.page.locator(`a[href="/game/${gameId}"]`);
  }
}
