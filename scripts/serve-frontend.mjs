/**
 * Serves the frontend's static build (Next.js export, `dist/`) like production does on AWS
 * Amplify: a real file is served as it is; any other address gets index.html (React Router
 * shows the right screen), the same rewrite rule as the Amplify console.
 *
 *   node scripts/serve-frontend.mjs [dist folder] [port]
 *   defaults: ../QuickChess_Frontend/dist and 4173 (FRONTEND_DIST / FRONTEND_PORT also work)
 *
 * No dependencies, so CI needs nothing extra. Only for tests: no caching, no compression.
 */
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, resolve, sep } from 'node:path';

const root = resolve(process.argv[2] ?? process.env.FRONTEND_DIST ?? '../QuickChess_Frontend/dist');
const port = Number(process.argv[3] ?? process.env.FRONTEND_PORT ?? 4173);

if (!existsSync(join(root, 'index.html'))) {
  console.error(`No index.html in ${root}: build the frontend first (npm run build there).`);
  process.exit(1);
}

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  // The analysis engine (frontend #129): browsers compile it while it downloads only with this type.
  '.wasm': 'application/wasm',
  '.txt': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2',
  '.map': 'application/json',
};

/** The file for a URL path, or undefined (then index.html). Never outside `root`. */
function fileFor(urlPath) {
  const path = normalize(decodeURIComponent(urlPath.split('?')[0] ?? '/'));
  const candidates = [path, `${path}.html`, join(path, 'index.html')];
  for (const candidate of candidates) {
    const file = resolve(root, `.${sep}${candidate}`);
    if (!file.startsWith(root)) return undefined;
    if (existsSync(file) && statSync(file).isFile()) return file;
  }
  return undefined;
}

createServer((req, res) => {
  let file;
  try {
    file = fileFor(req.url ?? '/');
  } catch {
    res.writeHead(400).end();
    return;
  }
  file ??= join(root, 'index.html');
  res.writeHead(200, {
    'content-type': TYPES[extname(file)] ?? 'application/octet-stream',
    'cache-control': 'no-store',
  });
  createReadStream(file).pipe(res);
}).listen(port, () => {
  console.log(`Frontend ${root} on http://localhost:${port}`);
});
