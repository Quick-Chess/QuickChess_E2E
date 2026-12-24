import { expectError, newHttpClient, signUpPlayer } from '../../src/api-client.ts';
import { expect, test } from '../../src/api-fixtures.ts';
import { throwawayAccount } from '../../src/fixtures.ts';

/**
 * Accounts and sessions over HTTP: sign-up, sign-in, /me, sign-out, through better-auth's routes
 * (/api/auth/*, backend #138), as the website and the app call them. Its error bodies are
 * `{ code, message }`, with its own codes.
 */

const SIGN_UP = '/api/auth/sign-up/email';

test('sign-up answers 200 with the user and starts a session', async () => {
  const account = throwawayAccount();
  const player = await signUpPlayer(account);
  const me = await player.http.get('/me');
  expect(me.status()).toBe(200);
  expect(await me.json()).toMatchObject({
    user: { username: account.username, email: account.email },
  });
  await player.http.dispose();
});

test('sign-up refuses bad input with 400 VALIDATION_ERROR', async () => {
  const http = await newHttpClient();
  const { username, email, password } = throwawayAccount();
  for (const data of [
    { email, password }, // no username
    { username, password }, // no email
    { username, email, password: 'short' }, // under 8 characters
    { username, email: 'not-an-email', password },
    { username: 'a', email, password }, // too short a username
  ]) {
    // better-auth requires a name; the backend replaces it with the username.
    await expectError(
      await http.post(SIGN_UP, { data: { ...data, name: 'e2e' } }),
      400,
      'VALIDATION_ERROR',
    );
  }
  await http.dispose();
});

test('sign-up refuses a username (400) or an email (422) already used', async ({ newPlayer }) => {
  const existing = await newPlayer();
  const http = await newHttpClient();
  const other = throwawayAccount();
  const { username, email } = existing.account;
  await expectError(
    await http.post(SIGN_UP, {
      data: { username, email: other.email, password: other.password, name: username },
    }),
    400,
    'USERNAME_IS_ALREADY_TAKEN',
  );
  await expectError(
    await http.post(SIGN_UP, {
      data: { username: other.username, email, password: other.password, name: other.username },
    }),
    422,
    'USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL',
  );
  await http.dispose();
});

test('sign-in by username or by email; a wrong password or an unknown login is 401', async ({
  newPlayer,
}) => {
  const { account } = await newPlayer();
  const { username, email, password } = account;
  for (const [path, data] of [
    ['/api/auth/sign-in/username', { username, password }],
    ['/api/auth/sign-in/email', { email, password }],
  ] as const) {
    const http = await newHttpClient();
    const response = await http.post(path, { data });
    expect(response.status(), path).toBe(200);
    expect(await response.json()).toMatchObject({ user: { username } });
    expect((await http.get('/me')).status()).toBe(200);
    await http.dispose();
  }
  const http = await newHttpClient();
  const wrong = `${password}-wrong`;
  for (const [path, data, code] of [
    ['/api/auth/sign-in/username', { username, password: wrong }, 'INVALID_USERNAME_OR_PASSWORD'],
    [
      '/api/auth/sign-in/username',
      { username: throwawayAccount().username, password },
      'INVALID_USERNAME_OR_PASSWORD',
    ],
    ['/api/auth/sign-in/email', { email, password: wrong }, 'INVALID_EMAIL_OR_PASSWORD'],
  ] as const) {
    await expectError(await http.post(path, { data }), 401, code);
  }
  await http.dispose();
});

test('without a session: /me and the player routes are 401 MISSING_TOKEN', async () => {
  const http = await newHttpClient();
  for (const response of [
    await http.get('/me'),
    await http.get('/me/games'),
    await http.get('/me/stats'),
    await http.get('/me/past-games'),
    await http.post('/games', { data: { color: 'white' } }),
  ]) {
    await expectError(response, 401, 'MISSING_TOKEN');
  }
  await http.dispose();
});

test('sign-out answers 200 and ends the session', async ({ newPlayer }) => {
  const player = await newPlayer();
  expect((await player.http.get('/me')).status()).toBe(200);
  expect((await player.http.post('/api/auth/sign-out')).status()).toBe(200);
  await expectError(await player.http.get('/me'), 401, 'MISSING_TOKEN');
});
