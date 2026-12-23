/**
 * Settings, from the environment (CI: GitHub secrets and the workflow; locally: .env). Checked
 * once, so a missing password fails with a clear message instead of a confusing login error.
 */
import { existsSync } from 'node:fs';
import { z } from 'zod';

if (existsSync('.env')) process.loadEnvFile('.env');

const password = z
  .string({ error: 'is not set (see .env.example)' })
  .min(8, 'must be at least 8 characters (the app’s rule)');
const username = z.string().regex(/^[\w.-]{3,30}$/, 'must be 3–30 letters, digits, . _ -');

const schema = z.object({
  FRONTEND_URL: z.url().default('http://localhost:4173'),
  API_URL: z.url().default('http://localhost:3000'),
  /**
   * Where the API suite opens WebSockets (default: API_URL with ws/wss). CI connects to the
   * backend directly (ws://localhost:3000): Node's WebSocket can't skip the throwaway
   * certificate's check the way the browsers do.
   */
  WS_URL: z.url().optional(),
  E2E_WHITE_USERNAME: username.default('e2e_white'),
  E2E_WHITE_PASSWORD: password,
  E2E_BLACK_USERNAME: username.default('e2e_black'),
  E2E_BLACK_PASSWORD: password,
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  throw new Error(`E2E settings are incomplete:\n${z.prettifyError(parsed.error)}`);
}

export const config = {
  frontendUrl: parsed.data.FRONTEND_URL.replace(/\/$/, ''),
  apiUrl: parsed.data.API_URL.replace(/\/$/, ''),
  wsUrl: (parsed.data.WS_URL ?? parsed.data.API_URL.replace(/^http/, 'ws')).replace(/\/$/, ''),
} as const;

export type Side = 'white' | 'black';

export interface Account {
  side: Side;
  username: string;
  password: string;
  /** Only used when the account is created on the first run. */
  email: string;
}

const account = (side: Side, username: string, password: string): Account => ({
  side,
  username,
  password,
  email: `${username}@example.test`,
});

export const accounts: Record<Side, Account> = {
  white: account('white', parsed.data.E2E_WHITE_USERNAME, parsed.data.E2E_WHITE_PASSWORD),
  black: account('black', parsed.data.E2E_BLACK_USERNAME, parsed.data.E2E_BLACK_PASSWORD),
};

/** Where each account's logged-in browser state is kept between the setup and the tests. */
export const storageStatePath = (side: Side) => `.auth/${side}.json`;
