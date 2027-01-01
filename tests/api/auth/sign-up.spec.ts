/**
 * Signing up (POST /api/auth/sign-up/email, better-auth: backend #138). Refusals create nothing,
 * so they reuse the file's account; the tests that create one use a new address each time.
 */
import { expectError, expectJson, newHttpClient, signUpPlayer } from '#src/api/http.ts';
import { authUserSchema, authValidationErrorSchema, meSchema } from '#src/api/schemas.ts';
import { throwawayAccount } from '#src/data/accounts.ts';
import { expect, reusePlayers, test } from '#src/fixtures/api.ts';

const players = reusePlayers();

const SIGN_UP = '/api/auth/sign-up/email';

test('a new account: its session belongs to it (/me)', async () => {
  const account = throwawayAccount();

  const player = await signUpPlayer(account);

  const me = await expectJson(await player.http.get('/me'), 200, meSchema);
  expect(me.user).toMatchObject({ username: account.username, email: account.email });
  await player.http.dispose();
});

test('the answer is { user }: no session token and no user id in the body', async () => {
  const { username, email, password } = throwawayAccount();
  const http = await newHttpClient();

  const answer = await expectJson(
    await http.post(SIGN_UP, { data: { username, email, password, name: username } }),
    200,
    authUserSchema,
  );

  expect(answer).not.toHaveProperty('token');
  expect(answer.user).not.toHaveProperty('id');
  await http.dispose();
});

const { username, email, password } = throwawayAccount();
for (const [problem, data] of [
  ['no username', { email, password }],
  ['no email', { username, password }],
  ['a password under 8 characters', { username, email, password: 'short' }],
  ['a malformed email', { username, email: 'not-an-email', password }],
  ['a username under 3 characters', { username: 'a', email, password }],
] as const) {
  test(`${problem} → 400 VALIDATION_ERROR, naming the problem`, async () => {
    const http = await newHttpClient();

    // better-auth requires a name; the backend replaces it with the username.
    await expectJson(
      await http.post(SIGN_UP, { data: { ...data, name: 'e2e' } }),
      400,
      authValidationErrorSchema,
    );
    await http.dispose();
  });
}

test('a username already taken → 400 USERNAME_IS_ALREADY_TAKEN', async () => {
  const [existing] = await players.take(1);
  const other = throwawayAccount();
  const http = await newHttpClient();

  await expectError(
    await http.post(SIGN_UP, {
      data: { ...other, username: existing.account.username, name: existing.account.username },
    }),
    400,
    'USERNAME_IS_ALREADY_TAKEN',
  );
  await http.dispose();
});

test('an email already used → 422 USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL', async () => {
  const [existing] = await players.take(1);
  const other = throwawayAccount();
  const http = await newHttpClient();

  await expectError(
    await http.post(SIGN_UP, {
      data: { ...other, email: existing.account.email, name: other.username },
    }),
    422,
    'USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL',
  );
  await http.dispose();
});
