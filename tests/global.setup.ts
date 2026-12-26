/**
 * Before every run (the "setup" project): the backend is up and reaches its database. Accounts
 * are made by each test (src/accounts.ts).
 */
import { apiContext, isBackendReady } from '../src/api.ts';
import { config } from '../src/config.ts';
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
