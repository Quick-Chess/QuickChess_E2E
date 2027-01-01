/**
 * Public games, part 2 (backend #202, frontend #182, E2E #58): after the game, its visibility; a
 * public game's replay for anyone signed in (no analysis); a player sent to their own Past games;
 * profiles reached by clicking a username, with Load more; a private game never listed. Each test
 * uses its own accounts (one game per player, backend #175).
 */
import { finishGame, signUpPlayer, type ApiPlayer } from '#src/api/client.ts';
import { FOOLS_MATE } from '#src/data/chess.ts';
import { expect, playMoves, startGame, test, type Player } from '#src/fixtures/ui.ts';
import type { Page } from '@playwright/test';

/** White creates a public game from the lobby; Black opens the link and joins. */
async function startPublicGame(white: Player, black: Player): Promise<string> {
  await white.lobby.goto();
  const gameId = await white.lobby.createGame('white', { spectators: true });
  await white.game.expectWaitingForOpponent();
  await black.page.goto(`/game/${gameId}`);
  await black.page.getByRole('button', { name: 'Join as player' }).click();
  await expect(black.game.board).toBeVisible();
  await white.game.expectYourMove();
  return gameId;
}

/**
 * Opens a public game's replay. The game is saved in the background: a page opened in the moment
 * before (after its one retry) says "This game isn’t available.", so it is reloaded.
 */
async function openReplay(page: Page, gameId: string, heading: string | RegExp): Promise<void> {
  await page.goto(`/games/${gameId}/replay`);
  await expect(async () => {
    if (await page.getByText('This game isn’t available.').isVisible()) await page.reload();
    await expect(page.getByRole('heading', { name: heading })).toBeVisible({ timeout: 3_000 });
  }).toPass({ timeout: 30_000 });
}

test('a public game: the result says so, with Copy replay link; anyone signed in steps through it, without analysis', async ({
  white,
  black,
  extraPlayer,
}) => {
  const gameId = await startPublicGame(white, black);
  await playMoves(white, black, FOOLS_MATE.moves);

  await white.game.expectResult('You lost', 'Checkmate');
  await expect(white.game.gameOver).toContainText('Spectators On · on both players’ profiles');
  await expect(white.game.gameOver.getByRole('button', { name: 'Copy replay link' })).toBeVisible();

  const viewer = await extraPlayer();
  await openReplay(viewer.page, gameId, `${white.name} vs ${black.name}`);
  const page = viewer.page;
  await expect(page.getByText('Black won')).toBeVisible();
  await expect(page.getByText('Move 4 of 4')).toBeVisible();
  await page.getByRole('button', { name: 'Previous move' }).click();
  await expect(page.getByText('Move 3 of 4')).toBeVisible();
  await page.keyboard.press('Home');
  await expect(page.getByText('Start', { exact: true })).toBeVisible();
  await page.keyboard.press('End');
  await expect(page.getByText('Move 4 of 4')).toBeVisible();
  // Analysis is for the players only; no PGN either.
  await expect(page.getByRole('link', { name: /Analy/ })).toHaveCount(0);
  await expect(page.getByText(/PGN/)).toHaveCount(0);
});

test('a player opening their public game’s link is sent to their own Past games, with analysis', async ({
  white,
  black,
}) => {
  const gameId = await startPublicGame(white, black);
  await playMoves(white, black, FOOLS_MATE.moves);
  await black.game.expectResult('You won', 'Checkmate');
  await black.pastGames.openWith(gameId); // saved

  await black.page.goto(`/games/${gameId}/replay`);

  await black.pastGames.expectSavedGameOpen(gameId);
  await expect(black.page.getByRole('link', { name: 'Analyse this game' })).toBeVisible();
});

test.describe('profiles', () => {
  // 21 games played over the API before the browser part.
  test.setTimeout(180_000);

  test('a username opens the profile: the record, the public games, Load more', async ({
    extraPlayer,
  }) => {
    const players: [ApiPlayer, ApiPlayer] = [await signUpPlayer(), await signUpPlayer()];
    const [alice, bob] = players;
    try {
      const ids: string[] = [];
      for (let i = 0; i < 21; i += 1) ids.push(await finishGame(alice, bob, 'public'));
      const viewer = await extraPlayer();
      const page = viewer.page;
      const latest = ids.at(-1)!;
      await openReplay(page, latest, `${alice.account.username} vs ${bob.account.username}`);

      await page
        .getByRole('heading', { level: 1 })
        .getByRole('link', { name: alice.account.username })
        .click();

      await expect(page).toHaveURL(new RegExp(`/players/${alice.account.username}$`));
      await expect(page.getByRole('heading', { name: alice.account.username })).toBeVisible();
      await expect(page.getByText(/Joined /)).toBeVisible();
      await expect(page.getByText('Against people').locator('..')).toContainText('21 games');
      const rows = page.locator('a[href^="/games/"][href$="/replay"]');
      await expect(rows).toHaveCount(20);
      await expect(rows.first()).toHaveAttribute('href', `/games/${latest}/replay`);

      await page.getByRole('button', { name: 'Load more' }).click();

      await expect(rows).toHaveCount(21);
      await expect(rows.last()).toHaveAttribute('href', `/games/${ids[0]}/replay`);
      await expect(page.getByRole('button', { name: 'Load more' })).toHaveCount(0);
    } finally {
      for (const player of players) await player.http.dispose();
    }
  });
});

test('a game with Spectators Off: the badge says so, and never on the profile', async ({
  white,
  black,
}) => {
  const gameId = await startGame(white, black, { spectators: false });
  await playMoves(white, black, FOOLS_MATE.moves);

  await black.game.expectResult('You won', 'Checkmate');
  await expect(black.game.gameOver).toContainText('Spectators Off · only you two can see it');
  await expect(black.game.gameOver.getByRole('button', { name: /replay link/ })).toHaveCount(0);

  const row = await black.pastGames.openWith(gameId);
  await expect(row).toContainText('Spectators Off');
  await row.click();
  await black.pastGames.expectSavedGameOpen(gameId);

  // Black's own name on the replay opens Black's profile: the game counts, but isn't listed.
  await black.page.getByRole('link', { name: black.name, exact: true }).click();
  await expect(black.page.getByRole('heading', { name: black.name })).toBeVisible();
  await expect(black.page.getByText('Against people').locator('..')).toContainText('1 game'); // "1 game" (and "1 games" before the frontend's plural fix)
  await expect(black.page.getByText('No public games yet.')).toBeVisible();
  await expect(black.page.locator(`a[href="/games/${gameId}/replay"]`)).toHaveCount(0);
});
