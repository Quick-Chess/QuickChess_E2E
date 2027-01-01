/**
 * A short Markdown summary of the run for the GitHub job page, from Playwright's JSON report
 * (test-results/results.json): totals, then every failed or flaky test with its first error line.
 */
import { existsSync, readFileSync } from 'node:fs';

const file = 'test-results/results.json';
if (!existsSync(file)) {
  console.log('### End-to-end\n\nNo results: the suite did not run (see the steps above).');
  process.exit(0);
}
const report = JSON.parse(readFileSync(file, 'utf8'));
const { expected = 0, unexpected = 0, flaky = 0, skipped = 0 } = report.stats ?? {};
const seconds = Math.round((report.stats?.duration ?? 0) / 1000);

// Playwright's error messages carry terminal colour codes (ESC [ <n> m).
const ANSI_COLOURS = new RegExp(`${String.fromCharCode(27)}\\[\\d+m`, 'g');

const problems = [];
function walk(suite, titles) {
  for (const child of suite.suites ?? []) walk(child, [...titles, child.title]);
  for (const spec of suite.specs ?? []) {
    for (const test of spec.tests ?? []) {
      if (test.status === 'unexpected' || test.status === 'flaky') {
        const error = test.results?.find((r) => r.error)?.error?.message ?? '';
        const firstLine =
          error
            .replace(ANSI_COLOURS, '')
            .split('\n')
            .find((l) => l.trim()) ?? '';
        problems.push({
          status: test.status,
          title: [...titles, spec.title].filter(Boolean).join(' › '),
          firstLine,
        });
      }
    }
  }
}
for (const suite of report.suites ?? []) walk(suite, [suite.title]);

const icon = unexpected > 0 ? '❌' : flaky > 0 ? '⚠️' : '✅';
console.log(
  `### ${icon} End-to-end: ${expected} passed, ${unexpected} failed, ${flaky} flaky, ${skipped} skipped (${seconds} s)\n`,
);
for (const p of problems) {
  console.log(
    `- **${p.status === 'flaky' ? 'Flaky' : 'Failed'}:** ${p.title}${p.firstLine ? ` — \`${p.firstLine.slice(0, 200)}\`` : ''}`,
  );
}
if (problems.length > 0)
  console.log("\nThe HTML report (traces, screenshots, videos) is in the run's artifacts.");

// The API response-time report (src/reporting/api-timings-reporter.ts), when the suite made requests.
const timings = 'test-results/api-timings.md';
if (existsSync(timings)) console.log(`\n${readFileSync(timings, 'utf8')}`);
