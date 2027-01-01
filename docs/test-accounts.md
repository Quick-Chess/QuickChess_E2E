# The test accounts

[← README](../README.md)

The tests of a spec file **share its accounts**: signed up by the first test that needs them,
used by the file's tests one after another (GitHub issues #22, #61, #104, #105). Tests that sign in,
sign out or delete an account have new ones. All on the shared test database:

| Account                         | Plays                                             | Made by                                                                                                                                                                                |
| ------------------------------- | ------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `e2etmp_w_…`                    | White (Chromium, or the Android phone)            | the `white` / `phones` fixture (`src/fixtures/ui.ts`); shared by the file with `reuseAccounts()`                                                                                       |
| `e2etmp_b_…`                    | Black (Firefox, or the iPhone)                    | the `black` / `phones` fixture; shared likewise                                                                                                                                        |
| `e2etmp_…` (more)               | anyone else                                       | `extraPlayer()`: the file's n-th extra account; `extraPlayer({ fresh: true })`: a new one                                                                                              |
| `e2etmp_…`                      | players that start logged out                     | `signedIn: false`, sign-up tests: new for that test                                                                                                                                    |
| none                            | a visitor (public pages, the login redirect)      | `guest`: a browser with no account                                                                                                                                                     |
| `e2etmp_adm_<run id>_<attempt>` | the admin (`ui/admin/admin.spec.ts`, #95)         | the backend at startup, from `ADMIN_*` in `e2e.yml`: new each run; the suite gets it as `E2E_ADMIN_USERNAME` / `E2E_ADMIN_PASSWORD` and signs in once per worker (the `admin` fixture) |
| `e2etmp_…`                      | the API suite's players, shared by one file       | `reusePlayers()` (`src/fixtures/api.ts`): signed up on first use                                                                                                                       |
| `e2etmp_…`                      | API players whose session ends or who are deleted | `newPlayer()`: new for that test only                                                                                                                                                  |

- **Why not shared more widely:**
  - one device per account (backend PR #163): a sign-in ends the account's other sessions, so a
    test or run signing in to a shared account would sign the others out mid-game;
  - one game per player (backend #175): two tests playing on one account at once would be refused
    ("you already have a game").
- **Shared within a file** (the browser suite's `reuseAccounts()`, the API suite's `reusePlayers()`,
  `src/api/pool.ts`): the file's tests run one after another on one worker, so they never play at once. After each test
  every connection is closed and any game the players still have is cancelled or resigned, so the
  next test starts with the players free. A failed test restarts the worker, with new accounts.
  Counts (the record, past games) keep the earlier tests' games: tests compare before and after,
  and find their own game by id. A test that signs an account out, signs it in on another device
  or deletes it uses `newPlayer()` instead.
- **Signed up, then logged in from the sign-up's session:** the fixture signs the account up
  through the API, enters the email code (below) and opens the player's browser with that session (saved in the test's output
  folder). A test that exercises the login form uses `signedIn: false` and starts logged out.
- **The email code** (backend #18): a new account enters a 6-digit code sent to its email. No email
  is sent here: the backend's `TEST_VERIFICATION_CODE` makes every code that one, and the tests
  enter it (the same variable, default `123456`).
- **Names:** White and Black have 15 characters (`e2etmp_w_` + 6), an everyday username length;
  the pages are checked for fit on phones with them. The longest names (30) are frontend #146.
- **Passwords:** random, made per test. No secrets to set.
- **How many:** about two sign-ups per browser test, and for the API suite a few per file plus the
  tests that need a new account: about 250 a run. CI
  allows 1000 an hour (`RATE_LIMIT_SIGN_UP` in `e2e.yml`), and as many codes a minute
  (`RATE_LIMIT_VERIFY_EMAIL`).
- **Deleted by the nightly cleanup** like all test data: the test database deletes accounts older
  than 7 days (backend #117).
- **Never personal:** the test database is public.
- **The admin account** is the one account the tests don't sign up: the backend creates it when
  it starts (only an admin can make an admin). It is new each run, so its random password is known
  to that run alone. Locally, set `E2E_ADMIN_USERNAME` and `E2E_ADMIN_PASSWORD` in `.env` to your
  backend's admin to run those tests; without them they are skipped.
