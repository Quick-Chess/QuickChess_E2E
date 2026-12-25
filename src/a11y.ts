/**
 * Accessibility scans (axe-core): WCAG 2.1 A and AA rules. Serious and critical problems fail the
 * test; the whole result (all impacts) is attached to the report for reference.
 */
import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, type TestInfo } from '@playwright/test';

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

export async function expectAccessible(
  page: Page,
  testInfo: TestInfo,
  name: string,
  options: { include?: string; exclude?: string[] } = {},
): Promise<void> {
  // Entry animations (fades) first: half-way through one, text is half transparent and axe
  // measures a contrast the player never sees once it has finished (the bot setup's cards, #14).
  // Endless ones (a spinner, the thinking dots) never finish: they are left running.
  await page.waitForFunction(() =>
    document
      .getAnimations()
      .every(
        (animation) =>
          animation.playState !== 'running' ||
          animation.effect?.getTiming().iterations === Infinity,
      ),
  );
  let builder = new AxeBuilder({ page }).withTags(TAGS);
  if (options.include) builder = builder.include(options.include);
  for (const selector of options.exclude ?? []) builder = builder.exclude(selector);
  const results = await builder.analyze();

  await testInfo.attach(`axe: ${name}`, {
    body: JSON.stringify(results.violations, null, 2),
    contentType: 'application/json',
  });

  const serious = results.violations.filter(
    (v) => v.impact === 'serious' || v.impact === 'critical',
  );
  const report = serious.map(
    (v) =>
      `${v.impact} ${v.id}: ${v.help} (${v.nodes.length}×) e.g. ${v.nodes
        .slice(0, 3)
        .map((n) => n.target.join(' '))
        .join(' | ')}`,
  );
  // Soft: one run reports every page's problems, not just the first page's.
  expect.soft(report, `${name}: serious accessibility problems`).toEqual([]);
}

/** The page doesn't scroll sideways (everything fits a phone's width). */
export async function expectNoSidewaysScroll(page: Page): Promise<void> {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow, 'the page is wider than the screen').toBeLessThanOrEqual(1);
}
