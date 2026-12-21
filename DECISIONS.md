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
  each run (no secrets, but not the one-time users asked for).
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
