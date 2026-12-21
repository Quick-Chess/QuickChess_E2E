/**
 * The test accounts are recreated after the nightly cleanup deletes them (backend #117): the
 * setup logs in, else signs up, and copes with several runs doing it at once.
 */
import { apiContext, ensureAccount } from '../src/api.ts';
import { expect, test, throwawayAccount } from '../src/fixtures.ts';

test('a missing account is signed up, then found on the next run', async () => {
  const account = throwawayAccount();
  const first = await apiContext();
  const second = await apiContext();

  expect(await ensureAccount(first, account)).toBe('created');
  expect(await ensureAccount(second, account)).toBe('existing');

  await first.dispose();
  await second.dispose();
});

test('two runs recreating the same account at once both end up logged in', async () => {
  const account = throwawayAccount();
  const runs = await Promise.all([apiContext(), apiContext()]);

  const results = await Promise.all(runs.map((api) => ensureAccount(api, account)));

  // Exactly one sign-up wins; the other run logs in (at once or after retrying).
  expect(results.filter((r) => r === 'created')).toHaveLength(1);
  for (const api of runs) {
    const me = await api.get('/me');
    expect(me.ok()).toBe(true);
    await api.dispose();
  }
});

test('a wrong password still fails clearly instead of retrying forever', async () => {
  const account = throwawayAccount();
  const api = await apiContext();
  await ensureAccount(api, account);

  await expect(
    ensureAccount(api, { ...account, password: `${account.password}-wrong` }),
  ).rejects.toThrow(/exists with a different password/);
  await api.dispose();
});
