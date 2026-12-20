# QuickChess E2E

End-to-end tests for [QuickChess](https://chess.quadtekk.in): **Playwright** drives real browsers
against the real [frontend](https://github.com/Quick-Chess/QuickChess_Frontend) and
[backend](https://github.com/Quick-Chess/QuickChess_Backend), built from source.

Two players are two real browsers: **White plays in Chromium, Black in Firefox**. Nothing is
mocked: accounts, games, the WebSocket moves and Past games all go through the running apps and
the shared test database.

## What is tested (P0)

| Test                                         | What it proves                                                                                                                                                                                                                                                                                 |
| -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Fool's mate** (`tests/checkmate.spec.ts`)  | Both players log in through the form (each in their own browser), White creates a game, Black joins by its link, they play 1. f3 e5 2. g4 Qh4#. Both see the result (You won / You lost, Checkmate.), Past games lists it for both (Won / Lost, the opponent), and the replay shows the moves. |
| Login and logout (`tests/auth.spec.ts`)      | Logging in lands in the lobby; a wrong password is refused with a message; pages that need a login send you to the form; logging out ends the session.                                                                                                                                         |
| Other endings (`tests/game-endings.spec.ts`) | Resignation; a draw offered and accepted; joining by typing the game id. Each result is checked for both players and in Past games.                                                                                                                                                            |
| Pages (`tests/pages.spec.ts`)                | Docs, download and "not found" pages; Insights for a logged-in player; the API's readiness check.                                                                                                                                                                                              |

## Where it runs

| When                                    | What                                                        | Check name                             |
| --------------------------------------- | ----------------------------------------------------------- | -------------------------------------- |
| Pull request here                       | These tests against both apps' `main`                       | `End-to-end / End-to-end (Playwright)` |
| Pull request in the frontend or backend | The PR's app + the other app's `main` + these tests' `main` | `End-to-end / End-to-end (Playwright)` |
| Every night, 03:00 IST                  | Everything on `main`                                        | —                                      |
| By hand                                 | Actions → **End-to-end** → Run workflow (any commits)       | —                                      |

Every run uploads the **HTML report** (with traces, screenshots and videos of failures) as an
artifact, and writes a summary on the run's page. Details: [`.github/workflows/e2e.yml`](.github/workflows/e2e.yml).

## Run it locally

```bash
npm ci
npm run browsers:install      # Chromium and Firefox
cp .env.example .env          # passwords for two test accounts (see the file)
npm test                      # the apps must be running: docs/running-locally.md
npm run report                # the last HTML report
```

`npm run test:ui` opens Playwright's UI mode (watch, time-travel through each step);
`npm run test:headed` shows the browsers.

## Docs

- [Running locally](docs/running-locally.md): starting the apps, Windows notes, debugging.
- [Test accounts](docs/test-accounts.md): the two permanent accounts and their secrets.
- [Writing tests](docs/writing-tests.md): fixtures, page objects, rules for stable tests.
- [AGENTS.md](AGENTS.md): the repository in one page, for contributors and AI assistants.
- [CONTRIBUTING.md](CONTRIBUTING.md) and [DECISIONS.md](DECISIONS.md).

## License

[MIT](LICENSE)
