/**
 * Signing in (better-auth: backend #138), by username or by email. A sign-in on the player's own
 * client replaces that client's session, so the file's accounts stay usable afterwards.
 */
import { expectError, expectJson, newHttpClient } from '#src/api/http.ts';
import { authUserSchema, meSchema } from '#src/api/schemas.ts';
import { throwawayAccount } from '#src/data/accounts.ts';
import { expect, reusePlayers, test } from '#src/fixtures/api.ts';

const players = reusePlayers();

for (const [how, path, login] of [
  ['the username', '/api/auth/sign-in/username', 'username'],
  ['the email', '/api/auth/sign-in/email', 'email'],
] as const) {
  test(`by ${how}: 200 with the user, and the session works`, async () => {
    const [player] = await players.take(1);
    const { password } = player.account;

    const answer = await expectJson(
      await player.http.post(path, { data: { [login]: player.account[login], password } }),
      200,
      authUserSchema,
    );

    expect(answer.user.username).toBe(player.account.username);
    expect(answer).not.toHaveProperty('token');
    await expectJson(await player.http.get('/me'), 200, meSchema);
  });
}

test('a wrong password, by username → 401 INVALID_USERNAME_OR_PASSWORD', async () => {
  const [player] = await players.take(1);
  const http = await newHttpClient();

  await expectError(
    await http.post('/api/auth/sign-in/username', {
      data: { username: player.account.username, password: `${player.account.password}-wrong` },
    }),
    401,
    'INVALID_USERNAME_OR_PASSWORD',
  );
  await http.dispose();
});

test('a wrong password, by email → 401 INVALID_EMAIL_OR_PASSWORD', async () => {
  const [player] = await players.take(1);
  const http = await newHttpClient();

  await expectError(
    await http.post('/api/auth/sign-in/email', {
      data: { email: player.account.email, password: `${player.account.password}-wrong` },
    }),
    401,
    'INVALID_EMAIL_OR_PASSWORD',
  );
  await http.dispose();
});

test('an unknown username → 401 INVALID_USERNAME_OR_PASSWORD, the same as a wrong password', async () => {
  const http = await newHttpClient();

  await expectError(
    await http.post('/api/auth/sign-in/username', {
      data: { username: throwawayAccount().username, password: 'Whatever-123' },
    }),
    401,
    'INVALID_USERNAME_OR_PASSWORD',
  );
  await http.dispose();
});

test('a failed sign-in leaves the player’s own session alone', async () => {
  const [player] = await players.take(1);
  const http = await newHttpClient();
  await http.post('/api/auth/sign-in/username', {
    data: { username: player.account.username, password: 'Wrong-password-1' },
  });

  await expectJson(await player.http.get('/me'), 200, meSchema);
  await http.dispose();
});
