/**
 * The test fixtures: two players, each in their OWN browser, as two real people would be.
 *
 *   white  Chromium (the project's browser)
 *   black  Firefox (launched once per worker)
 *
 * Each player gets a fresh browser context, so nothing (cookies, storage) is shared between them.
 * BLACK_BROWSER=chromium|webkit runs Black in another browser instead (still its own browser,
 * not just another context): for machines where Firefox can't start. CI always uses Firefox.
 *
 * By default they start logged in, from the session saved by tests/global.setup.ts; a test that
 * exercises the login form itself uses `test.use({ signedIn: false })`.
 *
 * Traces: Playwright traces every context made during a test, these included ("trace" in
 * playwright.config.ts: kept when a test fails). Videos are recorded per player and attached when
 * the test fails.
 */
import {
  test as base,
  chromium,
  firefox,
  webkit,
  type Browser,
  type BrowserContext,
  type Page,
  type TestInfo,
} from '@playwright/test';
import { accounts, config, storageStatePath, type Account, type Side } from './config.ts';
import { GamePage } from './pages/GamePage.ts';
import { Header } from './pages/Header.ts';
import { LobbyPage } from './pages/LobbyPage.ts';
import { LoginPage } from './pages/LoginPage.ts';
import { PastGamesPage } from './pages/PastGamesPage.ts';

export class Player {
  readonly login: LoginPage;
  readonly lobby: LobbyPage;
  readonly game: GamePage;
  readonly pastGames: PastGamesPage;
  readonly header: Header;

  constructor(
    readonly page: Page,
    readonly account: Account,
    readonly browserName: string,
  ) {
    this.login = new LoginPage(page);
    this.lobby = new LobbyPage(page);
    this.game = new GamePage(page);
    this.pastGames = new PastGamesPage(page);
    this.header = new Header(page);
  }

  get name(): string {
    return this.account.username;
  }
}

interface Options {
  /** Start logged in (default) or at the login form. */
  signedIn: boolean;
}

interface Fixtures {
  white: Player;
  black: Player;
}

interface WorkerFixtures {
  firefoxBrowser: Browser;
}

async function openPlayer(
  browser: Browser,
  side: Side,
  signedIn: boolean,
  testInfo: TestInfo,
): Promise<{ player: Player; context: BrowserContext }> {
  const context = await browser.newContext({
    baseURL: config.frontendUrl,
    // The app's offline cache is a production feature; here it would only make runs differ.
    serviceWorkers: 'block',
    storageState: signedIn ? storageStatePath(side) : undefined,
    recordVideo: { dir: testInfo.outputPath(`video-${side}`) },
    viewport: { width: 1280, height: 800 },
  });
  const page = await context.newPage();
  return { player: new Player(page, accounts[side], browser.browserType().name()), context };
}

async function closePlayer(context: BrowserContext, side: Side, testInfo: TestInfo): Promise<void> {
  const failed = testInfo.status !== testInfo.expectedStatus;
  const video = context.pages()[0]?.video();
  await context.close();
  if (failed) {
    const videoPath = await video?.path();
    if (videoPath)
      await testInfo.attach(`video (${side})`, { path: videoPath, contentType: 'video/webm' });
  } else {
    await video?.delete();
  }
}

export const test = base.extend<Fixtures & Options, WorkerFixtures>({
  signedIn: [true, { option: true }],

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

  white: async ({ browser, signedIn }, use, testInfo) => {
    const { player, context } = await openPlayer(browser, 'white', signedIn, testInfo);
    await use(player);
    await closePlayer(context, 'white', testInfo);
  },

  black: async ({ firefoxBrowser, signedIn }, use, testInfo) => {
    const { player, context } = await openPlayer(firefoxBrowser, 'black', signedIn, testInfo);
    await use(player);
    await closePlayer(context, 'black', testInfo);
  },
});

export { expect } from '@playwright/test';

/**
 * White creates a game, Black opens the invite link (as a friend would) and joins; both see the
 * game start. Returns the game id.
 */
export async function startGame(white: Player, black: Player): Promise<string> {
  await white.lobby.goto();
  const gameId = await white.lobby.createGame('white');
  await white.game.expectWaitingForOpponent();
  await black.game.goto(gameId);
  await white.game.expectYourMove();
  return gameId;
}
