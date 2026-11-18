// Screenshot routes at the three target sizes (arogya-ui §6).
//
//   npm run shots -w client -- /dev/styleguide /dev/styleguide/tv
//
// Starts its own Vite dev server, so nothing else needs to be running.
// Saves full-page PNGs to client/.shots/<route>@<w>x<h>.png (gitignored).
// Flags: --viewport        capture only the visible viewport instead of the full page.
//        --size 1366x768    capture only this viewport size (repeatable).
//        --login <email>    sign in first (password demo1234) through the API and keep the
//                           JWT in localStorage, for pages behind login. Needs the API
//                           server on :4000 (`npm run dev -w server`).
//        --api fail|hang    force the error (HTTP 500) or loading (never answers) state
//                           for every /api call except /api/auth (arogya-ui §6.4).
//        --auth fail|hang   the same for the session check (/api/auth/me), to see the
//                           route guards' error / loading state (use with --login).
// Run by Node's built-in TypeScript type stripping (Node ≥ 22.18).

import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const VIEWPORTS = [
  { width: 1366, height: 768 },
  { width: 390, height: 844 },
  { width: 1920, height: 1080 },
] as const;

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, '.shots');

const args = process.argv.slice(2);
const viewportOnly = args.includes('--viewport');
const valueOf = (flag: string): string[] =>
  args.flatMap((a, i) => (a === flag && args[i + 1] ? [args[i + 1] as string] : []));
const loginEmail = valueOf('--login')[0];
const sizes = valueOf('--size').map((s) => {
  const [w, h] = s.split('x').map(Number);
  if (!w || !h) throw new Error(`Bad --size ${s}; use e.g. 1366x768`);
  return { width: w, height: h };
});
const apiMode = valueOf('--api')[0];
const authMode = valueOf('--auth')[0];
const forced = apiMode ?? authMode; // 'fail' | 'hang' | undefined
const flagValues = new Set([
  ...valueOf('--login'),
  ...valueOf('--size'),
  ...valueOf('--api'),
  ...valueOf('--auth'),
]);
const routes = args.filter((a) => !a.startsWith('--') && !flagValues.has(a));
if (routes.length === 0) routes.push('/dev/styleguide');
const viewports = sizes.length ? sizes : VIEWPORTS;

function slug(route: string): string {
  const s = route
    .replace(/^\/+/, '')
    .replace(/[^a-z0-9]+/gi, '-')
    .replace(/-+$/, '');
  return s || 'root';
}

await mkdir(outDir, { recursive: true });

const server = await createServer({
  root,
  configFile: path.join(root, 'vite.config.ts'),
  logLevel: 'warn',
  server: { port: 5190, strictPort: false, hmr: false },
});
await server.listen();
const base = (server.resolvedUrls?.local[0] ?? 'http://localhost:5190/').replace(/\/$/, '');

const browser = await chromium.launch();

let token: string | null = null;
if (loginEmail) {
  const res = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: loginEmail, password: 'demo1234' }),
  });
  if (!res.ok) throw new Error(`Login as ${loginEmail} failed: ${res.status}`);
  token = ((await res.json()) as { token: string }).token;
}
const saved: string[] = [];
const problems: string[] = [];

try {
  for (const route of routes) {
    for (const viewport of viewports) {
      const page = await browser.newPage({ viewport, deviceScaleFactor: 1 });
      if (token) {
        await page.addInitScript((t) => window.localStorage.setItem('arogya.token', t), token);
      }
      if (apiMode === 'fail' || apiMode === 'hang') {
        const isApi = (u: URL) =>
          u.pathname.startsWith('/api/') && !u.pathname.startsWith('/api/auth/');
        await page.route(isApi, (r) =>
          apiMode === 'fail'
            ? r.fulfill({ status: 500, json: { error: { code: 'TEST', message: 'Forced' } } })
            : undefined,
        );
      }
      if (authMode === 'fail' || authMode === 'hang') {
        await page.route(
          (u: URL) => u.pathname === '/api/auth/me',
          (r) =>
            authMode === 'fail'
              ? r.fulfill({ status: 500, json: { error: { code: 'TEST', message: 'Forced' } } })
              : undefined,
        );
      }
      page.on('pageerror', (err) => problems.push(`${route} @${viewport.width}: ${err.message}`));
      page.on('console', (msg) => {
        if (msg.type() === 'error' && !forced)
          problems.push(`${route} @${viewport.width}: ${msg.text()}`);
      });

      const hang = apiMode === 'hang' || authMode === 'hang';
      await page.goto(base + route, { waitUntil: hang ? 'load' : 'networkidle' });
      if (forced) await page.waitForTimeout(hang ? 1000 : 8000);
      await page.evaluate(async () => {
        await document.fonts.ready;
      });

      // Report horizontal overflow (arogya-ui §6: nothing overflows).
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      if (overflow > 0)
        problems.push(`${route} @${viewport.width}: page overflows by ${overflow}px`);

      const suffix = (apiMode ? `.${apiMode}` : '') + (authMode ? `.auth-${authMode}` : '');
      const file = path.join(
        outDir,
        `${slug(route)}${suffix}@${viewport.width}x${viewport.height}.png`,
      );
      await page.screenshot({ path: file, fullPage: !viewportOnly, animations: 'disabled' });
      saved.push(path.relative(root, file));
      await page.close();
    }
  }
} finally {
  await browser.close();
  await server.close();
}

console.log(saved.map((f) => `saved ${f}`).join('\n'));
if (problems.length) {
  console.log(`\n${problems.length} problem(s):\n${problems.map((p) => `  - ${p}`).join('\n')}`);
  process.exitCode = 1;
}
