/**
 * The end of a game between two people (backend #177): the popup shows the result with "View
 * board" and "Back to lobby" (no rematch), and the finished game is opened from Past games: by
 * View board, by a click outside the popup, and by the game's own link afterwards.
 */
import { OPENING } from '#src/data/chess.ts';
import { reuseAccounts, startGame, test, type Player } from '#src/fixtures/ui.ts';

reuseAccounts();

/** A game White wins by Black's resignation, both seeing the result. Returns its id. */
async function resignedGame(
  white: Player,
  black: Player,
  options: { spectators?: boolean } = {},
): Promise<string> {
  const gameId = await startGame(white, black, options);
  await white.game.play(OPENING[0]);
  await black.game.resign();
  await white.game.expectResult('You won', 'Black resigned.');
  await black.game.expectResult('You lost', 'You resigned.');
  return gameId;
}

test('the popup: the result with View board and Back to lobby, no rematch, and saved', async ({
  white,
  black,
}) => {
  await startGame(white, black);
  await white.game.play(OPENING[0]);

  await black.game.resign();

  await white.game.expectResult('You won', 'Black resigned.');
  await black.game.expectResult('You lost', 'You resigned.');
  for (const player of [white, black]) {
    await player.game.expectResultActions();
    await player.game.expectSaved();
  }
});

test('View board opens the saved game', async ({ white, black }) => {
  const gameId = await resignedGame(white, black);

  await white.game.viewBoard();

  await white.pastGames.expectSavedGameOpen(gameId);
});

test('a click outside the popup opens the saved game', async ({ white, black }) => {
  const gameId = await resignedGame(white, black);

  await black.game.pressOutsideResult();

  await black.pastGames.expectSavedGameOpen(gameId);
});

test('Spectators Off: the popup has no Copy replay link, only View board and Back to lobby', async ({
  white,
  black,
}) => {
  await resignedGame(white, black, { spectators: false });

  await white.game.expectResultActions({ spectators: false });
});

test("Back to lobby opens the lobby; the game's link then opens the saved game", async ({
  white,
  black,
}) => {
  const gameId = await resignedGame(white, black);

  await white.game.backToLobby();
  await white.lobby.expectOpen();
  await white.page.goto(`/game/${gameId}`);

  await white.pastGames.expectSavedGameOpen(gameId);
});

test('a reload with the popup open opens the saved game', async ({ white, black }) => {
  const gameId = await resignedGame(white, black);

  await black.page.reload(); // still on /game/<id>, the popup open

  await black.pastGames.expectSavedGameOpen(gameId);
});
