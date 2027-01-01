/**
 * The test fixtures: players, each in their OWN browser, as real people would be.
 *
 *   white  Chromium (the project's browser), desktop
 *   black  Firefox (launched once per worker), desktop
 *   phones { android, iphone }: an emulated Pixel 7 (Chromium) and iPhone 15 (WebKit, Safari's
 *          engine), touch screens; Android plays White, iPhone Black
 *   extraPlayer()  a third player on a throwaway account made for this test (nightly cleanup
 *          removes it), for "the game is full" and similar
 *   secondDevice(player)  the same account on another device (an emulated Pixel 7, Chromium),
 *          logged out: for one device per account (backend #163). Use it with
 *          `signedIn: false`: logging in there signs the first device out.
 *
 * Each player gets a fresh browser context, so nothing (cookies, storage) is shared between them.
 * IPHONE_BROWSER=chromium emulates the iPhone in Chromium where WebKit can't start, likewise.
 * BLACK_BROWSER=chromium|webkit runs Black in another browser instead (still its own browser,
 * not just another context): for machines where Firefox can't start. CI always uses Firefox.
 *
 * White and Black are accounts of this test alone, signed up when the test starts and logged in
 * (src/data/accounts.ts): one device per account (backend PR #163) and one game per player (backend
 * #175) mean two tests can never share an account. The phones use the same two (Android is
 * White's, the iPhone Black's). A test that exercises the login form itself uses
 * `test.use({ signedIn: false })`: then the players start logged out.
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
import { apiContext, signUpAccount } from '#src/api/setup.ts';
import type { Move } from '#src/data/chess.ts';
import { config } from '#src/config/env.ts';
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
  }

  get name(): string {
    return this.account.username;
  }
}

interface Options {
  /** Start logged in (default), or logged out, for tests that sign in themselves. */
  signedIn: boolean;
}

/** An account signed up for one test, and its saved session when the test starts logged in. */
interface TestAccount {
  account: Account;
  storageState?: string;
}

interface Fixtures {
  /** This test's White or Black, signed up on first use; `white` and the Android phone share White's. */
  sideAccount: (side: Side) => Promise<TestAccount>;
  white: Player;
  black: Player;
  phones: { android: Player; iphone: Player };
  /** A third player, on a new throwaway account, logged in, in its own Chromium context. */
  extraPlayer: () => Promise<Player>;
  /** `player`'s account on another device (a phone), logged out. */
  secondDevice: (player: Player) => Promise<Player>;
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
  { storageState, device = DESKTOP }: { storageState?: string; device?: BrowserContextOptions },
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
async function signUpFor(side: Side, signedIn: boolean, testInfo: TestInfo): Promise<TestAccount> {
  const account = signedIn ? playerAccount(side) : throwawayAccount(side);
  const api = await apiContext();
  await signUpAccount(api, account);
  let storageState: string | undefined;
  if (signedIn) {
    storageState = testInfo.outputPath(`session-${side}.json`);
    await api.storageState({ path: storageState });
  }
  await api.dispose();
  return { account, storageState };
}

export const test = base.extend<Fixtures & Options, WorkerFixtures>({
  signedIn: [true, { option: true }],

  sideAccount: async ({ signedIn }, use, testInfo) => {
    const made = new Map<Side, Promise<TestAccount>>();
    await use((side) => {
      let account = made.get(side);
      if (!account) {
        account = signUpFor(side, signedIn, testInfo);
        made.set(side, account);
      }
      return account;
    });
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

  extraPlayer: async ({ browser }, use, testInfo) => {
    const opened: Opened[] = [];
    await use(async () => {
      const account = throwawayAccount();
      const api = await apiContext();
      await signUpAccount(api, account);
      const state = testInfo.outputPath(`session-${account.username}.json`);
      await api.storageState({ path: state });
      await api.dispose();
      const player = await openPlayer(browser, account, `extra-${opened.length + 1}`, testInfo, {
        storageState: state,
      });
      opened.push(player);
      return player.player;
    });
    for (const player of opened) await closePlayer(player, testInfo);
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
