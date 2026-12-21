/**
 * The end-to-end report site (#7): a home page in the same design as the frontend's and backend's
 * report sites, with the full Playwright report under report/.
 *
 *   node scripts/report-site.mjs [results.json] [playwright-report] [out]
 *   defaults: test-results/results.json, playwright-report, site
 *
 *   site/index.html   status, totals, results per test file, failed and flaky tests with their
 *                     errors, the slowest tests, and the commits under test
 *   site/report/      Playwright's own HTML report (traces, screenshots, videos)
 *
 * CI writes it on every run (the artifact) and publishes it from main (pages.yml). The commits
 * under test come from FRONTEND_COMMIT / BACKEND_COMMIT / E2E_COMMIT ("<sha> <subject>").
 * No dependencies.
 */
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const [
  resultsFile = 'test-results/results.json',
  reportDir = 'playwright-report',
  outDir = 'site',
] = process.argv.slice(2);
const results = existsSync(resultsFile) ? JSON.parse(readFileSync(resultsFile, 'utf8')) : undefined;

const server = process.env.GITHUB_SERVER_URL ?? 'https://github.com';
const repository = process.env.GITHUB_REPOSITORY;
const runUrl =
  repository && process.env.GITHUB_RUN_ID
    ? `${server}/${repository}/actions/runs/${process.env.GITHUB_RUN_ID}`
    : undefined;
const generatedAt = new Date();

const ANSI = new RegExp(`${String.fromCharCode(27)}\\[\\d+m`, 'g');
const esc = (s) =>
  String(s).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const plural = (n, word) => `${n.toLocaleString('en')} ${word}${n === 1 ? '' : 's'}`;
const seconds = (ms) =>
  ms >= 1000 ? `${(ms / 1000).toFixed(ms >= 10_000 ? 0 : 1)} s` : `${Math.round(ms)} ms`;

// ── Every test, flattened from Playwright's suites ──────────────────────────
const tests = [];
function walk(suite, file, titles) {
  for (const child of suite.suites ?? [])
    walk(child, file ?? child.file, [...titles, child.title].filter(Boolean));
  for (const spec of suite.specs ?? []) {
    for (const test of spec.tests ?? []) {
      const runs = test.results ?? [];
      const error = runs
        .flatMap((r) => r.errors ?? (r.error ? [r.error] : []))
        .find((e) => e?.message);
      tests.push({
        file: spec.file ?? file ?? suite.file ?? '',
        title: [...titles.filter((t) => !t.endsWith('.ts')), spec.title].join(' › '),
        project: test.projectName,
        status: test.status, // expected | unexpected | flaky | skipped
        duration: runs.reduce((sum, r) => sum + (r.duration ?? 0), 0),
        retries: Math.max(0, runs.length - 1),
        error: error?.message
          ?.replace(ANSI, '')
          .split('\n')
          .filter((l) => l.trim())
          .slice(0, 3)
          .join('\n'),
      });
    }
  }
}
for (const suite of results?.suites ?? []) walk(suite, suite.file, []);
const specs = tests.filter((t) => t.project !== 'setup');

const stats = results?.stats ?? {};
const counts = {
  passed: stats.expected ?? 0,
  failed: stats.unexpected ?? 0,
  flaky: stats.flaky ?? 0,
  skipped: stats.skipped ?? 0,
};
const total = counts.passed + counts.failed + counts.flaky + counts.skipped;
const duration = stats.duration ?? 0;
const passing = results && counts.failed === 0 && total > 0;
const statusClass = !results ? 'unknown' : passing ? 'pass' : 'fail';
const statusText = !results
  ? 'No results'
  : passing
    ? counts.flaky
      ? 'Passing, with flaky tests'
      : 'All tests passing'
    : `${plural(counts.failed, 'test')} failing`;

// Per test file.
const byFile = new Map();
for (const t of specs) {
  const f = byFile.get(t.file) ?? {
    file: t.file,
    total: 0,
    passed: 0,
    failed: 0,
    flaky: 0,
    skipped: 0,
    duration: 0,
  };
  f.total++;
  f.duration += t.duration;
  f[t.status === 'expected' ? 'passed' : t.status === 'unexpected' ? 'failed' : t.status]++;
  byFile.set(t.file, f);
}
const files = [...byFile.values()].sort(
  (a, b) => b.failed - a.failed || b.flaky - a.flaky || a.file.localeCompare(b.file),
);
const problems = tests.filter((t) => t.status === 'unexpected' || t.status === 'flaky');
const slowest = [...specs].sort((a, b) => b.duration - a.duration).slice(0, 8);

