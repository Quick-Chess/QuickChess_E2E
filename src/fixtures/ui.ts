/**
 * The test fixtures: players, each in their OWN browser, as real people would be.
 *
 *   white  Chromium (the project's browser), desktop
 *   black  Firefox (launched once per worker), desktop
 *   phones { android, iphone }: an emulated Pixel 7 (Chromium) and iPhone 15 (WebKit, Safari's
 *          engine), touch screens; Android plays White, iPhone Black
 *   extraPlayer()  a third player on a throwaway account made for this test (nightly cleanup
 *          removes it), for "the game is full" and similar
 *   admin  the run's admin account (config.admin, frontend #153), signed in, in its own Chromium
 *          context. Signed in once per worker and its session reused: one device per account, so
 *          only tests/ui/admin/admin.spec.ts uses it, one test at a time.
 *   secondDevice(player)  the same account on another device (an emulated Pixel 7, Chromium),
 *          logged out: for one device per account (backend #163). Use it with
 *          `signedIn: false`: logging in there signs the first device out.
 *
 * Each player gets a fresh browser context, so nothing (cookies, storage) is shared between them.
 * IPHONE_BROWSER=chromium emulates the iPhone in Chromium where WebKit can't start, likewise.
 * BLACK_BROWSER=chromium|webkit runs Black in another browser instead (still its own browser,
 * not just another context): for machines where Firefox can't start. CI always uses Firefox.
 *
 * White and Black are signed up when first used and logged in (src/data/accounts.ts). By default
 * they are this test's alone. A file that calls `reuseAccounts()` shares them between its tests,
 * which then run one after another: one device per account (backend PR #163) and one game per
 * player (backend #175) rule out two tests playing on one account at once. After each test every
 * game its White or Black still has is cancelled or resigned. The phones use the same two (Android
 * is White's, the iPhone Black's). A test that exercises the login form itself uses
 * `test.use({ signedIn: false })`: then the players start logged out, on accounts of their own.
 *
 * Traces: Playwright traces every context made during a test, these included ("trace" in
 * playwright.config.ts: kept when a test fails). Videos are recorded per player and attached when
 * the test fails.
 */
import {
  test as base,
  chromium,
  devices,
  firefox,
  webkit,
  type Browser,
  type BrowserContext,
  type BrowserContextOptions,
  type Page,
  type TestInfo,
} from '@playwright/test';
import { playerAccount, throwawayAccount, type Account, type Side } from '#src/data/accounts.ts';
import { apiContext, errorCodeOf, signUpAccount } from '#src/api/setup.ts';
import { cookieHeader, newHttpClient, type SavedSession } from '#src/api/http.ts';
import { endGameOf } from '#src/api/pool.ts';
import type { Move } from '#src/data/chess.ts';
import { config } from '#src/config/env.ts';
import { AdminPage } from '#src/ui/pages/AdminPage.ts';
import { AnalysisPage } from '#src/ui/pages/AnalysisPage.ts';
import { BotSetupPage } from '#src/ui/pages/BotSetupPage.ts';
import { GamePage } from '#src/ui/pages/GamePage.ts';
import { Header } from '#src/ui/pages/Header.ts';
import { LobbyPage } from '#src/ui/pages/LobbyPage.ts';
import { LoginPage } from '#src/ui/pages/LoginPage.ts';
import { PastGamesPage } from '#src/ui/pages/PastGamesPage.ts';
import { SignupPage } from '#src/ui/pages/SignupPage.ts';

export class Player {
  readonly login: LoginPage;
  readonly signup: SignupPage;
  readonly lobby: LobbyPage;
  readonly game: GamePage;
  readonly pastGames: PastGamesPage;
  readonly header: Header;
  readonly botSetup: BotSetupPage;
  readonly analysis: AnalysisPage;
  readonly admin: AdminPage;

  constructor(
    readonly page: Page,
    readonly account: Account,
    readonly browserName: string,
    /** A touch screen: moves are tapped, not clicked. */
    readonly touch = false,
  ) {
    this.login = new LoginPage(page);
    this.signup = new SignupPage(page);
    this.lobby = new LobbyPage(page);
    this.game = new GamePage(page, touch);
    this.pastGames = new PastGamesPage(page);
    this.header = new Header(page);
    this.botSetup = new BotSetupPage(page);
    this.analysis = new AnalysisPage(page);
    this.admin = new AdminPage(page);
  }

