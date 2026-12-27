/** The lobby's game list, joining by id or link, and who may join. */
import { expect, startGame, test } from '../src/fixtures.ts';

// One game at most (backend #175): "Your current game", one card (frontend #183).
test('your current game is in the lobby: waiting, then in progress; it opens the game', async ({
  white,
  black,
}) => {
  await white.lobby.goto();
  const gameId = await white.lobby.createGame('white');

  await white.lobby.goto();
  await expect(white.page.getByRole('heading', { name: 'Your current game' })).toBeVisible();
  await expect(white.lobby.currentGame(gameId)).toContainText('Waiting for an opponent');

  await black.game.goto(gameId);
  await white.lobby.goto();
  await expect(white.lobby.currentGame(gameId)).toContainText(`vs ${black.name}`);
  await expect(white.lobby.currentGame(gameId)).toContainText('In progress');

  await white.lobby.currentGame(gameId).click();
  await white.game.expectYourMove();
});

test('joining with a malformed or an unknown game id shows what is wrong', async ({ white }) => {
  await white.lobby.goto();
  await white.lobby.tryJoin('abc');
  await white.lobby.expectJoinError('Enter an 8-character game ID, or paste the game link.');

  // Well-formed, but no such game: the game page says so (the lobby only opens it, backend #222).
  await white.lobby.tryJoin('Zxcvbnmz');
  await white.game.expectError('Game not found. Try refreshing the page.');
});

test('a pasted invite link works in the join box: the game page asks first, then joins', async ({
  white,
  black,
}) => {
  await white.lobby.goto();
  const gameId = await white.lobby.createGame('white');
  await black.lobby.goto();
  await black.lobby.tryJoin(white.page.url());
  // Nobody is seated by opening a link (backend #222).
  await expect(black.page.getByRole('heading', { name: 'Join this game?' })).toBeVisible();
  await expect(black.page.getByRole('button', { name: 'Watch' })).toHaveCount(0); // private
  await white.game.expectWaitingForOpponent();
  await black.page.getByRole('button', { name: 'Join as player' }).click();
  await expect(black.page).toHaveURL(new RegExp(`/game/${gameId}$`));
  await white.game.expectYourMove();
});

test.describe('An invite link opened while logged out', () => {
  // Both on throwaway accounts: Black signs in through the form, which would sign this run's
  // Black account out of every other test (one device per account).
  test.use({ signedIn: false });

  test('asks to log in, then back to the game, which asks to join', async ({ white, black }) => {
    await white.login.logIn(white.account);
    await white.lobby.goto();
    const gameId = await white.lobby.createGame('white');

    // Black's browser has no session yet.
    await black.page.goto(`/game/${gameId}`);
    await expect(black.page.getByText(`You've been invited to game ${gameId}.`)).toBeVisible();
    await black.login.submit(black.account.username, black.account.password);

    await expect(black.page).toHaveURL(new RegExp(`/game/${gameId}$`));
    await black.game.joinIfAsked(); // asked first (backend #222)
    await black.game.expectOpponentToMove('White');
    await white.game.expectYourMove();
  });
});

// A private game (the default) being played says so to anyone else (backend #201, frontend
// #181); before them it said "This game already has two players." A public one is watched:
// tests/spectators.spec.ts.
test('a third player opening a full private game is turned away: “This game is private.”', async ({
  white,
  black,
  extraPlayer,
}) => {
  const gameId = await startGame(white, black);
  const third = await extraPlayer();

  await third.page.goto(`/game/${gameId}`);

  await expect(third.page.getByText('This game is private.')).toBeVisible();
  await expect(third.page.getByRole('link', { name: 'Go to the lobby' })).toBeVisible();
  await expect(third.game.board).toHaveCount(0);
  await white.game.expectYourMove(); // the game itself is untouched
});
