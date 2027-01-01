/**
 * Public games, part 2 (backend #202, frontend #182, E2E #58): after the game, its visibility; a
 * public game's replay for anyone signed in (no analysis); a player sent to their own Past games;
 * profiles reached by clicking a username, with Load more; a private game never listed. White
 * and Black are shared by the file's tests (reuseAccounts()).
 */
import { finishGame, signUpPlayer, type ApiPlayer } from '#src/api/client.ts';
import { FOOLS_MATE } from '#src/data/chess.ts';
import {
  expect,
  playMoves,
  reuseAccounts,
  startGame,
  test,
  type Player,
} from '#src/fixtures/ui.ts';
import type { Page } from '@playwright/test';

reuseAccounts();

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

/** A public game Black wins by Fool's mate. Returns its id. */
async function finishedPublicGame(white: Player, black: Player): Promise<string> {
  const gameId = await startPublicGame(white, black);
  await playMoves(white, black, FOOLS_MATE.moves);
  await white.game.expectResult('You lost', 'Checkmate');
  return gameId;
}

test('a public game’s result says so, with Copy replay link', async ({ white, black }) => {
  await startPublicGame(white, black);

  await playMoves(white, black, FOOLS_MATE.moves);

  await white.game.expectResult('You lost', 'Checkmate');
  await expect(white.game.gameOver).toContainText('Spectators On · on both players’ profiles');
  await expect(white.game.gameOver.getByRole('button', { name: 'Copy replay link' })).toBeVisible();
});

test('anyone signed in opens a public game’s replay at the end: the names and the result', async ({
  white,
  black,
  extraPlayer,
}) => {
  const gameId = await finishedPublicGame(white, black);
  const viewer = await extraPlayer();

  await openReplay(viewer.page, gameId, `${white.name} vs ${black.name}`);

  await expect(viewer.page.getByText('Black won')).toBeVisible();
  await expect(viewer.page.getByText('Move 4 of 4')).toBeVisible();
});

test('the public replay steps with its buttons and with Home and End', async ({
  white,
  black,
  extraPlayer,
}) => {
  const gameId = await finishedPublicGame(white, black);
  const { page } = await extraPlayer();
  await openReplay(page, gameId, `${white.name} vs ${black.name}`);

  await page.getByRole('button', { name: 'Previous move' }).click();
  await expect(page.getByText('Move 3 of 4')).toBeVisible();
  await page.keyboard.press('Home');
  await expect(page.getByText('Start', { exact: true })).toBeVisible();
  await page.keyboard.press('End');

  await expect(page.getByText('Move 4 of 4')).toBeVisible();
});

test('the public replay has no analysis and no PGN: they are for the players only', async ({
  white,
  black,
  extraPlayer,
}) => {
  const gameId = await finishedPublicGame(white, black);
  const { page } = await extraPlayer();

  await openReplay(page, gameId, `${white.name} vs ${black.name}`);

  await expect(page.getByRole('link', { name: /Analy/ })).toHaveCount(0);
  await expect(page.getByText(/PGN/)).toHaveCount(0);
});

test('a player opening their public game’s link is sent to their own Past games, with analysis', async ({
  white,
  black,
}) => {
  const gameId = await finishedPublicGame(white, black);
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

/** A game with Spectators Off that Black wins by Fool's mate. Returns its id. */
async function finishedPrivateGame(white: Player, black: Player): Promise<string> {
  const gameId = await startGame(white, black, { spectators: false });
  await playMoves(white, black, FOOLS_MATE.moves);
  await black.game.expectResult('You won', 'Checkmate');
  return gameId;
}

test('Spectators Off: the result says only you two can see it, with no replay link', async ({
  white,
  black,
}) => {
  await startGame(white, black, { spectators: false });

  await playMoves(white, black, FOOLS_MATE.moves);

  await black.game.expectResult('You won', 'Checkmate');
  await expect(black.game.gameOver).toContainText('Spectators Off · only you two can see it');
  await expect(black.game.gameOver.getByRole('button', { name: /replay link/ })).toHaveCount(0);
});

test('Spectators Off: Past games marks the game, and it opens', async ({ white, black }) => {
  const gameId = await finishedPrivateGame(white, black);

  const row = await black.pastGames.openWith(gameId);

  await expect(row).toContainText('Spectators Off');
  await row.click();
  await black.pastGames.expectSavedGameOpen(gameId);
});

test('Spectators Off: the game is never listed on the player’s profile', async ({
  white,
  black,
}) => {
  const gameId = await finishedPrivateGame(white, black);
  await (await black.pastGames.openWith(gameId)).click();
  await black.pastGames.expectSavedGameOpen(gameId);

  // Black's own name on the replay opens Black's profile.
  await black.page.getByRole('link', { name: black.name, exact: true }).click();

  await expect(black.page.getByRole('heading', { name: black.name })).toBeVisible();
  await expect(black.page.locator(`a[href="/games/${gameId}/replay"]`)).toHaveCount(0);
});