  get name(): string {
    return this.account.username;
  }
}

interface Options {
  /** Start logged in (default), or logged out, for tests that sign in themselves. */
  signedIn: boolean;
  /** White and Black shared by the file's tests (set by reuseAccounts()). */
  shareAccounts: boolean;
}

/** A signed-up account, and its saved session when the test starts logged in. */
interface TestAccount {
  account: Account;
  storageState?: SavedSession;
}

/**
 * The shared White and Black, per spec file (reuseAccounts()). Kept in this worker's memory: a
 * failed test restarts the worker, so the file goes on with new accounts.
 */
const sharedAccounts = new Map<string, Map<Side, Promise<TestAccount>>>();
/** The extra players' accounts, per spec file, in the order tests ask for them. */
const sharedExtras = new Map<string, Promise<TestAccount>[]>();

/**
 * The admin's session, signed in once per worker: a second sign-in would end the first (one
 * device per account), so every admin test in this worker uses this one.
 */
let adminSession: Promise<TestAccount> | undefined;

async function signInAdmin(): Promise<TestAccount> {
  if (!config.admin)
    throw new Error('No admin account: set E2E_ADMIN_USERNAME and E2E_ADMIN_PASSWORD');
  const { username, password } = config.admin;
  const api = await apiContext();
  const response = await api.post('/api/auth/sign-in/username', { data: { username, password } });
  if (response.status() !== 200) {
    const code = (await errorCodeOf(response)) ?? '';
    throw new Error('Signing in the admin failed: ' + String(response.status()) + ' ' + code);
  }
  const storageState = await api.storageState();
  await api.dispose();
  return { account: { side: 'white', username, password, email: '' }, storageState };
}

/** A new throwaway account, signed up and logged in (its session kept in memory). */
async function signUpExtra(): Promise<TestAccount> {
  const account = throwawayAccount();
  const api = await apiContext();
  await signUpAccount(api, account);
  const storageState = await api.storageState();
  await api.dispose();
  return { account, storageState };
}

/**
 * For a spec file: its tests share White and Black (signed up by the first test that uses them)
 * and run one after another. After each test, every game they still have is ended. Counts (the
 * record, Past games) keep the earlier tests' games: find games by id.
 */
export function reuseAccounts(): void {
  test.describe.configure({ mode: 'default' });
  test.use({ shareAccounts: true });
}

/** Ends any game a shared account still has (cancelled, or resigned), so the next test can play. */
async function freeAccount({ account, storageState }: TestAccount): Promise<void> {
  const http = await newHttpClient(storageState);
  try {
    await endGameOf({ account, http, cookie: () => cookieHeader(http) });
  } finally {
    await http.dispose();
  }
}

interface Fixtures {
  /** This test's White or Black, signed up on first use; `white` and the Android phone share White's. */
  sideAccount: (side: Side) => Promise<TestAccount>;
  white: Player;
  black: Player;
  phones: { android: Player; iphone: Player };
  /**
   * A third (fourth, …) player, logged in, in its own Chromium context. In a file that shares its
   * accounts, the file's n-th extra account; `{ fresh: true }`: always a new one (a record that
   * must start empty).
   */
  extraPlayer: (options?: { fresh?: boolean }) => Promise<Player>;
  /** `player`'s account on another device (a phone), logged out. */
  secondDevice: (player: Player) => Promise<Player>;
  /** A visitor with no account, in Chromium: for the pages anyone can open. Signs nobody up. */
  guest: Page;
  /** The run's admin (config.admin), signed in, in its own Chromium context. */
  admin: Player;
}

interface WorkerFixtures {
  firefoxBrowser: Browser;
  webkitBrowser: Browser;
}

const DESKTOP: BrowserContextOptions = { viewport: { width: 1280, height: 800 } };

/** A device descriptor without its browser type (the browser is chosen separately). */
function phone(name: 'Pixel 7' | 'iPhone 15'): BrowserContextOptions {
  const options: BrowserContextOptions & { defaultBrowserType?: string } = { ...devices[name] };
  delete options.defaultBrowserType;
  return options;
}

