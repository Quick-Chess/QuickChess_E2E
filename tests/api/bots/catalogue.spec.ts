/**
 * The bot catalogue (GET /bots, backend #62, #141): public, so the setup screen can show it before
 * signing in. CI runs the fake engine with bot games on.
 */
import { botGamesHere } from '#src/api/bots.ts';
import { expectJson, newHttpClient } from '#src/api/http.ts';
import { botCatalogueSchema } from '#src/api/schemas.ts';
import { expect, test } from '#src/fixtures/api.ts';

test.beforeEach(async () => {
  // eslint-disable-next-line playwright/no-skipped-test -- locally, only where the backend has none (CI has them)
  test.skip(!(await botGamesHere()), 'This backend has no bot games, or they are switched off');
});

test('switched on, with the engine’s name, levels 1-8 and 10+0 only', async () => {
  const http = await newHttpClient();

  const catalogue = await expectJson(await http.get('/bots'), 200, botCatalogueSchema);

  expect(catalogue.enabled).toBe(true);
  expect(catalogue.engine?.name).toEqual(expect.any(String));
  expect(catalogue.levels.map((level) => level.level)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  expect(catalogue.timeControls).toEqual([{ initialMs: 600_000, incrementMs: 0 }]);
  await http.dispose();
});

test('the characters: each with a known style and an avatar, ids unique', async () => {
  const http = await newHttpClient();

  const { characters } = await expectJson(await http.get('/bots'), 200, botCatalogueSchema);

  expect(characters.length).toBeGreaterThan(0);
  expect(new Set(characters.map((c) => c.id)).size).toBe(characters.length);
  await http.dispose();
});

test('cacheable by browsers: Cache-Control public', async () => {
  const http = await newHttpClient();

  const response = await http.get('/bots');

  expect(response.headers()['cache-control']).toMatch(/^public, max-age=\d+$/);
  await http.dispose();
});
