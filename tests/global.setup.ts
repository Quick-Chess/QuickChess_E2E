/**
 * Before every run (the "setup" project):
 *   1. the backend is up and reaches its database;
 *   2. this run's two accounts are signed up: new throwaway accounts, never shared with another
 *      run (one device per account, backend PR #163; src/accounts.ts);
 *   3. each account and its session are saved in .auth/, so tests start logged in without the
 *      login form.
 */
import { saveRunAccount, throwawayAccount } from '../src/accounts.ts';
import { apiContext, isBackendReady, signUpAccount } from '../src/api.ts';
import { config, storageStatePath } from '../src/config.ts';
import { expect, test as setup } from '@playwright/test';

setup('the backend is ready', async () => {
  const api = await apiContext();
  await expect
    .poll(() => isBackendReady(api), {
      message: `GET ${config.apiUrl}/health/ready`,
      timeout: 60_000,
    })
    .toBe(true);
  await api.dispose();
});

for (const side of ['white', 'black'] as const) {
  setup(`this run's ${side} account is signed up and logged in`, async () => {
    const account = throwawayAccount(side, side);
    const api = await apiContext();
    await signUpAccount(api, account);
    expect((await api.get('/me')).status()).toBe(200);
    setup.info().annotations.push({ type: 'account', description: account.username });
    saveRunAccount(account);
    await api.storageState({ path: storageStatePath(side) });
    await api.dispose();
  });
}
