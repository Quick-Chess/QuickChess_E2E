# AGENTS.md — QuickChess E2E

Context for anyone changing this repository: contributors and AI coding assistants. Read this
first; it links to the full docs.

**Keep it current:** if a change makes anything here wrong, update this file in the same pull
request.

## What this is

The **end-to-end suite** of QuickChess: Playwright (TypeScript) drives real browsers against the
real frontend (Next.js static export) and backend (Express + WebSockets), built from source, on
the **shared test database**. Two players are two browsers: **White in Chromium, Black in Firefox**; phone tests pair an
emulated Pixel 7 (Chromium) with an iPhone 15 (WebKit); every main screen gets an axe-core
accessibility scan.

- Apps: [QuickChess_Frontend](https://github.com/Quick-Chess/QuickChess_Frontend),
  [QuickChess_Backend](https://github.com/Quick-Chess/QuickChess_Backend). Their pull requests
  run this suite (their `pr-checks.yml` calls `.github/workflows/e2e.yml` here).

## Commands

| Command                                               | What                                                            |
| ----------------------------------------------------- | --------------------------------------------------------------- |
| `npm ci` · `npm run browsers:install`                 | Install; Chromium, Firefox and WebKit                           |
| `npm test`                                            | The whole suite (apps running: docs/running-locally.md)         |
| `npm run test:api` / `test:ui` / `test:matchmaking`   | One project: the API suite / the browser suite / the Play tests |
| `npm run test:ui-mode` / `test:headed` / `test:debug` | Playwright's UI mode / visible browsers / inspector             |
| `npm run check`                                       | Type check, ESLint, Prettier (what CI checks besides the suite) |
| `npm run serve:frontend`                              | Serve the frontend's build on :4173 like production             |

## Layout

```
playwright.config.ts        projects: setup → api, ui, matchmaking (one worker); retries and reporters for CI
src/                        imported as #src/… (package.json "imports")
  config/env.ts             settings from the environment (zod)
  data/accounts.ts          Account, Side; new throwaway accounts (playerAccount, throwawayAccount)
  data/chess.ts             move sequences (FOOLS_MATE, OPENING)
  api/setup.ts              backend API for setup: apiContext, signUpAccount (sign-up + the email code), health
  api/client.ts             the API suite's HTTP client, expectError, GameSocket (the game WebSocket)
  api/matchmaking.ts        Play over the API (play, search), for both suites' Play tests
  fixtures/ui.ts            browser test: white/black (own browsers), phones, extraPlayer(), secondDevice(), startGame()
  fixtures/api.ts           API test: newPlayer(), openSocket(), takeSeat(), game()
  fixtures/api-players.ts   API players for browser tests (apiPlayer, disposeApiPlayers)
  ui/pages/                 page objects; their expect…() methods assert
  ui/a11y.ts                expectAccessible (axe-core), expectNoSidewaysScroll
tests/
  setup/                    backend-ready.setup.ts (the backend is ready)
  api/<area>/               auth, games, realtime, spectating, history, bots, platform, matchmaking
  ui/<area>/                auth, lobby, game, spectating, history, bots, devices, accessibility, site, matchmaking
scripts/                    serve-frontend.mjs (Amplify-like static server), summary.mjs (CI summary),
                            report-site.mjs (the report home page), tls-proxy.mjs (HTTPS in CI)
.github/workflows/          e2e.yml (reusable: builds both apps, runs, uploads the report site), pr-checks.yml,
                            pages.yml (main: runs e2e.yml, publishes the site to GitHub Pages)
```

## Rules

- Tests act and assert like a player: roles and labels, the visible text. No sleeps
  (`waitForTimeout` is a lint error); wait for states. Details: docs/writing-tests.md.
- Each test plays **its own game on accounts of its own** (signed up when it starts) and finds the
  game by id: one device per account and one game per player (backend #163, #175) rule out
  sharing. Tests that sign in or out use `signedIn: false`.
- In browser tests the API is for setup only, never to fake a player's action.
- A new test goes in its suite and feature folder (`tests/ui/<area>/` or `tests/api/<area>/`).
  Anything that presses Play goes in a `matchmaking/` folder: that project runs one test at a time.
- Accounts: every test signs up its own (`src/data/accounts.ts`, docs/test-accounts.md); no secrets.
  Never commit `.env`. The test database is public: fake data only.
- Comments and docs in plain English explaining why; record design choices in DECISIONS.md.

## Workflow

Same as the app repositories: an issue (type + module labels), a branch
`<type>/<issue>-<name>`, a pull request that says `Closes #N` with the `READY_FOR_REVIEW` label,
the issue assigned to you and **In Code Review** on the [board](https://github.com/orgs/Quick-Chess/projects/3).
A reviewer approves; the author squash-merges. See CONTRIBUTING.md.
