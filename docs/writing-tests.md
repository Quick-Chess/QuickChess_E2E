# Writing tests

[← README](../README.md)

## The pieces

| File                    | What                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `src/fixtures.ts`       | `test` with two players, `white` (Chromium) and `black` (Firefox), each in its own browser; `phones` (`android`: Pixel 7 in Chromium, `iphone`: iPhone 15 in WebKit, both touch: moves are tapped); `extraPlayer()`, a third player on a throwaway account; `secondDevice(player)`, the same account on a phone, logged out (one device per account); `throwawayAccount()`; `startGame(white, black)`; `playMoves(white, black, moves)`; `whoIsWhite(a, b)` (a game with a random colour). |
| `src/a11y.ts`           | `expectAccessible(page, testInfo, name)`: axe-core, fails (softly) on serious/critical problems and attaches the full result; `expectNoSidewaysScroll(page)`.                                                                                                                                                                                                                                                                                                                              |
| `src/pages/*.ts`        | One page object per screen: `LoginPage`, `SignupPage`, `LobbyPage`, `GamePage`, `PastGamesPage`, `Header`. Their `expect…()` methods assert.                                                                                                                                                                                                                                                                                                                                               |
| `src/chess.ts`          | Move sequences as squares (`['f2', 'f3']`), e.g. `FOOLS_MATE`.                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `src/api-client.ts`     | The API suite's client: `signUpPlayer()` (a throwaway account with its session), `createGame`, `getJson`, `body`, `expectError(response, status, code)`, and `GameSocket` (connect / `join`, `send`, `move`, `next(type, where)`, `nextState`, `nextError`, `closed`).                                                                                                                                                                                                                     |
| `src/api-fixtures.ts`   | The API suite's `test`: `newPlayer()`, `openSocket()`, `game()` (two new players, an active game, both connected). Everything is closed after the test.                                                                                                                                                                                                                                                                                                                                    |
| `src/api.ts`            | The backend API, for setup only (accounts, health).                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `src/config.ts`         | Settings from the environment, checked once.                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `tests/global.setup.ts` | Before every run: the API is up; the accounts exist; their sessions are saved.                                                                                                                                                                                                                                                                                                                                                                                                             |

```ts
import { FOOLS_MATE } from '../src/chess.ts';
import { startGame, test } from '../src/fixtures.ts';

test('…', async ({ white, black }) => {
  const gameId = await startGame(white, black); // White creates, Black joins by the link
  await white.game.play(FOOLS_MATE.moves[0]); // waits for "Your move." first
  await black.game.resign();
  await white.game.expectResult('You won', 'Black resigned.');
  await white.pastGames.expectGame(gameId, {
    outcome: 'Won',
    opponent: black.name,
    reason: 'Black resigned.',
  });
});
```

Players start **logged in** (the saved session). A test of the login form itself uses
`test.use({ signedIn: false })`: its players are then on new throwaway accounts, logged out, and
log in through the form.

## Rules for tests that never flake

- **API tests** (`tests/api/*.api.spec.ts`): use `newPlayer()` / `game()`, never the shared
  `e2e_` accounts. Wait for messages with `GameSocket.next…`, which only looks at messages after the
  last one it returned, so an older state never satisfies a newer wait. Saved games appear in the
  background: `expect.poll` them.

- **Act like a player, check what a player sees.** Roles and labels (`getByRole`, `getByLabel`),
  not CSS classes. The board's squares are `[data-square="e2"]` (react-chessboard).
- **Never sleep.** No `waitForTimeout` (lint error). Wait for a state: `expect(…).toBeVisible()`,
  `expect.poll`, `expect(async () => …).toPass()` for things saved in the background
  (Past games).
- **Each test plays its own game** and finds it by its id, never "the newest game": tests run in
  parallel on the run's two accounts.
- **Never sign in to the run's two accounts, and don't log their saved session out.** One device
  per account (backend PR #163): a sign-in ends the account's other sessions, so a test signing
  in as the run's White would sign out the saved session of every other test (their games close
  with "Signed in on another device"). Tests that sign in or out use `signedIn: false`, which
  puts them on throwaway accounts of their own. A new scenario that needs another player uses
  `extraPlayer()` or `throwawayAccount()`. A test of the one-device rule itself uses
  `secondDevice(player)` with `signedIn: false` (`one-device.spec.ts`).
- **Assert inside page objects** with `expect…` methods, so tests read like the steps a player
  takes, and failures point at the screen that broke.
- **Counting something** ("Your record", a number of games): use two `extraPlayer()` accounts, never the shared two, which other tests and runs play on at the same time.
- **Accounts beyond the two:** use `extraPlayer()` or `throwawayAccount()` (`e2etmp_…`, removed by the
  nightly cleanup). Never add fixed accounts: every run makes its own (docs/test-accounts.md).
- **New screen?** Add it to `accessibility.spec.ts` and, if players use it on phones, to
  `mobile.spec.ts`.
- **New P0 flow?** Add it here, and the frontend or backend change that needs it gets tested on
  its own pull request automatically.
