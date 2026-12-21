# The test accounts

[← README](../README.md)

CI plays with two accounts on the shared test database, **recreated automatically** whenever
they are missing:

| Account     | Plays            | Password secret      |
| ----------- | ---------------- | -------------------- |
| `e2e_white` | White (Chromium) | `E2E_WHITE_PASSWORD` |
| `e2e_black` | Black (Firefox)  | `E2E_BLACK_PASSWORD` |

- **Log in, else sign up:** before every run the setup step logs in; when that fails because the
  account doesn't exist, it signs the account up with the secret's password. Nothing to do by hand.
- **Deleted by the nightly cleanup like all test data:** the test database deletes accounts older
  than 7 days, these included (backend #117), and the next run simply creates them again.
- **Several runs at once** (a frontend and a backend pull request) may both find an account
  missing: one sign-up wins, the others retry the login for a few seconds (`src/api.ts`).
- **Never personal:** the test database is public. Use generated passwords used nowhere else.

## Setting the secrets (once, by an organization owner)

1. Make two passwords (8 to 72 characters), for example:

   ```bash
   node -e "console.log(require('crypto').randomBytes(18).toString('base64url'))"
   ```

2. GitHub → the **Quick-Chess** organization → **Settings → Secrets and variables → Actions →
   New organization secret**, twice:
   - `E2E_WHITE_PASSWORD` and `E2E_BLACK_PASSWORD`;
   - **Repository access:** selected repositories: `QuickChess_E2E`, `QuickChess_Frontend`,
     `QuickChess_Backend` (their pull requests run the suite too).

3. Run the suite once (Actions → End-to-end → Run workflow): the setup step reports
   `e2e_white: created` and `e2e_black: created`.

## Changing a password

Changing a secret alone breaks the next run ("exists with a different password"): the account
still has the old one. Either change the password in the app first, then the secret, or wait
for the nightly cleanup to delete the account (or delete it on the test database) and let the next
run create it again.
