/**
 * The accounts the tests play with. All of them are throwaway accounts made by the test that uses
 * them (e2etmp_…), never shared with another test or run. Two reasons:
 *   - one device per account (backend PR #163): a sign-in on a shared account signs every other
 *     user of it out;
 *   - one game per player (backend #175): two tests playing on one account at once would be
 *     refused ("you already have a game").
 * The test database's nightly cleanup deletes them (backend #117).
 *
 *   playerAccount     White or Black of one test (src/fixtures/ui.ts)
 *   throwawayAccount  any further account (extraPlayer(), sign-up tests)
 */

export type Side = 'white' | 'black';

export interface Account {
  side: Side;
  username: string;
  password: string;
  email: string;
}

/** A new account (not signed up yet), e2etmp_<14 random characters>. */
export function throwawayAccount(side: Side = 'white'): Account {
  const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  const username = `e2etmp_${id}`.slice(0, 30);
  return {
    side,
    username,
    email: `${username}@example.test`,
    password: `Pw-${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`,
  };
}

/**
 * A test's White or Black (not signed up yet): e2etmp_w_… / e2etmp_b_…, 15 characters, an
 * everyday username length. The pages are checked for fit on phones with these names; the longest
 * names (30) are frontend #146.
 */
export function playerAccount(side: Side): Account {
  const id = Math.random().toString(36).slice(2, 8).padEnd(6, '0');
  const username = `e2etmp_${side[0]}_${id}`;
  return { ...throwawayAccount(side), username, email: `${username}@example.test` };
}
