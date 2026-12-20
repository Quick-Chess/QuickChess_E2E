# The test accounts

[← README](../README.md)

CI plays with two **permanent** accounts on the shared test database:

| Account     | Plays            | Password secret      |
| ----------- | ---------------- | -------------------- |
| `e2e_white` | White (Chromium) | `E2E_WHITE_PASSWORD` |
| `e2e_black` | Black (Firefox)  | `E2E_BLACK_PASSWORD` |

- **Created once, by the suite itself:** the setup step logs in; on the very first run (no such
  account yet) it signs the account up with the secret's password. Nothing to do by hand.
- **Kept:** the test database's nightly cleanup keeps accounts whose username starts with `e2e_`
  (backend issue #110). Their games older than 7 days are still deleted, so they never pile up.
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
still has the old one. Either change the password in the app first, then the secret, or delete
the account on the test database and let the next run create it again.