const commits = [
  ['Frontend', process.env.FRONTEND_COMMIT, 'Quick-Chess/QuickChess_Frontend'],
  ['Backend', process.env.BACKEND_COMMIT, 'Quick-Chess/QuickChess_Backend'],
  ['Tests', process.env.E2E_COMMIT, 'Quick-Chess/QuickChess_E2E'],
].filter(([, value]) => value);

const ring = (value) => {
  const r = 30;
  const length = 2 * Math.PI * r;
  const filled = (Math.min(100, Math.max(0, value)) / 100) * length;
  const tone = value >= 100 ? 'good' : value >= 90 ? 'fair' : 'low';
  return `<svg class="ring ${tone}" viewBox="0 0 76 76" role="img" aria-label="Pass rate: ${value.toFixed(1)}%">
    <circle cx="38" cy="38" r="${r}" class="track"/>
    <circle cx="38" cy="38" r="${r}" class="fill" stroke-dasharray="${filled.toFixed(2)} ${length.toFixed(2)}" transform="rotate(-90 38 38)"/>
    <text x="38" y="43" text-anchor="middle">${Math.floor(value)}<tspan>%</tspan></text></svg>`;
};
const passRate = total ? ((counts.passed + counts.flaky) / (total - counts.skipped || 1)) * 100 : 0;

const statusIcon = { expected: '✓', unexpected: '✕', flaky: '!', skipped: '–' };

