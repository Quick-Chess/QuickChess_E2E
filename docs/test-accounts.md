# The test accounts

[← README](../README.md)

Every run plays with **its own two accounts**, made for that run on the shared test database
(GitHub issue #22):

| Account           | Plays            | Made by                                                                      |
| ----------------- | ---------------- | ---------------------------------------------------------------------------- |
| `e2etmp_w_…`      | White (Chromium) | the setup (`tests/global.setup.ts`), once per run                            |
| `e2etmp_b_…`      | Black (Firefox)  | the setup, once per run                                                      |
| `e2etmp_…` (more) | anyone else      | the test that needs them (`extraPlayer()`, `signedIn: false`, sign-up tests) |

- **Why per run:** one device per account (backend PR #163). A sign-in ends the account's other
  sessions, so two runs signed in to one account at once (a frontend and a backend pull request)
  would sign each other out mid-game.
- **Signed up, never logged into again:** the setup signs each account up through the API and
  saves the account and its session in `.auth/` (not committed). Every test of the run reuses
  that session; none signs in to these two accounts again.
- **Passwords:** random, made per run, kept only in `.auth/`. No secrets to set.
- **Deleted by the nightly cleanup** like all test data: the test database deletes accounts older
  than 7 days (backend #117).
- **Never personal:** the test database is public.
