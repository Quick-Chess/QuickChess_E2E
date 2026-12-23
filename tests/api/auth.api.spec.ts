import { expectError, newHttpClient, signUpPlayer } from '../../src/api-client.ts';
import { expect, test } from '../../src/api-fixtures.ts';
import { throwawayAccount } from '../../src/fixtures.ts';

/** Accounts and sessions over HTTP: sign-up, login, /me, logout. */

test('sign-up answers 201 with the user and starts a session', async () => {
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
    await expectError(await http.post('/auth/signup', { data }), 400, 'VALIDATION_ERROR');
  }
  await http.dispose();
});

test('sign-up refuses a username or an email already used: 409', async ({ newPlayer }) => {
  const existing = await newPlayer();
  const http = await newHttpClient();
  const other = throwawayAccount();
  await expectError(
    await http.post('/auth/signup', {
      data: { username: existing.account.username, email: other.email, password: other.password },
    }),
    409,
    'USERNAME_TAKEN',
  );
  await expectError(
    await http.post('/auth/signup', {
      data: { username: other.username, email: existing.account.email, password: other.password },
    }),
    409,
    'EMAIL_TAKEN',
  );
  await http.dispose();
});

test('login with the username or the email; a wrong password or an unknown login is 401', async ({
  newPlayer,
}) => {
  const { account } = await newPlayer();
  for (const login of [account.username, account.email]) {
    const http = await newHttpClient();
    const response = await http.post('/auth/login', {
      data: { login, password: account.password },
    });
    expect(response.status(), login).toBe(200);
    expect(await response.json()).toMatchObject({ user: { username: account.username } });
    expect((await http.get('/me')).status()).toBe(200);
    await http.dispose();
  }
  const http = await newHttpClient();
  await expectError(
    await http.post('/auth/login', {
      data: { login: account.username, password: `${account.password}-wrong` },
    }),
    401,
    'INVALID_CREDENTIALS',
  );
  await expectError(
    await http.post('/auth/login', {
      data: { login: throwawayAccount().username, password: account.password },
    }),
    401,
    'INVALID_CREDENTIALS',
  );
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

test('logout answers 204 and ends the session', async ({ newPlayer }) => {
  const player = await newPlayer();
  expect((await player.http.get('/me')).status()).toBe(200);
  expect((await player.http.post('/auth/logout')).status()).toBe(204);
  await expectError(await player.http.get('/me'), 401, 'MISSING_TOKEN');
});
