import { OPENING } from '#src/data/chess.ts';
import { expect, reuseAccounts, startGame, test } from '#src/fixtures/ui.ts';

/** Leaving a game's page: cancelling a game nobody joined, and stepping away from one in play. */

reuseAccounts();

test('leaving a game nobody joined asks first; "Stay and wait" keeps it', async ({ white }) => {
  await white.lobby.goto();
  await white.lobby.createGame('white');
  await white.game.expectWaitingForOpponent();

  await white.header.open('Lobby');
  const dialog = white.game.leaveDialog('waiting');
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Stay and wait' }).click();

  await expect(dialog).toBeHidden();
  await white.game.expectWaitingForOpponent();
});

test('"Cancel game and leave" ends the game: gone from the lobby, and its link no longer works', async ({
  white,
  black,
}) => {
  await white.lobby.goto();
  const gameId = await white.lobby.createGame('white');
  await white.game.expectWaitingForOpponent();

  await white.header.open('Lobby');
  await white.game
    .leaveDialog('waiting')
    .getByRole('button', { name: 'Cancel game and leave' })
    .click();

  await white.lobby.goto();
  await expect(white.lobby.currentGame(gameId)).toHaveCount(0);
  await black.page.goto(`/game/${gameId}`);
  // The page opens Past games, where a cancelled game isn't either (backend #177).
  await black.game.expectError('Game not found. Try refreshing the page.');
});

test('"Cancel game and leave" goes on to where you were going (the lobby)', async ({ white }) => {
  await white.lobby.goto();
  await white.lobby.createGame('white');
  await white.game.expectWaitingForOpponent();

  await white.header.open('Lobby');
  await white.game
    .leaveDialog('waiting')
    .getByRole('button', { name: 'Cancel game and leave' })
    .click();

  await white.lobby.expectOpen();
});

test('leaving a game in play asks first, with the minute to come back; Stay keeps playing', async ({
  white,
  black,
}) => {
  await startGame(white, black);
  await white.game.play(OPENING[0]);

  await white.header.open('Lobby');
  const dialog = white.game.leaveDialog('active');
  await expect(dialog).toContainText("If you're not back within 1 minute, you lose.");
  await dialog.getByRole('button', { name: 'Stay' }).click();

  await expect(dialog).toBeHidden();
  await black.game.play(OPENING[1]);
  await white.game.expectYourMove();
});

// Coming back goes through the lobby's "Your current game" (one game per player, backend #175).
test('Leave: the opponent sees you away; back from "Your current game", the game goes on', async ({
  white,
  black,
}) => {
  const gameId = await startGame(white, black);
  await white.game.play(OPENING[0]);

  await white.header.open('Lobby');
  await white.game.leaveDialog('active').getByRole('button', { name: 'Leave' }).click();
  await white.lobby.expectOpen();
  await black.game.expectOpponentAway('White');

  await white.lobby.currentGame(gameId).click();

  await black.game.expectOpponentBack('White');
  await black.game.play(OPENING[1]);
  await white.game.expectYourMove();
});

test('the game link is copied to the clipboard and opens the game for a friend', async ({
  white,
  black,
}) => {
  await white.page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await white.lobby.goto();
  const gameId = await white.lobby.createGame('white');
  await white.page.getByRole('button', { name: 'Copy link' }).click();
  await expect(white.page.getByRole('button', { name: 'Link copied' })).toBeVisible();
  const link = await white.page.evaluate(() => navigator.clipboard.readText());
  expect(link).toBe(white.page.url());
  expect(link).toMatch(new RegExp(`/game/${gameId}$`));

  await black.page.goto(link);
  await black.game.joinIfAsked(); // the friend is asked first (backend #222)
  await white.game.expectYourMove();
});
