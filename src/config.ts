/**
 * Settings, from the environment (CI: the workflow; locally: .env). Checked once, so a bad value
 * fails with a clear message. The test accounts are made per run (src/accounts.ts).
 */
import { existsSync } from 'node:fs';
import { z } from 'zod';

if (existsSync('.env')) process.loadEnvFile('.env');

const schema = z.object({
  FRONTEND_URL: z.url().default('http://localhost:4173'),
  API_URL: z.url().default('http://localhost:3000'),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  throw new Error(`E2E settings are incomplete:\n${z.prettifyError(parsed.error)}`);
}

export const config = {
  frontendUrl: parsed.data.FRONTEND_URL.replace(/\/$/, ''),
  apiUrl: parsed.data.API_URL.replace(/\/$/, ''),
} as const;

export type Side = 'white' | 'black';

export interface Account {
  side: Side;
  username: string;
  password: string;
  email: string;
}

/** Where each account's logged-in browser state is kept between the setup and the tests. */
export const storageStatePath = (side: Side) => `.auth/${side}.json`;
