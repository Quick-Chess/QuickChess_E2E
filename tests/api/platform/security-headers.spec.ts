/**
 * The backend's security headers (helmet, backend app.ts) and the session cookie's flags
 * (better-auth, backend auth.ts). Only the API: the website's headers come from Amplify, which CI
 * doesn't run.
 */
import { newHttpClient } from '#src/api/http.ts';
import { config } from '#src/config/env.ts';
import { expect, test } from '#src/fixtures/api.ts';

/** helmet()'s defaults, as the backend uses them. */
const HEADERS = {
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'SAMEORIGIN',
  'referrer-policy': 'no-referrer',
  'cross-origin-opener-policy': 'same-origin',
  'cross-origin-resource-policy': 'same-origin',
  'x-dns-prefetch-control': 'off',
  'x-permitted-cross-domain-policies': 'none',
  'x-xss-protection': '0',
};

for (const path of ['/health', '/me', '/no-such-route']) {
  test(`${path}: helmet’s headers, whatever the answer`, async () => {
    const http = await newHttpClient();

    const headers = (await http.get(path)).headers();

    expect(headers).toMatchObject(HEADERS);
    expect(headers['strict-transport-security']).toMatch(/max-age=\d+/);
    expect(headers['content-security-policy']).toContain("default-src 'self'");
    await http.dispose();
  });
}

test('no X-Powered-By: the server doesn’t say what it runs on', async () => {
  const http = await newHttpClient();

  expect((await http.get('/health')).headers()).not.toHaveProperty('x-powered-by');
  await http.dispose();
});

test('CORS: the website may call with cookies; another site gets no CORS headers', async () => {
  const http = await newHttpClient();

  const website = await http.get('/health', { headers: { Origin: config.frontendUrl } });
  const other = await http.get('/health', { headers: { Origin: 'https://evil.example' } });

  expect(website.headers()).toMatchObject({
    'access-control-allow-origin': config.frontendUrl,
    'access-control-allow-credentials': 'true',
  });
  expect(other.headers()).not.toHaveProperty('access-control-allow-origin');
  await http.dispose();
});

test('the session cookie: HttpOnly, Secure, SameSite=Lax, for the whole site', async ({
  newPlayer,
}) => {
  const player = await newPlayer();

  const { cookies } = await player.http.storageState();

  const session = cookies.find((cookie) => cookie.name === 'qc.session_token');
  expect(session).toMatchObject({ httpOnly: true, secure: true, sameSite: 'Lax', path: '/' });
});
