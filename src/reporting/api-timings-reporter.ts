/**
 * The response-time report: every API request the tests made (src/api/timing.ts), per route, with
 * the slowest first. Warnings only: a route over its budget is listed, never failed, because CI
 * reaches a shared database far away and a hard limit would only flake.
 *
 * Writes test-results/api-timings.json (every route's numbers) and test-results/api-timings.md
 * (the table; scripts/summary.mjs adds it to the job's summary), and prints the routes over budget.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import type { Reporter, TestCase, TestResult } from '@playwright/test/reporter';
import { TIMINGS_ATTACHMENT, type Timing } from '../api/timing.ts';

/**
 * How long a route should take at most (its 95th percentile), first match wins. Signing up,
 * entering the code and signing in do several database trips and hash passwords on purpose.
 */
const BUDGETS_MS: readonly [RegExp, number][] = [
  [/^POST \/api\/auth\//, 5_000],
  [/./, 1_000],
];

interface RouteNumbers {
  route: string;
  requests: number;
  p50: number;
  p95: number;
  max: number;
  budget: number;
  overBudget: boolean;
}

const OUT = 'test-results';

function percentile(sorted: number[], p: number): number {
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] ?? 0;
}

export default class ApiTimingsReporter implements Reporter {
  private readonly timings: Timing[] = [];

  onTestEnd(_test: TestCase, result: TestResult): void {
    for (const attachment of result.attachments) {
      if (attachment.name === TIMINGS_ATTACHMENT && attachment.body) {
        this.timings.push(...(JSON.parse(attachment.body.toString()) as Timing[]));
      }
    }
  }

  onEnd(): void {
    if (this.timings.length === 0) return;
    const byRoute = new Map<string, number[]>();
    for (const { route, ms } of this.timings)
      byRoute.set(route, [...(byRoute.get(route) ?? []), ms]);
    const routes: RouteNumbers[] = [...byRoute].map(([route, times]) => {
      const sorted = times.sort((a, b) => a - b);
      const budget = BUDGETS_MS.find(([pattern]) => pattern.test(route))?.[1] ?? Infinity;
      const p95 = percentile(sorted, 0.95);
      return {
        route,
        requests: sorted.length,
        p50: percentile(sorted, 0.5),
        p95,
        max: sorted.at(-1) ?? 0,
        budget,
        overBudget: p95 > budget,
      };
    });
    routes.sort((a, b) => b.p95 - a.p95);

    mkdirSync(OUT, { recursive: true });
    writeFileSync(`${OUT}/api-timings.json`, JSON.stringify(routes, null, 2));
    const over = routes.filter((r) => r.overBudget);
    const rows = routes
      .slice(0, 25)
      .map(
        (r) =>
          `| ${r.overBudget ? '⚠️ ' : ''}\`${r.route}\` | ${r.requests} | ${r.p50} | ${r.p95} | ${r.max} | ${r.budget} |`,
      );
    writeFileSync(
      `${OUT}/api-timings.md`,
      [
        '### API response times',
        '',
        `${this.timings.length.toLocaleString('en')} requests on ${routes.length} routes; ` +
          `${over.length} over budget (95th percentile; warnings only). The slowest 25:`,
        '',
        '| Route | Requests | p50 ms | p95 ms | Max ms | Budget ms |',
        '| --- | --: | --: | --: | --: | --: |',
        ...rows,
        '',
      ].join('\n'),
    );
    if (over.length > 0) {
      console.log(`\nAPI response times: ${over.length} route(s) over budget (warnings only):`);
      for (const r of over) console.log(`  ${r.route}: p95 ${r.p95} ms (budget ${r.budget} ms)`);
    }
  }

  printsToStdio(): boolean {
    return false;
  }
}
