/**
 * Settings, from the environment (CI: the workflow; locally: .env). Checked once, so a bad value
 * fails with a clear message. The test accounts are made by the tests (src/data/accounts.ts).
 */
import { existsSync } from 'node:fs';
import { z } from 'zod';

if (existsSync('.env')) process.loadEnvFile('.env');

const schema = z.object({
  FRONTEND_URL: z.url().default('http://localhost:4173'),
  API_URL: z.url().default('http://localhost:3000'),
  /**
   * Where the API suite opens WebSockets (default: API_URL with ws/wss). CI connects to the
   * backend directly (ws://localhost:3000): Node's WebSocket can't skip the throwaway
   * certificate's check the way the browsers do.
   */
  WS_URL: z.url().optional(),
  /**
   * The backend's MAX_SPECTATORS_PER_GAME, when the run sets it (CI: 2, e2e.yml), so the
   * spectator limit test (#57) can reach it with a few accounts. Not set: that test is skipped.
   */
  MAX_SPECTATORS_PER_GAME: z.coerce.number().int().min(1).optional(),
  /**
   * The backend's TEST_VERIFICATION_CODE: the code every new account enters to verify its email
   * (backend #18). The default is the one in the backend's .env.example.
   */
  TEST_VERIFICATION_CODE: z.string().default('123456'),
  /**
   * An admin account (the backend's ADMIN_USERNAME and ADMIN_PASSWORD), for the admin area's
   * tests (tests/ui/admin/admin.spec.ts, frontend #153). CI makes a new one each run (e2e.yml).
   * Not set: those tests are skipped.
   */
  E2E_ADMIN_USERNAME: z.string().min(1).optional(),
  E2E_ADMIN_PASSWORD: z.string().min(1).optional(),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  throw new Error(`E2E settings are incomplete:\n${z.prettifyError(parsed.error)}`);
}

export const config = {
  frontendUrl: parsed.data.FRONTEND_URL.replace(/\/$/, ''),
  apiUrl: parsed.data.API_URL.replace(/\/$/, ''),
  wsUrl: (parsed.data.WS_URL ?? parsed.data.API_URL.replace(/^http/, 'ws')).replace(/\/$/, ''),
  maxSpectatorsPerGame: parsed.data.MAX_SPECTATORS_PER_GAME,
  verificationCode: parsed.data.TEST_VERIFICATION_CODE,
  admin:
    parsed.data.E2E_ADMIN_USERNAME && parsed.data.E2E_ADMIN_PASSWORD
      ? { username: parsed.data.E2E_ADMIN_USERNAME, password: parsed.data.E2E_ADMIN_PASSWORD }
      : undefined,
} as const;
