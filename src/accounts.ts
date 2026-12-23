/**
 * The accounts the tests play with. All of them are throwaway accounts made for this run
 * (e2etmp_…), never shared between runs: one device per account (backend PR #163), so two runs
 * signed in to one account at once (a frontend and a backend pull request) would sign each other
 * out. The test database's nightly cleanup deletes them (backend #117).
 *
 *   White and Black  made by the setup (tests/global.setup.ts) once per run, saved in .auth/
 *                    with their sessions; every test of the run reuses them
 *   throwawayAccount a further account for one test (extraPlayer(), logged-out players, sign-up)
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import type { Account, Side } from './config.ts';

/** A new account (not signed up yet). `tag` goes in the username, e.g. "white" for the logs. */
export function throwawayAccount(side: Side = 'white', tag = ''): Account {
  const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  const username = `e2etmp_${tag ? `${tag}_` : ''}${id}`.slice(0, 30);
  return {
    side,
    username,
    email: `${username}@example.test`,
    password: `Pw-${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`,
  };
}

const accountPath = (side: Side) => `.auth/${side}.account.json`;

/** Saves this run's account for a side (the setup). */
export function saveRunAccount(account: Account): void {
  mkdirSync('.auth', { recursive: true });
  writeFileSync(accountPath(account.side), JSON.stringify(account));
}

const cache = new Map<Side, Account>();

/** This run's account for a side, made by the setup. */
export function runAccount(side: Side): Account {
  const cached = cache.get(side);
  if (cached) return cached;
  let account: Account;
  try {
    account = JSON.parse(readFileSync(accountPath(side), 'utf8')) as Account;
  } catch {
    throw new Error(
      `No ${side} account for this run: the "setup" project makes it (run the suite with it).`,
    );
  }
  cache.set(side, account);
  return account;
}
