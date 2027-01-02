# Writing tests

[← README](../README.md)

## Where a test goes

| Folder                 | What                                                                                   |
| ---------------------- | -------------------------------------------------------------------------------------- |
| `tests/ui/<area>/`     | Browser tests (project `ui`), one folder per feature: auth, lobby, game, spectating, … |
| `tests/api/<area>/`    | API and WebSocket tests (project `api`), one folder per feature                        |
| `tests/*/matchmaking/` | Anything that presses **Play**, in either suite (project `matchmaking`, one worker)    |
| `tests/setup/`         | Runs before everything (project `setup`)                                               |

Import from `src` with the `#src/…` alias (`import { test } from '#src/fixtures/ui.ts'`), never
with `../../src/…`. A browser test imports `test` from `#src/fixtures/ui.ts`; an API test from
`#src/fixtures/api.ts`.

## The pieces

| File                                                                 | What                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `src/fixtures/ui.ts`                                                 | `test` with two players, `white` (Chromium) and `black` (Firefox), each in its own browser; `phones` (`android`: Pixel 7 in Chromium, `iphone`: iPhone 15 in WebKit, both touch: moves are tapped); `extraPlayer()`, a third player on a throwaway account; `secondDevice(player)`, the same account on a phone, logged out (one device per account); `throwawayAccount()`; `startGame(white, black)`; `playMoves(white, black, moves)`; `whoIsWhite(a, b)` (a game with a random colour). |
| `src/ui/a11y.ts`                                                     | `expectAccessible(page, testInfo, name)`: axe-core, fails (softly) on serious/critical problems and attaches the full result; `expectNoSidewaysScroll(page)`.                                                                                                                                                                                                                                                                                                                              |
| `src/ui/pages/*.ts`                                                  | One page object per screen: `LoginPage`, `SignupPage`, `LobbyPage`, `GamePage` (with the bot game's hint, takeback and Play again), `PastGamesPage`, `Header`, `BotSetupPage` (`/play/computer`), `AnalysisPage`. Their `expect…()` methods assert.                                                                                                                                                                                                                                        |
| `src/data/chess.ts`                                                  | Move sequences as squares (`['f2', 'f3']`), e.g. `FOOLS_MATE`.                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `src/api/http.ts`, `src/api/socket.ts` (`client.ts` re-exports both) | The API suite's client: `signUpPlayer()` (a throwaway account with its session), `createGame`, `getJson`, `body`, `expectError(response, status, code)`, and `GameSocket` (connect / `join` (a player) / `takeSeat` (the offer, then `join`: there is no HTTP join, backend #222) / `watch`, `send`, `move`, `next(type or types, where)`, `nextOffer`, `nextState`, `nextError`, `closed`).                                                                                               |
| `src/api/schemas.ts`                                                 | The answers' shapes (zod), from the backend's types. `expectJson(response, status, schema)` checks the status and the shape and returns the typed body.                                                                                                                                                                                                                                                                                                                                    |
| `src/api/pool.ts`                                                    | `PlayerPool` behind `reusePlayers()`; `currentGameOf`, `statsOf`, `endGameOf`.                                                                                                                                                                                                                                                                                                                                                                                                             |
| `src/api/bots.ts`, `src/api/matchmaking.ts`                          | Bot games (`startBotGame`, `botGamesOn`, `botGamesHere`); Play (`play`, `search`).                                                                                                                                                                                                                                                                                                                                                                                                         |
| `src/api/timing.ts`, `src/reporting/api-timings-reporter.ts`         | Every request's time, by route, into `test-results/api-timings.{json,md}`; routes over their budget are printed as warnings.                                                                                                                                                                                                                                                                                                                                                               |
| `src/fixtures/api.ts`                                                | The API suite's `test`: `reusePlayers()` (the file's shared players: `players.take(n)`), `newPlayer()` (a new account for this test), `liveGame(white, black, visibility?)` (an active game, both connected), `openSocket()`, `takeSeat()`, `game()`. Every connection is closed after the test.                                                                                                                                                                                           |
| `src/api/setup.ts`                                                   | The backend API, for setup only (accounts, health).                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `src/config/env.ts`                                                  | Settings from the environment, checked once.                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `tests/setup/backend-ready.setup.ts`                                 | Before every run: the API is up and reaches its database.                                                                                                                                                                                                                                                                                                                                                                                                                                  |

```ts
import { FOOLS_MATE } from '#src/data/chess.ts';
import { startGame, test } from '#src/fixtures/ui.ts';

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

- **API tests** (`tests/api/<area>/*.spec.ts`): one behaviour per test, its title the rule it checks
  (`'a wrong code → 400 INVALID_OTP, no session; the right one still works'`), arranged, acted and
  asserted in three blocks. Start the file with `const players = reusePlayers();` and take players
  with `await players.take(n)`; use `newPlayer()` only for an account whose session ends or that is
  deleted. Check answers with `expectJson` and a schema, refusals with `expectError`. Counts keep
  earlier tests' games: compare before and after (`statsOf`), find games by id. Wait for messages with `GameSocket.next…`, which only looks at messages after the
  last one it returned, so an older state never satisfies a newer wait. Saved games appear in the
  background: `expect.poll` them.

- **Act like a player, check what a player sees.** Roles and labels (`getByRole`, `getByLabel`),
  not CSS classes. The board's squares are `[data-square="e2"]` (react-chessboard).
- **Never sleep.** No `waitForTimeout` (lint error). Wait for a state: `expect(…).toBeVisible()`,
  `expect.poll`, `expect(async () => …).toPass()` for things saved in the background
  (Past games).
- **One behaviour per test**, in arrange / act / assert blocks; steps shared by several tests go in
  a helper at the top of the file (`resignedGame`, `finishedPublicGame`).
- **A file shares its accounts:** start it with `reuseAccounts();`. Its tests run one after another
  and share White, Black and the extra players; after each test their games are ended
  (docs/test-accounts.md). Find games by id; never expect a count or an empty list on a shared
  account (use `extraPlayer({ fresh: true })` for that). Pages anyone can open use `guest` (no
  account). One game per
  player (backend #175): within a test, a player can't start a second game while the first is
  waiting or being played; finish or cancel it first, or use another player. Tests that sign in
  or out use `signedIn: false` (the players start logged out). A test of the one-device rule uses
  `secondDevice(player)` with `signedIn: false` (`ui/auth/one-device.spec.ts`).
- **Assert inside page objects** with `expect…` methods, so tests read like the steps a player
  takes, and failures point at the screen that broke.
- **Accounts beyond White and Black:** use `extraPlayer()` or `throwawayAccount()` (`e2etmp_…`,
  removed by the nightly cleanup). Never add fixed accounts (docs/test-accounts.md).
- **New screen?** Add it to `ui/accessibility/accessibility.spec.ts` and, if players use it on phones, to
  `ui/devices/mobile.spec.ts`. An admin screen: scan it in `ui/admin/admin.spec.ts`, whose tests
  share the run's one admin account (the `admin` fixture) and so run one after another.
- **New P0 flow?** Add it here, and the frontend or backend change that needs it gets tested on
  its own pull request automatically.
