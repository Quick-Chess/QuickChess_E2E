/**
 * Before every run (the "setup" project):
 *   1. the backend is up and reaches its database;
 *   2. the two test accounts exist: logged in, or signed up on the very first run;
 *   3. each account's session is saved, so tests start logged in without the login form.
 */
import { mkdirSync } from 'node:fs';
import { apiContext, ensureAccount, isBackendReady } from '../src/api.ts';
import { accounts, config, storageStatePath } from '../src/config.ts';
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
  setup(`the ${side} test account exists and is logged in`, async () => {
    const account = accounts[side];
    const api = await apiContext();
    const result = await ensureAccount(api, account);
    expect(['existing', 'created', 'created by another run']).toContain(result);
    setup
      .info()
      .annotations.push({ type: 'account', description: `${account.username}: ${result}` });
    mkdirSync('.auth', { recursive: true });
    await api.storageState({ path: storageStatePath(side) });
    await api.dispose();
  });
}
