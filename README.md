# QuickChess E2E

End-to-end tests for [QuickChess](https://chess.quadtekk.in): **Playwright** drives real browsers
against the real [frontend](https://github.com/Quick-Chess/QuickChess_Frontend) and
[backend](https://github.com/Quick-Chess/QuickChess_Backend), built from source.

Two players are two real browsers: **White plays in Chromium, Black in Firefox**. Nothing is
mocked: accounts, games, the WebSocket moves and Past games all go through the running apps and
the shared test database.

## What is tested

| Area                                              | Tests                                                                                                                                                                                                                                                                       |
| ------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **A full game** (`checkmate.spec.ts`)             | Both players log in through the form (each in their own browser), White creates a game, Black joins by its link, they play **Fool's mate** (1. f3 e5 2. g4 Qh4#). Both see the result, Past games lists it for both (Won / Lost, the opponent), the replay shows the moves. |
| Login and logout (`auth.spec.ts`)                 | Logging in lands in the lobby; a wrong password is refused; pages that need a login send you to the form; logging out ends the session on the server.                                                                                                                       |
| Accounts (`accounts.spec.ts`)                     | Sign-up through the form; passwords that don't match and a taken username are refused; logging in with the email; the session survives a reload.                                                                                                                            |
| Game endings (`game-endings.spec.ts`)             | Resignation; a draw offered and accepted; joining by typing the game id.                                                                                                                                                                                                    |
| Game rules (`game-rules.spec.ts`)                 | An illegal move does nothing; you can't move on the opponent's turn or move their pieces; "Check!" is announced.                                                                                                                                                            |
| Draw and rematch (`draw-and-rematch.spec.ts`)     | A declined draw lets the game go on; a rematch moves both players to a new game with the colours swapped; a declined rematch is shown to the offerer.                                                                                                                       |
| Connection (`connection.spec.ts`)                 | Reloading mid-game restores the board and the turn; the opponent sees you disconnected, then back.                                                                                                                                                                          |
| Lobby and links (`lobby-and-links.spec.ts`)       | Your current games (waiting, in progress); a malformed or unknown id; a pasted link; an invite link opened while logged out leads to login, then into the game; a third player is turned away from a full game.                                                             |
| One device (`one-device.spec.ts`)                 | Logging in on a second device mid-game: the first device goes to the login form and says "You signed in on another device"; the game goes on on the new device.                                                                                                             |
| Past games (`past-games.spec.ts`)                 | The Won / Lost / Drawn filters.                                                                                                                                                                                                                                             |
| Board rules (`board-rules.spec.ts`)               | Promotion (the chooser, Cancel, an under-promotion to a knight, saved as `exd8=N`); a draw by threefold repetition; creating a game as Black and as Random.                                                                                                                 |
| Leaving (`leaving.spec.ts`)                       | Leaving a game nobody joined (stay, or cancel: the link stops working; then goes on to the lobby); leaving a game in play (stay, or leave and come back within the minute); copying the game link.                                                                          |
| Replay and record (`replay-and-record.spec.ts`)   | The replay's step buttons and move list; a stranger can't open someone's past game; "Your record" counts a game (two throwaway accounts).                                                                                                                                   |
| First-move timeout (`first-move-timeout.spec.ts`) | White doesn't move within 60 s and loses; both are told why; it is saved. Waits the real minute.                                                                                                                                                                            |
| Phones (`mobile.spec.ts`)                         | A game between an emulated **Pixel 7** (Chromium) and **iPhone 15** (WebKit) by tapping; the screens fit the phone's width; the game actions sit in a bar at the bottom.                                                                                                    |
| Accessibility (`accessibility.spec.ts`)           | axe-core (WCAG 2.1 A and AA) on login, sign-up, docs, download, lobby, Past games, Insights, a game, game over and the replay: no serious or critical problems.                                                                                                             |
| Pages (`pages.spec.ts`)                           | Docs, download and "not found"; Insights; the API's readiness check.                                                                                                                                                                                                        |

## Where it runs

| When                                                   | What                                                                                                                       | Check name                             |
| ------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------- | -------------------------------------- |
| Pull request here                                      | These tests against both apps' `main`                                                                                      | `End-to-end / End-to-end (Playwright)` |
| Pull request in the frontend or backend                | The PR's app + the other app's `main` + these tests' `main`                                                                | `End-to-end / End-to-end (Playwright)` |
| Every push to `main`, every night (03:00 IST), by hand | Everything on `main`, **published to [GitHub Pages](https://quick-chess.github.io/QuickChess_E2E/)** (only the latest run) | `Pages`                                |
| By hand                                                | Actions → **End-to-end** → Run workflow (any commits)                                                                      | —                                      |

Every run uploads the **report site** as an artifact: a home page (status, results per file,
failed and flaky tests with their errors, the slowest tests, the commits under test) over
Playwright's HTML report with traces, screenshots and videos. The latest run of `main` is always
at **https://quick-chess.github.io/QuickChess_E2E/**. Details:
[`.github/workflows/e2e.yml`](.github/workflows/e2e.yml) and [`pages.yml`](.github/workflows/pages.yml).

## Run it locally

```bash
npm ci
npm run browsers:install      # Chromium, Firefox and WebKit
cp .env.example .env          # passwords for two test accounts (see the file)
npm test                      # the apps must be running: docs/running-locally.md
npm run report                # the last HTML report
```

`npm run test:ui` opens Playwright's UI mode (watch, time-travel through each step);
`npm run test:headed` shows the browsers.

## Docs

- [Running locally](docs/running-locally.md): starting the apps, Windows notes, debugging.
- [Test accounts](docs/test-accounts.md): every run signs up its own two accounts; no secrets.
- [Writing tests](docs/writing-tests.md): fixtures, page objects, rules for stable tests.
- [AGENTS.md](AGENTS.md): the repository in one page, for contributors and AI assistants.
- [CONTRIBUTING.md](CONTRIBUTING.md) and [DECISIONS.md](DECISIONS.md).

## License

[MIT](LICENSE)
