/**
 * Signing out (POST /api/auth/sign-out) ends the session. Each test ends its account's session, so
 * each has a brand-new account.
 */
import { expectError, expectJson } from '#src/api/http.ts';
import { meSchema } from '#src/api/schemas.ts';
import { expect, test } from '#src/fixtures/api.ts';

test('sign-out answers 200 { success: true }', async ({ newPlayer }) => {
  const player = await newPlayer();

  const answer = await player.http.post('/api/auth/sign-out');

  expect(answer.status()).toBe(200);
  expect(await answer.json()).toMatchObject({ success: true });
});

test('after sign-out, the session is gone: /me → 401 MISSING_TOKEN', async ({ newPlayer }) => {
  const player = await newPlayer();
  await expectJson(await player.http.get('/me'), 200, meSchema);

  await player.http.post('/api/auth/sign-out');

  await expectError(await player.http.get('/me'), 401, 'MISSING_TOKEN');
});
