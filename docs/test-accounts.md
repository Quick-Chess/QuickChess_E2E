# The test accounts

[← README](../README.md)

Every test plays with **accounts of its own**, signed up when it starts on the shared test
database (GitHub issues #22, #61):

| Account           | Plays                                          | Made by                                                                      |
| ----------------- | ---------------------------------------------- | ---------------------------------------------------------------------------- |
| `e2etmp_w_…`      | White (Chromium, or the Android phone)         | the `white` / `phones` fixture, when the test starts (`src/fixtures.ts`)     |
| `e2etmp_b_…`      | Black (Firefox, or the iPhone)                 | the `black` / `phones` fixture, when the test starts                         |
| `e2etmp_…` (more) | anyone else, and players that start logged out | the test that needs them (`extraPlayer()`, `signedIn: false`, sign-up tests) |
| `e2etmp_…`        | the API suite's players                        | `newPlayer()` / `game()` (`src/api-fixtures.ts`)                             |

- **Why per test:**
  - one device per account (backend PR #163): a sign-in ends the account's other sessions, so a
    test or run signing in to a shared account would sign the others out mid-game;
  - one game per player (backend #175): two tests playing on one account at once would be refused
    ("you already have a game").
- **Signed up, then logged in from the sign-up's session:** the fixture signs the account up
  through the API, enters the email code (below) and opens the player's browser with that session (saved in the test's output
  folder). A test that exercises the login form uses `signedIn: false` and starts logged out.
- **The email code** (backend #18): a new account enters a 6-digit code sent to its email. No email
  is sent here: the backend's `TEST_VERIFICATION_CODE` makes every code that one, and the tests
  enter it (the same variable, default `123456`).
- **Names:** White and Black have 15 characters (`e2etmp_w_` + 6), an everyday username length;
  the pages are checked for fit on phones with them. The longest names (30) are frontend #146.
- **Passwords:** random, made per test. No secrets to set.
- **How many:** about two sign-ups per browser test and a few per API test, about 250 a run. CI
  allows 1000 an hour (`RATE_LIMIT_SIGN_UP` in `e2e.yml`), and as many codes a minute
  (`RATE_LIMIT_VERIFY_EMAIL`).
- **Deleted by the nightly cleanup** like all test data: the test database deletes accounts older
  than 7 days (backend #117).
- **Never personal:** the test database is public.