interface Opened {
  player: Player;
  context: BrowserContext;
  label: string;
}

async function openPlayer(
  browser: Browser,
  account: Account,
  label: string,
  testInfo: TestInfo,
  {
    storageState,
    device = DESKTOP,
  }: { storageState?: SavedSession; device?: BrowserContextOptions },
): Promise<Opened> {
  const context = await browser.newContext({
    ...device,
    baseURL: config.frontendUrl,
    // The app's offline cache is a production feature; here it would only make runs differ.
    serviceWorkers: 'block',
    // CI serves both apps over HTTPS with a throwaway self-signed certificate (tls-proxy.mjs).
    ignoreHTTPSErrors: true,
    storageState,
    recordVideo: { dir: testInfo.outputPath(`video-${label}`), size: device.viewport ?? undefined },
  });
  const page = await context.newPage();
  const player = new Player(page, account, browser.browserType().name(), Boolean(device.hasTouch));
  return { player, context, label };
}

async function closePlayer({ context, label }: Opened, testInfo: TestInfo): Promise<void> {
  const failed = testInfo.status !== testInfo.expectedStatus;
  const videos = context.pages().map((page) => page.video());
  await context.close();
  for (const video of videos) {
    if (failed) {
      const path = await video?.path();
      if (path) await testInfo.attach(`video (${label})`, { path, contentType: 'video/webm' });
    } else {
      await video?.delete();
    }
  }
}

export { throwawayAccount } from '#src/data/accounts.ts';

/**
 * Signs up a new account for one side of a test. Logged in: the session the sign-up made is saved
 * for the player's browser. Logged out (a test that signs in itself): a throwaway account, and
 * the session is dropped.
 */
async function signUpFor(side: Side, signedIn: boolean): Promise<TestAccount> {
  const account = signedIn ? playerAccount(side) : throwawayAccount(side);
  const api = await apiContext();
  await signUpAccount(api, account);
  const storageState = signedIn ? await api.storageState() : undefined;
  await api.dispose();
  return { account, storageState };
}

