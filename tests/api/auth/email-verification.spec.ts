/**
 * Verifying the email with the 6-digit code (backend #18): signing up gives no session until the
 * code is entered; signing in before that is refused; wrong codes are refused and, after three,
 * the code is used up. CI's backend makes every code TEST_VERIFICATION_CODE (e2e.yml), so the
 * right code is known and any other is wrong.
 *
 * Only against a backend that requires verification: an older one signs up with a session at once,
 * and then these tests are skipped.
 *
 * Each test signs up an account it leaves unverified or verifies on purpose (only the sign-up
 * request, no code), so none of these accounts is reused.
 */
import type { APIRequestContext } from '@playwright/test';
import { expectError, expectJson, newHttpClient } from '#src/api/http.ts';
import { authUserSchema, meSchema } from '#src/api/schemas.ts';
import { config } from '#src/config/env.ts';
import { throwawayAccount, type Account } from '#src/data/accounts.ts';
import { expect, test } from '#src/fixtures/api.ts';

const VERIFY = '/api/auth/email-otp/verify-email';
const RESEND = '/api/auth/email-otp/send-verification-otp';
/** Six digits that are not the test code. */
const WRONG_CODE = config.verificationCode === '654321' ? '123456' : '654321';

interface Unverified {
  account: Account;
  http: APIRequestContext;
}

const clients: APIRequestContext[] = [];

test.afterEach(async () => {
  for (const http of clients.splice(0)) await http.dispose();
});

/** Signs up without entering the code; skips the test on a backend without verification. */
async function signUpUnverified(): Promise<Unverified> {
  const account = throwawayAccount();
  const http = await newHttpClient();
  clients.push(http);
  const { username, email, password } = account;
  const response = await http.post('/api/auth/sign-up/email', {
    data: { username, email, password, name: username },
  });
  expect(response.status(), await response.text()).toBe(200);
  const { cookies } = await http.storageState();
  // eslint-disable-next-line playwright/no-skipped-test -- a backend from before #18 signs up with a session: nothing to verify
  test.skip(
    cookies.some((cookie) => cookie.name === 'qc.session_token'),
    'This backend signs up without an email code (before Quick-Chess/QuickChess_Backend#18)',
  );
  return { account, http };
}

const verify = ({ http, account }: Unverified, otp: string) =>
  http.post(VERIFY, { data: { email: account.email, otp } });

test('signing up alone gives no session: /me → 401 MISSING_TOKEN', async () => {
  const player = await signUpUnverified();

  await expectError(await player.http.get('/me'), 401, 'MISSING_TOKEN');
});

test('signing in before entering the code → 403 EMAIL_NOT_VERIFIED, and no session', async () => {
  const { account, http } = await signUpUnverified();

  const refused = await http.post('/api/auth/sign-in/username', {
    data: { username: account.username, password: account.password },
  });

  await expectError(refused, 403, 'EMAIL_NOT_VERIFIED');
  // The email, so the app can open the verify page for it.
  expect(await refused.json()).toMatchObject({ details: { email: account.email } });
  await expectError(await http.get('/me'), 401, 'MISSING_TOKEN');
});

test('the right code verifies the email and signs the player in; no token in the answer', async () => {
  const player = await signUpUnverified();

  const answer = await expectJson(
    await verify(player, config.verificationCode),
    200,
    authUserSchema,
  );

  expect(answer).not.toHaveProperty('token');
  expect(answer.user).not.toHaveProperty('id');
  const me = await expectJson(await player.http.get('/me'), 200, meSchema);
  expect(me.user.username).toBe(player.account.username);
});

test('a wrong code → 400 INVALID_OTP, no session; the right one still works', async () => {
  const player = await signUpUnverified();

  await expectError(await verify(player, WRONG_CODE), 400, 'INVALID_OTP');

  await expectError(await player.http.get('/me'), 401, 'MISSING_TOKEN');
  expect((await verify(player, config.verificationCode)).status()).toBe(200);
});

test('three wrong codes use the code up: even the right one → 403 TOO_MANY_ATTEMPTS', async () => {
  const player = await signUpUnverified();
  for (let i = 0; i < 3; i++) await verify(player, WRONG_CODE);

  await expectError(await verify(player, config.verificationCode), 403, 'TOO_MANY_ATTEMPTS');
});

test('after a used-up code, Resend gives a new one that works', async () => {
  const player = await signUpUnverified();
  for (let i = 0; i < 4; i++) await verify(player, WRONG_CODE);

  const resent = await player.http.post(RESEND, {
    data: { email: player.account.email, type: 'email-verification' },
  });

  expect(resent.status(), await resent.text()).toBe(200);
  expect((await verify(player, config.verificationCode)).status()).toBe(200);
});

test('a code works once: entering it again → 400', async () => {
  const player = await signUpUnverified();
  expect((await verify(player, config.verificationCode)).status()).toBe(200);

  expect((await verify(player, config.verificationCode)).status()).toBe(400);
});

test('once verified, signing in works', async () => {
  const player = await signUpUnverified();
  await verify(player, config.verificationCode);
  const http = await newHttpClient();
  clients.push(http);

  await expectJson(
    await http.post('/api/auth/sign-in/username', {
      data: { username: player.account.username, password: player.account.password },
    }),
    200,
    authUserSchema,
  );
});