const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>QuickChess · End-to-end tests</title>
<link rel="icon" href="data:image/svg+xml,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="${passing ? '#15803d' : '#b91c1c'}"/><path d="M9 16.5l4.5 4.5L23 11.5" stroke="#fff" stroke-width="3.2" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
)}">
<style>
:root{--bg:#f7f6f4;--panel:#fff;--sunken:#f1efec;--line:#e7e4df;--ink:#1c1917;--muted:#57534e;--subtle:#78716c;--accent:#b45309;--accent-ink:#fff;
--good:#15803d;--good-bg:#dcfce7;--fair:#b45309;--fair-bg:#fef3c7;--low:#b91c1c;--low-bg:#fee2e2;--track:#e7e4df;--shadow:0 1px 2px rgb(0 0 0/.04),0 8px 24px -12px rgb(0 0 0/.12)}
@media (prefers-color-scheme:dark){:root{--bg:#0f0d0c;--panel:#1a1715;--sunken:#14110f;--line:#2e2925;--ink:#f5f5f4;--muted:#d6d3d1;--subtle:#a8a29e;--accent:#f59e0b;--accent-ink:#1c1917;
--good:#4ade80;--good-bg:#052e16;--fair:#fbbf24;--fair-bg:#3a2706;--low:#f87171;--low-bg:#3b0a0a;--track:#2e2925;--shadow:0 1px 2px rgb(0 0 0/.3),0 12px 32px -16px rgb(0 0 0/.6)}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.55 ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;-webkit-font-smoothing:antialiased}
a{color:inherit}
.wrap{max-width:1120px;margin:0 auto;padding:28px 20px 64px}
header.top{display:flex;flex-wrap:wrap;gap:16px;align-items:center;justify-content:space-between;margin-bottom:24px}
.brand{display:flex;align-items:center;gap:12px}
.logo{width:40px;height:40px;border-radius:11px;background:linear-gradient(135deg,#f59e0b,#b45309);display:grid;place-items:center;color:#fff;font-weight:800;font-size:20px;box-shadow:var(--shadow)}
.brand h1{font-size:20px;margin:0;letter-spacing:-.01em}
.brand p{margin:0;color:var(--subtle);font-size:13px}
.meta{display:flex;flex-wrap:wrap;gap:8px;font-size:13px;color:var(--subtle)}
.chip{border:1px solid var(--line);background:var(--panel);border-radius:999px;padding:4px 10px;text-decoration:none;white-space:nowrap}
a.chip:hover{border-color:var(--accent)}
code{font:12.5px ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
.hero{display:grid;grid-template-columns:1.2fr 2fr;gap:16px;margin-bottom:16px}
@media (max-width:860px){.hero{grid-template-columns:1fr}}
.card{background:var(--panel);border:1px solid var(--line);border-radius:16px;padding:20px;box-shadow:var(--shadow)}
.status{display:flex;flex-direction:column;justify-content:space-between;gap:18px}
.status .badge{display:inline-flex;align-items:center;gap:8px;font-weight:700;font-size:13px;border-radius:999px;padding:6px 12px;width:fit-content}
.status.pass .badge{background:var(--good-bg);color:var(--good)}.status.fail .badge{background:var(--low-bg);color:var(--low)}.status.unknown .badge{background:var(--sunken);color:var(--muted)}
.status .big{font-size:40px;font-weight:800;letter-spacing:-.02em;line-height:1.05}
.status .big small{display:block;font-size:14px;font-weight:500;color:var(--subtle);letter-spacing:0;margin-top:6px}
.counts{display:grid;grid-template-columns:repeat(4,1fr);gap:8px}
.counts div{background:var(--sunken);border-radius:10px;padding:10px 12px}
.counts b{display:block;font-size:20px}.counts span{font-size:12px;color:var(--subtle)}
.counts .bad b{color:var(--low)}
.rings{display:grid;grid-template-columns:repeat(4,1fr);gap:12px}
@media (max-width:560px){.rings,.counts{grid-template-columns:repeat(2,1fr)}}
.metric{display:flex;flex-direction:column;align-items:center;gap:6px;text-align:center}
.ring{width:96px;height:96px}
.ring .track{fill:none;stroke:var(--track);stroke-width:8}
.ring .fill{fill:none;stroke-width:8;stroke-linecap:round;stroke:var(--accent)}
.ring.good .fill{stroke:var(--good)}.ring.fair .fill{stroke:var(--fair)}.ring.low .fill{stroke:var(--low)}
.ring text{font-size:19px;font-weight:800;fill:var(--ink)}.ring tspan{font-size:11px;font-weight:600;fill:var(--subtle)}
.metric b{font-size:14px}.metric span{font-size:12px;color:var(--subtle)}
.pill{font-size:11px;font-weight:700;border-radius:999px;padding:2px 8px}
.pill.good{background:var(--good-bg);color:var(--good)}.pill.fair{background:var(--fair-bg);color:var(--fair)}.pill.low{background:var(--low-bg);color:var(--low)}
.actions{display:flex;flex-wrap:wrap;gap:10px;margin:20px 0 28px}
.btn{display:inline-flex;align-items:center;gap:8px;text-decoration:none;font-weight:650;border-radius:10px;padding:10px 16px;border:1px solid var(--line);background:var(--panel)}
.btn.primary{background:var(--accent);border-color:var(--accent);color:var(--accent-ink)}
.btn:hover{filter:brightness(1.05)}.btn:focus-visible,.chip:focus-visible{outline:3px solid var(--accent);outline-offset:2px}
h2{font-size:16px;margin:32px 0 12px;display:flex;align-items:baseline;gap:10px}
h2 small{font-size:13px;font-weight:500;color:var(--subtle)}
.table{overflow-x:auto;padding:0}
table{width:100%;border-collapse:collapse;font-size:13.5px}
th{text-align:left;font-weight:600;color:var(--subtle);font-size:12px;text-transform:uppercase;letter-spacing:.04em;padding:10px 16px;border-bottom:1px solid var(--line);background:var(--sunken)}
td{padding:9px 16px;border-bottom:1px solid var(--line);vertical-align:middle}
tr:last-child td{border-bottom:0}
td.n,th.n{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
td.cell{min-width:170px}
.cellv{display:flex;align-items:center;gap:10px;justify-content:flex-end}
.bar{display:inline-block;width:90px;height:6px;border-radius:999px;background:var(--track);overflow:hidden;flex:none}
.bar span{display:block;height:100%;border-radius:999px}
.bar.good span{background:var(--good)}.bar.fair span{background:var(--fair)}.bar.low span{background:var(--low)}
.fail-list{list-style:none;margin:0;padding:0}
.fail-list li{padding:12px 16px;border-bottom:1px solid var(--line)}.fail-list li:last-child{border:0}
.fail-list b{color:var(--low)}.fail-list code{display:block;color:var(--subtle);margin-top:4px;white-space:pre-wrap}
.grid2{display:grid;grid-template-columns:1fr 1fr;gap:16px}
.grid2>section{min-width:0}
@media (max-width:860px){.grid2{grid-template-columns:1fr}}
.empty{color:var(--subtle);padding:16px}
footer{margin-top:40px;color:var(--subtle);font-size:12.5px;text-align:center}

.flaky b{color:var(--fair)}
.st{font-weight:800}.st.expected{color:var(--good)}.st.unexpected{color:var(--low)}.st.flaky{color:var(--fair)}.st.skipped{color:var(--subtle)}
.commits{display:grid;gap:8px}
.commits div{display:flex;gap:10px;align-items:baseline;flex-wrap:wrap}
.commits b{min-width:76px}
.single{display:flex;align-items:center;justify-content:center;gap:28px;flex-wrap:wrap;height:100%}
.single .metric b{font-size:15px}
</style>
</head>
<body>
<div class="wrap">
  <header class="top">
    <div class="brand">
      <div class="logo" aria-hidden="true">Q</div>
      <div><h1>QuickChess end-to-end tests</h1><p>Playwright · real browsers against the real apps · the latest run of <code>main</code></p></div>
    </div>
    <nav class="meta" aria-label="This run">
      <span class="chip" title="${esc(generatedAt.toISOString())}">${esc(generatedAt.toUTCString().replace(' GMT', ' UTC'))}</span>
      ${runUrl ? `<a class="chip" href="${esc(runUrl)}">CI run</a>` : ''}
      ${repository ? `<a class="chip" href="${esc(`${server}/${repository}`)}">Repository</a>` : ''}
    </nav>
  </header>

  <section class="hero" aria-label="Summary">
    <div class="card status ${statusClass}">
      <div><span class="badge">${passing ? '✓' : results ? '✕' : '–'} ${esc(statusText)}</span></div>
      <div class="big">${(counts.passed + counts.flaky).toLocaleString('en')}<small>of ${plural(total, 'test')} passed in ${plural(files.length, 'file')} · ${seconds(duration)}</small></div>
      <div class="counts">
        <div><b>${counts.passed}</b><span>Passed</span></div>
        <div class="${counts.failed ? 'bad' : ''}"><b>${counts.failed}</b><span>Failed</span></div>
        <div class="${counts.flaky ? 'flaky' : ''}"><b>${counts.flaky}</b><span>Flaky</span></div>
        <div><b>${counts.skipped}</b><span>Skipped</span></div>
      </div>
    </div>
    <div class="card">
      <div class="single">
        <div class="metric">${ring(passRate)}<b>Pass rate</b><span>flaky tests count as passed after a retry</span></div>
        ${
          commits.length
            ? `<div class="commits" aria-label="Commits under test">${commits
                .map(([name, value, repo]) => {
                  const [sha, ...subject] = String(value).split(' ');
                  return `<div><b>${name}</b><a class="chip" href="${esc(`${server}/${repo}/commit/${sha}`)}"><code>${esc(sha.slice(0, 7))}</code></a><span style="color:var(--subtle)">${esc(subject.join(' '))}</span></div>`;
                })
                .join('')}</div>`
            : ''
        }
      </div>
    </div>
  </section>

  <div class="actions">
    <a class="btn primary" href="report/index.html">Open the Playwright report →</a>
    ${problems.length ? '<a class="btn" href="#problems">Failed and flaky tests ↓</a>' : ''}
  </div>

  ${
    problems.length
      ? `<h2 id="problems">Failed and flaky tests <small>${problems.length}</small></h2>
  <div class="card table"><ul class="fail-list">${problems
    .map(
      (t) =>
        `<li><b class="st ${t.status}">${statusIcon[t.status]}</b> ${esc(t.title)} <small style="color:var(--subtle)">${t.status === 'flaky' ? `passed after ${plural(t.retries, 'retry')}` : 'failed'}</small><code>${esc(t.file)}${t.error ? `\n${esc(t.error)}` : ''}</code></li>`,
    )
    .join('')}</ul></div>`
      : ''
  }

  <h2>By test file <small>${plural(specs.length, 'test')}</small></h2>
  <div class="card table"><table>
    <thead><tr><th>File</th><th class="n">Tests</th><th class="n">Passed</th><th class="n">Failed</th><th class="n">Flaky</th><th class="n">Time</th></tr></thead>
    <tbody>${files
      .map(
        (f) =>
          `<tr><td><code>${esc(f.file)}</code></td><td class="n">${f.total}</td><td class="n">${f.passed}</td><td class="n"${f.failed ? ' style="color:var(--low);font-weight:700"' : ''}>${f.failed}</td><td class="n"${f.flaky ? ' style="color:var(--fair);font-weight:700"' : ''}>${f.flaky}</td><td class="n">${seconds(f.duration)}</td></tr>`,
      )
      .join('')}</tbody>
  </table></div>

  <h2>Slowest tests <small>top ${slowest.length}</small></h2>
  <div class="card table"><table>
    <thead><tr><th>Test</th><th class="n">Time</th></tr></thead>
    <tbody>${slowest
      .map(
        (t) =>
          `<tr><td><span class="st ${t.status}">${statusIcon[t.status]}</span> ${esc(t.title)}<br><code style="color:var(--subtle)">${esc(t.file)}</code></td><td class="n">${seconds(t.duration)}</td></tr>`,
      )
      .join('')}</tbody>
  </table></div>

  <footer>White plays in Chromium, Black in Firefox; phones are an emulated Pixel 7 (Chromium) and iPhone 15 (WebKit). Each run builds both apps from source against the shared test database.</footer>
</div>
</body>
</html>
`;

rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });
if (existsSync(reportDir)) cpSync(reportDir, resolve(outDir, 'report'), { recursive: true });
writeFileSync(resolve(outDir, 'index.html'), html);
console.log(`${outDir}/index.html: ${statusText}, ${total} tests`);
