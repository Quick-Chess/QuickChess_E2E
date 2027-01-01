/** The replay's controls, who may see a past game, and "Your record". */
import { FOOLS_MATE } from '#src/data/chess.ts';
import {
  expect,
  playMoves,
  reuseAccounts,
  startGame,
  test,
  type Player,
} from '#src/fixtures/ui.ts';

reuseAccounts();

/** Fool's mate, then Black's replay of it open at the last position. */
async function replayOfFoolsMate(white: Player, black: Player) {
  const gameId = await startGame(white, black);
  await playMoves(white, black, FOOLS_MATE.moves);
  await black.game.expectResult('You won', 'Checkmate.');
  await black.pastGames.openWith(gameId);
  await black.pastGames.expectReplay(gameId, FOOLS_MATE.san);
  return black;
}

test('the replay: First position shows the start, and First and Previous are disabled', async ({
  white,
  black,
}) => {
  const { pastGames, game } = await replayOfFoolsMate(white, black);

  await pastGames.step('First position').click();

  await game.expectPieceOn('f2', 'wP');
  await game.expectPieceOn('d8', 'bQ');
  await expect(pastGames.step('First position')).toBeDisabled();
  await expect(pastGames.step('Previous move')).toBeDisabled();
});

test('the replay: Next move from the start plays 1. f3, marked in the move list', async ({
  white,
  black,
}) => {
  const { pastGames, game } = await replayOfFoolsMate(white, black);
  await pastGames.step('First position').click();

  await pastGames.step('Next move').click();

  await game.expectPieceOn('f3', 'wP');
  await game.expectEmpty('f2');
  await expect(pastGames.replayMove(1)).toHaveAttribute('aria-current', 'step');
});

test('the replay: Last position shows the mate, and Next and Last are disabled', async ({
  white,
  black,
}) => {
  const { pastGames, game } = await replayOfFoolsMate(white, black);
  await pastGames.step('First position').click();

  await pastGames.step('Last position').click();

  await game.expectPieceOn('h4', 'bQ');
  await expect(pastGames.step('Next move')).toBeDisabled();
  await expect(pastGames.step('Last position')).toBeDisabled();
});

test('the replay: Previous move steps back; a click on a move jumps to it', async ({
  white,
  black,
}) => {
  // The replay opens at the last position (the mate).
  const { pastGames, game } = await replayOfFoolsMate(white, black);

  await pastGames.step('Previous move').click();
  await game.expectPieceOn('d8', 'bQ');
  await game.expectEmpty('h4');
  await pastGames.replayMove(2).click(); // 1... e5

  await game.expectPieceOn('e5', 'bP');
  await game.expectPieceOn('g2', 'wP');
  await expect(pastGames.replayMove(2)).toHaveAttribute('aria-current', 'step');
});

test('a past game is only for its players: a stranger is told it is not theirs', async ({
  white,
  black,
  extraPlayer,
}) => {
  const gameId = await startGame(white, black);
  await black.game.resign();
  await white.game.expectResult('You won', 'Black resigned.');
  await white.pastGames.openWith(gameId); // saved
  const stranger = await extraPlayer();

  await stranger.page.goto(`/past-games/${gameId}`);

  await expect(stranger.page.getByText('Game not found. Try refreshing the page.')).toBeVisible();
});

// New accounts for the record: the file's shared players have earlier games.
test('"Your record" is not shown before the first game', async ({ extraPlayer }) => {
  const newcomer = await extraPlayer({ fresh: true });

  await newcomer.page.goto('/past-games');

  await expect(newcomer.page.getByRole('heading', { name: 'Past games' })).toBeVisible();
  await expect(newcomer.pastGames.record).toHaveCount(0);
});

test('"Your record" counts a finished game for both players', async ({ extraPlayer }) => {
  const [alice, bob] = [await extraPlayer({ fresh: true }), await extraPlayer({ fresh: true })];
  const gameId = await startGame(alice, bob);
  await alice.game.play(['e2', 'e4']);

  await bob.game.resign();
  await alice.game.expectResult('You won', 'Black resigned.');

  await alice.pastGames.expectRecord({ games: 1, won: 1, lost: 0, drawn: 0 });
  await bob.pastGames.expectRecord({ games: 1, won: 0, lost: 1, drawn: 0 });
  await expect(alice.pastGames.row(gameId)).toContainText(`vs ${bob.name}`);
});
