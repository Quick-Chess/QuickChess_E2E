# Running the suite locally

[← README](../README.md)

The suite needs both apps running. Clone the three repositories side by side:

```
QuickChess_Backend/   QuickChess_Frontend/   QuickChess_E2E/
```

## 1. The backend (shared test database)

In `QuickChess_Backend`, with its `.env` set up for the test database (its README):

```bash
CORS_ORIGINS=http://localhost:4173 npm run dev     # API on http://localhost:3000
```

`CORS_ORIGINS` must allow the frontend's address below. To run the spectator limit test
(`tests/api/spectating/spectators.spec.ts`), give the backend **and** the tests `MAX_SPECTATORS_PER_GAME=2`,
as CI does; without it in the tests' environment, that one test is skipped.

Every test signs up accounts and enters their email code, so the backend also needs
`TEST_VERIFICATION_CODE=123456` (already in its `.env.example`) and high limits:
`RATE_LIMIT_SIGN_IN=1000 RATE_LIMIT_SIGN_UP=1000 RATE_LIMIT_VERIFY_EMAIL=1000`.

## 2. The frontend, built like production

In `QuickChess_Frontend`:

```bash
NEXT_PUBLIC_BACKEND_URL=http://localhost:3000 npm run build
```

Then in `QuickChess_E2E`:

```bash
npm run serve:frontend       # serves ../QuickChess_Frontend/dist on http://localhost:4173
```

This is what CI does: the frontend and the API on two origins of the same site, like
`chess.quadtekk.in` and `chess-api.quadtekk.in`.

**Quicker while developing the frontend:** its dev server (`npm run dev`, port 5173) works too:
set `FRONTEND_URL=http://localhost:5173` in `.env` and start the backend with
`CORS_ORIGINS=http://localhost:5173`.

## 3. The tests

```bash
cp .env.example .env    # only if the apps run elsewhere than the defaults
npm test
```

No accounts to set up: every test signs up its own players (docs/test-accounts.md).

| Command                                             | What                                                          |
| --------------------------------------------------- | ------------------------------------------------------------- |
| `npm test -- tests/ui/game/checkmate.spec.ts`       | One file                                                      |
| `npm test -- -g "Fool"`                             | Tests whose title matches                                     |
| `npm run test:ui-mode`                              | UI mode: watch, pick tests, time-travel through every step    |
| `npm run test:api` / `test:ui` / `test:matchmaking` | One project: the API suite, the browser suite, the Play tests |
| `npm run test:headed`                               | Show the browsers                                             |
| `npm run test:debug`                                | Step through with the inspector                               |
| `npm run report`                                    | Open the last HTML report                                     |
| `npx playwright show-trace <trace.zip>`             | Open a trace from a CI artifact                               |

## HTTPS, like CI

CI serves both apps over HTTPS (`scripts/tls-proxy.mjs` with a throwaway certificate), because
WebKit (the iPhone tests) only sends the Secure session cookies over HTTPS. Locally, Chromium and
Firefox are fine with http. To run exactly like CI:

```bash
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj "/CN=localhost" \
  -addext "subjectAltName=DNS:localhost,IP:127.0.0.1" -keyout key.pem -out cert.pem
node scripts/tls-proxy.mjs 4443 4173 cert.pem key.pem &
node scripts/tls-proxy.mjs 3443 3000 cert.pem key.pem &
```

Build the frontend with `NEXT_PUBLIC_BACKEND_URL=https://localhost:3443`, start the backend with
`CORS_ORIGINS=https://localhost:4443`, and set `FRONTEND_URL=https://localhost:4443` and
`API_URL=https://localhost:3443` in `.env`.

## Windows

- If Playwright refuses to start Firefox with "Host system is missing dependencies" although it
  is installed, set `PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS=1`.
- If Firefox still can't start on your machine, run Black in a second Chromium:
  `BLACK_BROWSER=chromium npm test`. It is still a separate browser; CI always uses Firefox.
- Likewise for WebKit (the iPhone tests): `IPHONE_BROWSER=chromium` emulates the iPhone in
  Chromium. CI always uses WebKit.
- Your local backend's `MAX_LIVE_GAMES` must allow many games at once (CI uses 200): the suite
  plays several in parallel. Start it with `MAX_LIVE_GAMES=200`.
