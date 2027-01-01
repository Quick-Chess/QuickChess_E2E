# QuickChess E2E — decisions log

Every design decision that isn't obvious from the code: what was chosen, what else was
considered, and why. Newest step at the bottom. Format: **Decision** — why. _Alternatives:_ …

## Step 1 — The suite (GitHub issue #1)

- **Its own repository** (the user's choice): it tests the frontend and the backend together, so
  it belongs to neither; both call it.
- **Playwright + TypeScript:** two browser engines in one test, auto-waiting assertions, traces
  and videos for every failure, UI mode. _Alternatives:_ Cypress (one browser per test, no
  second engine in the same test), Selenium (more code for the same).
- **Real apps built from source in CI** (the user's choice): each run checks out the three
  repositories (the PR's commit for the app it changes, `main` for the rest), starts the backend
  on the shared test database and serves the frontend's static build like Amplify. It tests what
  the pull request changes and never touches production. _Alternatives:_ production (tests only
  what's deployed, and pollutes real data and Insights); a staging site (not hosted yet).
- **Two origins of one site, like production:** frontend :4173 and API :3000 on localhost, as
  `chess.` and `chess-api.` are; the session cookies (Secure, SameSite=Lax) behave the same.
- **Two browsers, not two tabs:** White in Chromium (Playwright's browser), Black in Firefox
  (launched per worker): two real players, two engines. `BLACK_BROWSER` exists only for machines
  where Firefox can't start; CI always uses Firefox.
- **Two permanent accounts** (`e2e_white`, `e2e_black`, the user's choice), created by the suite
  itself on the first run (log in, else sign up) with passwords from organization secrets; the
  backend's nightly cleanup keeps `e2e_` accounts (backend #110). _Alternative:_ new accounts
  each run (no secrets, but not the one-time users asked for). Replaced by a new pair per run in
  Step 6.
- **Sessions saved once per run** (setup project), so only the login tests use the form; logout
  logs in through the form first, because logging out ends the session for everyone using it.
  (A session copied from the setup's API context also isn't cleared by the browser on logout:
  its cookie is stored as a domain cookie, the app clears the host cookie.)
- **Fool's mate** for the checkmate test: the fastest possible checkmate (4 half-moves), so the
  full flow (login, invite, moves over WebSockets, result, saved game, replay) runs in seconds.
- **Stable by construction:** no sleeps (lint error), moves wait for "Your move.", Past games is
  reloaded until the game appears (it's saved in the background), each test finds its own game
  by id. One retry in CI only, so a network hiccup shows as "flaky" instead of failing a pull
  request; locally a failure is a failure.
- **Service workers blocked:** the app's offline cache is a production feature; in tests it
  would only make runs differ.
- **Required check** on all three repositories (the user's choice), switched on in the rulesets
  once the suite has been green on a few runs.

## Step 2 — Logout waits for the server (first CI run)

- The first CI run caught a real bug: "Log out" shows the login screen before the server has
  removed the cookies, and the next page load cancelled `POST /auth/logout` (backend log:
  `request aborted`), so the player stayed logged in. Fixed in the frontend (#112, `keepalive`).
- The page object now waits for the server's answer to `POST /auth/logout` and checks it
  succeeded, so the test proves the session really ended, and never races a page load fired in
  the same instant.

## Step 3 — More scenarios, phones and accessibility (GitHub issue #3)

- **Scenarios beyond P0:** game rules, declined draws and rematch, reloads and disconnects, the
  lobby's game list and links (malformed, unknown, pasted, opened while logged out, a full game),
  sign-up and its validation, logging in by email, Past games filters. Each plays its own game.
- **Extra accounts are throwaway** (the user's choice): `e2etmp_…`, signed up by the test that
  needs it (a third player, the sign-up form) and removed by the test database's nightly cleanup.
  _Alternative:_ a third permanent account (another secret for the same coverage).
- **Phones: a Pixel 7 (Chromium) plays an iPhone 15 (WebKit)** (the user's choice), tapping moves,
  and the screens must fit the phone's width. WebKit is Safari's engine: the closest to an iPhone
  Playwright can run. Real devices stay a manual check.
- **Accessibility scans fail on serious and critical problems** (the user's choice) and attach the
  full result. Soft assertions, so one run reports every screen. The first scan found real
  problems (low-contrast text, unnamed board pieces, misused ARIA on Insights), fixed in the
  frontend (#114) instead of excluded here.
- **Time:** about 1 minute of tests (41) on 2 workers, plus the builds: within the 8-minute budget
  for pull requests.
- **HTTPS in CI, like production:** the first CI run showed the iPhone (WebKit) logged out. WebKit
  never sends the apps' Secure session cookies to plain `http://localhost` (Chromium and Firefox
  do). Both apps now sit behind a small TLS proxy (`scripts/tls-proxy.mjs`, WebSockets included)
  with a throwaway self-signed certificate made per run, and the browsers accept it
  (`ignoreHTTPSErrors`): https and wss, as on chess.quadtekk.in. The phone-screen test now also
  checks the player is logged in (a logged-out page has a heading too, so it had passed by
  accident).

## Step 4 — The test accounts are recreated, not kept (GitHub issue #5)

- **Replaces part of step 1:** the test database's nightly cleanup deletes the `e2e_` accounts
  again after 7 days, like all test data (the user's choice, backend #117). The setup's "log in,
  else sign up" recreates them on the next run with the same secret passwords.
- **Concurrent runs:** two runs may both find an account missing and both sign up; the loser gets
  `USERNAME_TAKEN` and retries the login for up to about 7 s before treating it as a wrong
  password. Covered by `tests/test-accounts.spec.ts` (throwaway accounts, a real race).

## Step 5 — The latest report of main on GitHub Pages (GitHub issue #7)

- **Only main, only the latest run** (the user's choice): every publish replaces the whole site,
  https://quick-chess.github.io/QuickChess_E2E/. Pull requests attach the same site to their run.
- **A home page over Playwright's report** (`scripts/report-site.mjs`), in the same design as the
  frontend's and backend's report sites: status, results per file, failed and flaky tests with
  their first error lines, the slowest tests, and the three commits under test. Playwright's own
  report (traces, screenshots, videos) is under `report/`.
- **`pages.yml` calls `e2e.yml`** rather than `e2e.yml` publishing itself: a reusable workflow
  that asked for Pages permissions would need them from every caller, so the app repositories'
  pull request checks would have to grant them. The nightly run moved to `pages.yml`.
- Published also when tests fail: the site shows what failed (and the run fails).

## Step 6 — A new pair of accounts per run (GitHub issue #22)

- **Every run signs up its own White and Black** (`e2etmp_w_…`, `e2etmp_b_…`, 15 characters: an everyday username length; the longest names on phones are frontend #146) instead of
  the two permanent accounts of Step 1 and Step 4. Backend PR #163 made it one device per
  account: a sign-in ends the account's other sessions. Runs of the three repositories overlap on
  the shared test database, and each run's setup signed in `e2e_white` / `e2e_black`, signing
  the other runs out mid-game (E2E #17, #21 and backend #165 failed together). User's call.
- **Sign-up only.** The accounts are new, so the "log in, else sign up" logic, its retries for two
  runs recreating one account, and `tests/test-accounts.spec.ts` are removed. A refused sign-up
  is a real error.
- **No secrets.** Passwords are random per run and live only in `.auth/`. The
  `E2E_WHITE_PASSWORD` / `E2E_BLACK_PASSWORD` organization secrets are unused; an owner can
  delete them.
- _Not taken:_ one run at a time (GitHub's concurrency groups don't span repositories; a lock in
  the database is more code and makes runs wait); a pair per repository (two pull requests of one
  repository still clash).

## Step 7 — Rematch tests removed (GitHub issue #34, backend #177)

- **Rematch is removed** from QuickChess (backend #177): a game's connection closes when it ends
  (`4000`), a finished game leaves server memory at once (a new connection gets `4404`), and the
  end-of-game popup offers View board and Back to lobby.
- **Removed first, in their own PR:** the two rematch browser tests, the rematch WebSocket test,
  the page helpers (`offerRematch`, `acceptRematch`, `declineRematch`, `expectMovedToNewGame`) and
  `rematch` in the `GameView` type. `draw-and-rematch.spec.ts` is now `draw.spec.ts`. Each
  repository's End-to-end check runs this repository's `main`, so the rematch tests must be gone
  before the frontend and backend PRs of #177, and the new end-of-game tests can only come after
  both (GitHub issue #35).

## Step 8 — Two "not found" checks accept the new text (GitHub issue #37, backend #177)

- **Why:** the frontend's PR for #177 (QuickChess_Frontend #167) shows one message for a game that
  can't be found, "Game not found. Try refreshing the page.": a cancelled game's link (the page now
  opens Past games) and a stranger opening someone else's past game. Two tests checked the old
  texts ("No live game with this ID.", "This game is not in your past games.").
- **Both texts accepted, for now:** each repository's End-to-end check runs this repository's
  `main`, so a test expecting only the new text would fail here until the frontend PR merges, and
  the frontend PR fails until this one merges. The two checks accept either text (a regular
  expression; `GamePage.expectError` takes one too). GitHub issue #35, after the frontend and
  backend PRs, keeps only the new text.

## Step 9 — The move after checkmate accepts the end-of-game close (GitHub issue #39, backend #177)

- **Why:** backend PR #178 (story #177) closes a game's connections with `4000` right after the
  result: the finished game leaves server memory at once. The Fool's mate test sent a move after
  the checkmate and expected `GAME_OVER`; now the move gets nothing (the connection is closing),
  or `GAME_NOT_FOUND` if it arrives just before the close.
- **Both answers accepted, for now** (the same reason as Step 8: each repository's End-to-end
  check runs the others' `main`): `GAME_OVER` (backend `main`), or the close with `4000`, with or
  without a `GAME_NOT_FOUND` error first (#178). GitHub issue #35, after #178, keeps only the
  close.
- **Checked** against both backends locally, 3 runs each.

## Step 10 — The end of a game, after backend #177 (GitHub issue #35)

- **New browser tests** (`end-of-game.spec.ts`): the popup shows the result with View board and
  Back to lobby only; View board, a click on the dark area around the popup, Back to lobby followed
  by the game's link, and a reload all open the saved game at `/past-games/<id>`.
- **New API tests** (`websocket.api.spec.ts`): the result, then both connections close with
  `4000` and nothing after; a new connection gets `4404` with no message; `GET /games/<id>` is
  `404 GAME_NOT_FOUND`; the rematch messages are `INVALID_MESSAGE`.
- **Only the new behaviour now** (Steps 8 and 9 accepted both while the PRs were open): the
  Fool's mate test expects the close with `4000` (or `GAME_NOT_FOUND` just before it), the two
  "not found" checks expect "Game not found. Try refreshing the page.", and
  `GamePage.expectError` takes a string again.
- **The saved game is reloaded if needed** (`PastGamesPage.expectSavedGameOpen`): it is saved in
  the background, so a page opened in the moment before the save shows "Game not found. Try
  refreshing the page."; the test reloads, as a player would. _Not taken:_ waiting for the save
  through another page first (it would move that player away from the popup under test).
- Bot games are unchanged: no test change.

## Step 11 — Accounts through better-auth's routes (GitHub issue #42, backend #161)

- **Why:** the backend's `/auth/signup`, `/auth/login`, `/auth/refresh` and `/auth/logout` were
  temporary wrappers around better-auth (backend #131). The website and the app use
  `/api/auth/*` since frontend #164, and backend #161 removes the wrappers; its End-to-end check
  runs this suite, so the suite moves first (`/api/auth/*` is already on the backend's `main`).
- **Setup and the API client:** accounts are signed up through `POST /api/auth/sign-up/email`
  (with `name` = the username, which better-auth requires; it answers `200`) and signed in
  through `POST /api/auth/sign-in/username`.
- **Error codes:** `errorCodeOf` reads both bodies, the backend's `{ error: { code } }` and
  better-auth's `{ code }`. It moved from `api-client.ts` to `api.ts`, because the setup needs it
  too and `api-client.ts` → `fixtures.ts` → `api.ts` would be an import cycle.
- **`auth.api.spec.ts`** checks better-auth's answers: `400 VALIDATION_ERROR` (the backend's
  sign-up rules), `400 USERNAME_IS_ALREADY_TAKEN`, `422 USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL`,
  sign-in by username and by email, `401 INVALID_USERNAME_OR_PASSWORD` (a wrong password or an
  unknown user, the same answer) and `INVALID_EMAIL_OR_PASSWORD`, sign-out `200`.
- **`websocket.api.spec.ts`:** signs out through `/api/auth/sign-out`; `4409` is named
  `SESSION_ENDED`, as in the frontend and the backend.
- The browser tests are unchanged: they sign in through the website, and `Header.logOut` waits for
  whichever sign-out route it calls.

## Step 12 — Play vs computer in the browser (GitHub issue #14)

- **Each bot test on its own account** (`extraPlayer()`): the backend allows one game against the
  computer per account at a time, so the run's two shared accounts would collide. The one
  exception is the phone test, the only bot game on the run's White.
- **The fake engine's line, not a scripted engine per test:** `BOT_FAKE_LINE=e7e5,d8h4` (already
  set for the API suite) mates with Fool's mate as Black and otherwise plays the first legal move
  in alphabetical order (as White: a3). The player's moves in each test were checked against that
  rule beforehand, so every reply is known.
- **`MAX_BOT_GAMES=50` in `e2e.yml`:** the default (3) turned parallel tests away with "the
  computer is busy".
- **No draw scenario:** the maintainer removed draw offers from bot games (backend #185, frontend
  #171); the tests check that the button is gone and the server refuses the messages.
- **The flag-off case** (the lobby card hidden when `GET /bots` says `enabled: false`) is left to
  the frontend's unit tests: CI runs one backend, with bot games on.
- **Analysis with the real engine:** Stockfish's WebAssembly from the frontend's build, in
  Chromium; Fool's mate is 5 positions, done in seconds. `serve-frontend.mjs` now sends `.wasm` as
  `application/wasm`, as Amplify does.
- **Accessibility scans wait for entry animations** (`a11y.ts`): the setup's character cards fade
  in, and axe measuring them half-way reported contrast problems a player never sees. Endless
  animations (spinners) are not waited for.
- **Found by these tests:** a takeback back to an earlier move count brought the old move back on
  the board (frontend #173, fixed there).

## Step 13 — Own accounts per test; tests for before and after one game per player (GitHub issue #61, backend #175)

- **Every test signs up its own White and Black** (`sideAccount` in `src/fixtures.ts`, made on
  first use and shared by `white` and the Android phone, `black` and the iPhone) instead of the
  run's two accounts of Step 6. Backend #175 allows one game per player: tests running in
  parallel on the same two accounts would be refused ("you already have a game"), and a test
  that leaves a waiting game behind would block the next one. The setup keeps only "the backend
  is ready"; `.auth/` is gone (each session is saved in the test's output folder).
- **The same 15-character names** (`e2etmp_w_…`, `e2etmp_b_…`), so the phone layout checks see
  the same names as before.
- **About 250 sign-ups a run** (two per browser test, the API suite's own), under CI's
  `RATE_LIMIT_SIGN_UP=1000` an hour.
- **API tests that pass before and after backend #175:** the colour test creates each game with a
  new player; the bots test accepts `BOT_GAME_LIMIT` or `GAME_IN_PROGRESS`; the `/me/games` test
  is removed (the route becomes `GET /me/game`, one game or `null`), and #62 adds its test.
- **Three browser tests on hold** (`test.fixme`): the lobby's list, coming back from it, and the
  bot page's Continue links. The backend PR's End-to-end check runs the frontend's `main`, which
  reads `GET /me/games` and `BOT_GAME_LIMIT`; with the new backend it hides them until frontend
  #183. #62 turns the three back on with the new answers.
- _Not taken:_ the browser tests one at a time (much slower, and a waiting game left behind still
  blocks the next test for up to a minute); a frontend that accepts both answers first (temporary
  code in the app and one more frontend PR). User's call.

## Step 14 — Public games, part 1: spectator tests (GitHub issue #57, backend #201, frontend #181)

- **Two new files:** `tests/api/spectators.api.spec.ts` (the HTTP answers by role and the
  spectator's WebSocket) and `tests/spectators.spec.ts` (watching in the browser, Watch then
  Join as player). They need backend #201 and frontend #181 on `main`.
- **`MAX_SPECTATORS_PER_GAME: 2` in the job's environment** (`e2e.yml`), read by the backend and
  the tests (`config.maxSpectatorsPerGame`), so the limit (`4430`) is reached with three
  accounts. _Not taken:_ 51 accounts against the default 50.
- **`GameSocket.seen()`** finds a message received at any time, for messages whose order around
  others isn't part of the protocol: a new spectator's `spectators` count arrives just before
  its first `game_state`, and a spectator who takes the seat gets `opponent_presence` just before
  the player's state. `next()` keeps its order for everything else.
- **A full private game now says "This game is private."** (`lobby-and-links.spec.ts`), instead
  of "This game already has two players." A waiting public game opens the Join-or-watch card,
  so the browser helper for public games presses **Join as player**; private games (the default,
  `startGame`) open as before.
- **Not here:** the one-game-per-player cases for spectators (backend #175: `GAME_IN_PROGRESS`
  and close `4431` while you have a game), added with that rule; "View replay" for spectators
  (part 2, #58).
- **Checked locally** against the two PRs: the whole suite passed (the iPhone on Chromium: this
  machine's WebKit lacks system libraries), and the new tests 3 times in a row.

## Step 15 — One game per player: tests for the new answers, the three tests back on (GitHub issue #62, backend #175, frontend #183)

- **`tests/api/one-game.api.spec.ts`:** `409 GAME_IN_PROGRESS` (with `details: { gameId, status }`)
  for create, join and a bot game while you have a game, waiting or being played, against a
  person or the computer; your game is untouched; your own link still opens it; free again after
  a resignation or a cancel; `GET /me/game` (null, waiting, active, never someone else's, null
  after the end; `/me/games` is gone).
- **The join order as built:** your own game, then another game, then the seats. So a player
  with a game who opens a full game gets `GAME_IN_PROGRESS`, not `GAME_FULL` (backend #175's
  review changed the order #62 first described).
- **`bots.api.spec.ts`** expects only `GAME_IN_PROGRESS`, with the bot game's id and status;
  **`auth.api.spec.ts`** checks `/me/game` without a session.
- **The three tests of Step 13 are back on:** the lobby's "Your current game" (one card, frontend
  #183), leaving a game in play and coming back through it, and the bot setup's refusal, now
  **Go to your game**. No `test.fixme`, `BOT_GAME_LIMIT` or `/me/games` is left.
- **Checked locally** against both apps' `main`: the whole suite passed (133, nothing skipped),
  and the changed files 3 times in a row.

## Step 16 — 4 workers in CI (GitHub issue #67)

- **`workers: CI ? 4 : undefined`** (was 2). The suite has grown to about 133 tests, every test
  signs up its own accounts and plays its own game (Step 13), and `fullyParallel` was already
  on. GitHub's standard Linux runner for a public repository has 4 CPUs and 16 GB.
- **Watched:** a browser test opens two browsers (Chromium and Firefox), and the backend,
  frontend and HTTPS proxy share the machine, so 4 workers means up to 8 browsers at once. Timer
  tests (the 1-minute rules) must stay reliable. Sign-ups per run don't change.
- **Measured:** see the pull request (CI runs at 2 and at 4 workers). Locally the whole suite also
  passes on 8 workers (16 CPUs).
- _Not taken:_ sharding across several CI jobs (each job builds both apps again; worth it only if
  the suite outgrows one runner).

## Step 17 — Public games, part 2: replay and profile tests (GitHub issue #58, backend #202, frontend #182)

- **Two new files:** `tests/api/public-games.api.spec.ts` (the three routes) and
  `tests/public-games.spec.ts` (the result screen, the replay, profiles, a private game).
- **`finishGame(white, black, visibility)`** (`src/api-client.ts`): a game finished over the API
  (e4, then Black resigns) and waited for until saved. Both suites use it.
- **Load more needs 21 public games:** the browser test plays them over the API between two API
  accounts, then a browser user opens a replay and clicks a name. Playing 21 games
  in the browser would take minutes. Its timeout is 180 s.
- **A replay opened right after the end** may meet an unsaved game: the page retries once, and
  the test reloads on "This game isn't available." (as Past games does).
- **Not here:** Copy replay link's clipboard (the browser's permission prompt; the unit tests
  cover what is copied), the swipe (unit tests), and "Deleted player" (account deletion isn't
  built).

## Step 18 — Play: end-to-end tests, one at a time (GitHub issue #83, backend #242, frontend #202)

- **One file, in order, one worker** (`tests/play.spec.ts`, `mode: 'default'`): Play pairs any two
  searchers on the server, so a search from a test running in parallel could take this test's
  player. Only this file presses Play; every other spec makes games by link or against the
  computer, which Play never matches. Each test leaves no search behind (matched, cancelled,
  expired, or its page closed: the server ends a search the moment its page goes away). The API
  checks of Play are in the same file for the same reason, not in `tests/api/`.
- **A 15-second search in CI** (`PLAY_SEARCH_TIMEOUT_MS=15000` in `.github/workflows/e2e.yml`), so
  the expiry is seen ("No opponent found", close `4001`). Against a server with the 5-minute default
  (a local run) the two expiry tests skip.
- **Colours are drawn at random:** the tests read who is White from the page (`expectMatched`)
  and let White move.

## Step 19 — The Spectate list; spectators never take the seat (GitHub issue #84, backend #243, frontend #203)

- **`tests/spectate.spec.ts`** (browser and API): the list is the whole server's and other tests run
  at the same time, so each test looks only for its own games by id, never at the list's length or
  first tile. The order is checked between the test's own two games.
- **Play searches and the list** are checked in `tests/play.spec.ts` (only that file presses Play).
- **`src/api-players.ts`:** `apiPlayer()` / `disposeApiPlayers` for API players inside browser tests
  (Play and Spectate both use it).
- **Changed:** a spectator no longer takes the seat. `spectators.spec.ts`: Watch, no Join button, the
  game appears when someone joins by link. `api/spectators.api.spec.ts`: a spectator's `join` →
  `NOT_A_PLAYER`, the seat stays empty.

## Step 20 — Spectators On/Off and the link rules (GitHub issue #85, frontend #204, backend #247)

- **`LobbyPage.createGame(side, { spectators })`** replaces `{ public }`. Left out, the page's default
  is checked to be On; `false` switches it Off. `startGame` passes it through.
- **Tests that need a private game say so** (`spectators: false`): "This game is private.", the
  Spectators Off badge, never listed in Spectate. Every other game now has Spectators On, as a
  person creating one would leave it.
- **A waiting game's link asks only "Join this game?"**, even with Spectators On; watching a waiting
  game goes through `/spectate` (Hide waiting games off, then Spectate).
- **New:** the lobby's options in order with the switch On; a game being played with Spectators On
  opened by a third person's link → "Watch this game?", then watching.

## Step 21 — A link to a game being played watches it at once (GitHub issue #89, frontend #208)

- `GamePage.watch(gameId)` opens the link and expects watching at once, and no "Watch this game?"
  card. Every test that watches by link goes through it, or (spectators.spec) checks the same.
- Unchanged: a waiting game's link asks "Join this game?"; Spectators Off says "This game is
  private."

## Step 22 — A watched waiting game cancelled (GitHub issue #91, frontend #210)

- `spectators.spec.ts`: the player creates a game, a friend watches it from Spectate (Hide waiting
  games off), the player cancels it → without a reload, the friend sees "This game was closed" and
  no board. The bug was the board staying until a reload.

## Step 23 — New accounts enter an email code (GitHub issue #99, backend #18, frontend #215)

- **A known code, not an inbox:** `TEST_VERIFICATION_CODE=123456` in `e2e.yml`, read by the backend
  (every code is that one) and by the tests. The backend refuses it outside the test database. _Not
  taken:_ turning verification off for the tests (they would no longer use the real path), a fake
  email server.
- **`signUpAccount`** signs up and enters the code, for the browser and the API tests;
  `SignupPage.verifyEmail` does it on the page.
- **Both work with apps from before #18**, where signing up logs in at once: this is merged first, and
  the nightly run must pass meanwhile. The two checks for that can go once both apps have it.

## Step 24 — The layout: tests by suite and feature, src by role (GitHub issue #103)

- **`tests/ui/<area>/` and `tests/api/<area>/`**, one folder per feature. A test is found by what it
  covers, and one suite or area runs alone (`npm run test:api`, `npx playwright test tests/ui/game`).
  _Not taken:_ one flat folder per suite (36 files, growing); tags only (the files would stay mixed).
- **`src/` by role:** `config/`, `data/`, `api/`, `fixtures/`, `ui/`. Imported as `#src/…`
  (package.json `imports`, which Node, TypeScript and Playwright all read), so moving a test never
  breaks its imports. _Not taken:_ tsconfig `paths` (TypeScript only, not Node).
- **A `matchmaking` project with one worker** for every test that presses Play, UI and API. Play
  pairs any two searchers on the server, so those tests must never overlap. Before, one file held
  them all (`mode: 'default'`); now they are split by suite, so the limit moved to the project.
- **Mixed files split by suite:** `play.spec.ts` and `spectate.spec.ts` into their browser and
  API parts (the Play helpers into `src/api/matchmaking.ts`); Cancel on a private waiting game into
  `tests/ui/lobby/`; the readiness check from `pages.spec.ts` into the API suite.
- **Nothing a test checks changed:** the same 184 tests with the same titles (compared with
  `playwright test --list`). Phases 2 and 3 (#104, #105) split combined tests and reuse accounts.

## Step 25 — API scenarios: one behaviour per test, accounts shared per file (GitHub issue #104)

- **One behaviour per test.** A test used to walk through several rules (create, then each
  refusal, then the join…); a failure hid every rule after it, and the test outgrew the 30-second
  limit on the slow test database. Each test now checks one rule, named in its title, in
  arrange / act / assert blocks. Big files are split by what they cover (`games.spec.ts` into
  create, read, join, cancel, current game and the two one-game files).
- **Accounts shared per file** (`reusePlayers()`, `src/api/pool.ts`). A sign-up with its email
  code costs about 6 s on the test database, most of a test's time. The file's tests run in order
  on one worker (`mode: 'default'`), so its players never play two games at once; after each test
  every socket is closed (before the fixtures' own teardown) and any game left is cancelled or
  resigned, then `/me/game` is checked empty. Counts are compared before and after.
  _Not taken:_ one pool per worker across files (a file's failure would leave others' players
  mid-game); fixed accounts (one device per account signs the others out).
- **Response schemas** (`src/api/schemas.ts`, zod, already a dependency), taken from the backend's
  types and checked by `expectJson`: a field renamed or dropped fails the test that reads it.
- **New coverage:** the email code's refusals; every route's access (public, players, admins);
  helmet's headers, CORS and the cookie's flags (the API only: the website's headers come from
  Amplify, which CI doesn't run); bad WebSocket input.
- **Response times, reported, not enforced:** every request is timed by route
  (`src/api/timing.ts`) and `api-timings-reporter.ts` writes the p50 / p95 / max per route into the
  run's summary, warning when a route's p95 is over its budget (1 s; 5 s for sign-up and sign-in,
  which hash the password and send an email). A limit that fails tests would fail every run on
  the shared test database in Singapore (3 s sign-ups from CI), not the backend.
- **Lessons from the first run:** the server ignores socket messages sent before
  `authenticated`, so the cleanup waits for it before resigning, then for `game_saved`, so the next
  test reads a saved record. `expectJson` returns the body as sent: zod's parsed copy drops fields
  the schema doesn't list. Requests may take 30 s (not `actionTimeout`'s 10 s) and API tests 60 s:
  a file's first test signs up its players on the busy test database.

## Step 26 — Browser scenarios: one behaviour per test, accounts shared per file (GitHub issue #105)

- **The browser suite follows Step 25:** combined tests split into one rule each (the end-of-game
  popup, promotion, one device, the replay's buttons, the Spectate list, bot games, phones,
  accessibility per screen), steps shared in helpers at the top of each file.
- **`reuseAccounts()`** (`src/fixtures/ui.ts`): a file's White and Black, and its extra players,
  are signed up once and kept in the worker's memory with their sessions. The `sideAccount`
  fixture is torn down after the players' browsers, and then ends any game they still have
  (`endGameOf`, as in the API suite), so the next test starts free. A failed test restarts the
  worker, with new accounts. Tests that sign in, sign out or need an empty record keep new
  accounts (`signedIn: false`, `extraPlayer({ fresh: true })`).
- **`guest`:** a browser with no account, for the public pages and the login redirect; they signed
  up an account they never used before.
- **What a shared account can't check:** counts and empty lists (the record, "No public games
  yet"). Those tests use new accounts, or check the game by its id.

## Step 27 — The admin area: an admin account per run (GitHub issue #95, frontend #153)

- **Why:** the frontend's admin area needs an admin flow and axe scans, and no test could sign in
  as an admin: the backend creates its default admin only when missing, so the fixed `e2e_admin`
  kept the random password of the first run of the day.
- **Decided:** `e2e.yml` names the admin `e2etmp_adm_<run id>_<attempt>` with a new random
  password (masked), and passes both to the suite. No secrets (a reusable workflow only sees its
  caller's); the nightly cleanup deletes the account after 7 days, like any `e2etmp_` account.
- **One device per account:** the `admin` fixture signs the admin in once per worker and reuses
  that session, and `ui/admin/admin.spec.ts` is the only file that uses it, its tests one after
  another (`reuseAccounts()`). The admin screens' axe scans are there, not in
  `accessibility.spec.ts`, for the same reason.
- **One behaviour per test (Steps 25, 26):** the Overview, Logs and Users each, then a ban, a
  lifted ban and "sign out everywhere". Those three end the player's session, so each signs up a
  new player (`extraPlayer({ fresh: true })`); the rest use the file's White.
- **Local runs:** without `E2E_ADMIN_USERNAME` and `E2E_ADMIN_PASSWORD` the admin's tests are
  skipped; the player's tests always run.

## Step 28 — The admin's bot monitoring (GitHub issue #97, frontend #175)

- In `ui/admin/admin.spec.ts`, with the run's admin, one test each: the Overview's bot numbers
  show; the Bot games screen opens at 7 days and is scanned by axe; 30 days is kept in the link
  (`?range=30d`).
- **Either answer:** the shared test database may or may not hold bot games in the range, so the
  screen may show the totals or "No games against the computer in this range." Both pass; the
  numbers themselves are checked by the frontend's unit tests.
