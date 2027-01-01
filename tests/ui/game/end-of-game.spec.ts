/**
 * The end of a game between two people (backend #177): the popup shows the result with "View
 * board" and "Back to lobby" (no rematch), and the finished game is opened from Past games: by
 * View board, by a click outside the popup, and by the game's own link afterwards.
 */
import { OPENING } from '#src/data/chess.ts';
import { startGame, test } from '#src/fixtures/ui.ts';

test('the popup: the result, View board and Back to lobby, no rematch; View board and a click outside open the saved game', async ({
  white,
  black,
}) => {
  const gameId = await startGame(white, black);
  await white.game.play(OPENING[0]);
  await black.game.resign();

  await white.game.expectResult('You won', 'Black resigned.');
  await black.game.expectResult('You lost', 'You resigned.');
  for (const player of [white, black]) {
    await player.game.expectResultActions();
    await player.game.expectSaved();
  }

  await white.game.viewBoard();
  await white.pastGames.expectSavedGameOpen(gameId);

  await black.game.pressOutsideResult();
  await black.pastGames.expectSavedGameOpen(gameId);
});

test('Spectators Off: the popup has no Copy replay link, only View board and Back to lobby', async ({
  white,
  black,
}) => {
  await startGame(white, black, { spectators: false });
  await white.game.play(OPENING[0]);
  await black.game.resign();

  await white.game.expectResult('You won', 'Black resigned.');
  await white.game.expectResultActions({ spectators: false });
});

test("Back to lobby opens the lobby; the game's link and a reload then open the saved game", async ({
  white,
  black,
}) => {
  const gameId = await startGame(white, black);
  await white.game.play(OPENING[0]);
  await black.game.resign();
  await white.game.expectResult('You won', 'Black resigned.');
  await black.game.expectResult('You lost', 'You resigned.');

  await white.game.backToLobby();
  await white.lobby.expectOpen();
  await white.page.goto(`/game/${gameId}`);
  await white.pastGames.expectSavedGameOpen(gameId);

  await black.page.reload(); // still on /game/<id>, the popup open
  await black.pastGames.expectSavedGameOpen(gameId);
});