export const test = base.extend<Fixtures & Options, WorkerFixtures>({
  signedIn: [true, { option: true }],
  shareAccounts: [false, { option: true }],

  // Torn down after the players' browsers (they use it), so a shared account's games are ended
  // once its pages are closed.
  sideAccount: async ({ signedIn, shareAccounts }, use, testInfo) => {
    const shared = signedIn && shareAccounts;
    let made = new Map<Side, Promise<TestAccount>>();
    if (shared) {
      made = sharedAccounts.get(testInfo.file) ?? made;
      sharedAccounts.set(testInfo.file, made);
    }
    const used = new Set<Promise<TestAccount>>();
    await use((side) => {
      let account = made.get(side);
      if (!account) {
        account = signUpFor(side, signedIn);
        made.set(side, account);
      }
      used.add(account);
      return account;
    });
    if (shared) for (const account of used) await freeAccount(await account);
  },

  firefoxBrowser: [
    // eslint-disable-next-line no-empty-pattern -- Playwright needs the destructuring form
    async ({}, use) => {
      const engines = { firefox, chromium, webkit } as const;
      const name = (process.env.BLACK_BROWSER ?? 'firefox') as keyof typeof engines;
      if (!(name in engines)) throw new Error('BLACK_BROWSER must be firefox, chromium or webkit');
      const browser = await engines[name].launch();
      await use(browser);
      await browser.close();
    },
    { scope: 'worker' },
  ],

  webkitBrowser: [
    // eslint-disable-next-line no-empty-pattern -- Playwright needs the destructuring form
    async ({}, use) => {
      // IPHONE_BROWSER=chromium: for machines where WebKit can't start (CI always uses WebKit).
      const browser = await (
        process.env.IPHONE_BROWSER === 'chromium' ? chromium : webkit
      ).launch();
      await use(browser);
      await browser.close();
    },
    { scope: 'worker' },
  ],

  white: async ({ browser, sideAccount }, use, testInfo) => {
    const { account, storageState } = await sideAccount('white');
    const opened = await openPlayer(browser, account, 'white', testInfo, { storageState });
    await use(opened.player);
    await closePlayer(opened, testInfo);
  },

  black: async ({ firefoxBrowser, sideAccount }, use, testInfo) => {
    const { account, storageState } = await sideAccount('black');
    const opened = await openPlayer(firefoxBrowser, account, 'black', testInfo, { storageState });
    await use(opened.player);
    await closePlayer(opened, testInfo);
  },

  phones: async ({ browser, webkitBrowser, sideAccount }, use, testInfo) => {
    const white = await sideAccount('white');
    const android = await openPlayer(browser, white.account, 'android', testInfo, {
      storageState: white.storageState,
      device: phone('Pixel 7'),
    });
    const black = await sideAccount('black');
    const iphone = await openPlayer(webkitBrowser, black.account, 'iphone', testInfo, {
      storageState: black.storageState,
      device: phone('iPhone 15'),
    });
    await use({ android: android.player, iphone: iphone.player });
    await closePlayer(android, testInfo);
    await closePlayer(iphone, testInfo);
  },

  extraPlayer: async ({ browser, shareAccounts }, use, testInfo) => {
    const opened: Opened[] = [];
    const shared: Promise<TestAccount>[] = shareAccounts
      ? (sharedExtras.get(testInfo.file) ?? [])
      : [];
    sharedExtras.set(testInfo.file, shared);
    const used: Promise<TestAccount>[] = [];
    let taken = 0;
    await use(async ({ fresh = false } = {}) => {
      let made: Promise<TestAccount>;
      if (fresh || !shareAccounts) {
        made = signUpExtra();
      } else {
        made = shared[taken] ?? signUpExtra();
        shared[taken] = made;
        taken += 1;
        used.push(made);
      }
      const { account, storageState } = await made;
      const player = await openPlayer(browser, account, `extra-${opened.length + 1}`, testInfo, {
        storageState,
      });
      opened.push(player);
      return player.player;
    });
    for (const player of opened) await closePlayer(player, testInfo);
    for (const account of used) await freeAccount(await account);
  },

  guest: async ({ browser }, use, testInfo) => {
    const visitor = await openPlayer(browser, throwawayAccount(), 'guest', testInfo, {});
    await use(visitor.player.page);
    await closePlayer(visitor, testInfo);
  },

  admin: async ({ browser }, use, testInfo) => {
    adminSession ??= signInAdmin();
    const { account, storageState } = await adminSession;
    const opened = await openPlayer(browser, account, 'admin', testInfo, { storageState });
    await use(opened.player);
    await closePlayer(opened, testInfo);
  },

  secondDevice: async ({ browser }, use, testInfo) => {
    const opened: Opened[] = [];
    await use(async (player) => {
      const device = await openPlayer(
        browser,
        player.account,
        `second-device-${opened.length + 1}`,
        testInfo,
        { device: phone('Pixel 7') },
      );
      opened.push(device);
      return device.player;
    });
    for (const device of opened) await closePlayer(device, testInfo);
  },
});

import { expect } from '@playwright/test';
export { expect };

/**
 * White creates a game (Spectators as asked, else the default On), Black opens the invite link
 * (as a friend would) and joins; both see the game start. Returns the game id.
 */
export async function startGame(
  white: Player,
  black: Player,
  options: { spectators?: boolean } = {},
): Promise<string> {
  await white.lobby.goto();
  const gameId = await white.lobby.createGame('white', options);
  await white.game.expectWaitingForOpponent();
  await black.game.goto(gameId);
  await white.game.expectYourMove();
  return gameId;
}

/** Plays `moves` in turn, White first. */
export async function playMoves(white: Player, black: Player, moves: readonly Move[]) {
  for (const [i, move] of moves.entries()) await (i % 2 === 0 ? white : black).game.play(move);
}

/** In a game with a random colour: which of the two players got White (once both see the board). */
export async function whoIsWhite(a: Player, b: Player): Promise<{ white: Player; black: Player }> {
  const turnLine = /^(Your move\.|White to move\.)$/;
  await expect(a.game.status(turnLine)).toBeVisible();
  await expect(b.game.status(turnLine)).toBeVisible();
  return (await a.game.status('Your move.').isVisible())
    ? { white: a, black: b }
    : { white: b, black: a };
}
