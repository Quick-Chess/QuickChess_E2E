/** Other ways a game ends: resignation and a draw by agreement. */
import { OPENING } from '#src/data/chess.ts';
import { startGame, test } from '#src/fixtures/ui.ts';

test('resigning ends the game: the opponent wins, both see it and it is saved', async ({
  white,
  black,
}) => {
  const gameId = await startGame(white, black);
  await white.game.play(OPENING[0]);

  await black.game.resign();

  await black.game.expectResult('You lost', 'You resigned.');
  await white.game.expectResult('You won', 'Black resigned.');
  await white.pastGames.expectGame(gameId, {
    outcome: 'Won',
    opponent: black.name,
    reason: 'Black resigned.',
  });
});

test('a draw offered and accepted ends the game as a draw for both', async ({ white, black }) => {
  const gameId = await startGame(white, black);
  await white.game.play(OPENING[0]);
  await black.game.play(OPENING[1]);

  await white.game.offerDraw();
  await black.game.acceptDraw();

  await white.game.expectResult('Draw', 'Both players agreed.');
  await black.game.expectResult('Draw', 'Both players agreed.');
  await black.pastGames.expectGame(gameId, {
    outcome: 'Draw',
    opponent: white.name,
    reason: 'Both players agreed.',
  });
});

test('a player can join by typing the game id in the lobby', async ({ white, black }) => {
  await white.lobby.goto();
  const gameId = await white.lobby.createGame('white');
  await black.lobby.goto();
  await black.lobby.join(gameId);
  await white.game.expectYourMove();
  await black.game.resign();
  await white.game.expectResult('You won', 'Black resigned.');
});
