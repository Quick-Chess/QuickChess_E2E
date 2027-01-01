/**
 * Response times of every API request the tests make, for the run's report
 * (src/reporting/api-timings-reporter.ts). Warnings only: a slow route never fails a test, because
 * CI talks to a shared database far away, where a hard limit would only flake.
 *
 * Each HTTP client is wrapped (`timed`); the fixtures take this test's timings after it
 * (`takeTimings`) and attach them to its result as "api-timings".
 */
import type { APIRequestContext, APIResponse } from '@playwright/test';

export interface Timing {
  /** e.g. "POST /games/:id/join". */
  route: string;
  status: number;
  ms: number;
}

/** The name of the attachment the reporter reads. */
export const TIMINGS_ATTACHMENT = 'api-timings';

const recorded: Timing[] = [];

/** This test's timings so far (and forgets them). */
export function takeTimings(): Timing[] {
  return recorded.splice(0);
}

/** Path segments that are ids or names, so one route collects all its requests. */
const PARAMETERS: readonly [RegExp, string][] = [
  [/^(\/(?:games|public-games|me\/past-games))\/(?!spectate$|play$|bot$)[^/]+/, '$1/:id'],
  [/^\/players\/[^/]+/, '/players/:username'],
  [/^\/admin\/users\/[^/]+/, '/admin/users/:username'],
];

/** "METHOD /path/:id", without the origin or the query. */
export function routeOf(method: string, url: string): string {
  let path = url.replace(/^https?:\/\/[^/]+/, '').replace(/[?#].*$/, '') || '/';
  for (const [pattern, replacement] of PARAMETERS) path = path.replace(pattern, replacement);
  return `${method.toUpperCase()} ${path}`;
}

const METHODS = ['get', 'post', 'put', 'patch', 'delete', 'head', 'fetch'] as const;
type Method = (typeof METHODS)[number];

type AnyMethod = (this: APIRequestContext, ...args: unknown[]) => unknown;

/** The same client, with every request's time recorded. */
export function timed(client: APIRequestContext): APIRequestContext {
  return new Proxy(client, {
    get(target, property, receiver): unknown {
      const value: unknown = Reflect.get(target, property, receiver);
      if (typeof value !== 'function') return value;
      const method = value as AnyMethod;
      if (!METHODS.includes(property as Method)) return method.bind(target);
      return async (url: string, options?: { method?: string }) => {
        const verb = property === 'fetch' ? (options?.method ?? 'GET') : String(property);
        const started = performance.now();
        const response = (await method.call(target, url, options)) as APIResponse;
        recorded.push({
          route: routeOf(verb, response.url()),
          status: response.status(),
          ms: Math.round(performance.now() - started),
        });
        return response;
      };
    },
  });
}
