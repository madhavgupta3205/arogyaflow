// Screenshot routes at the three target sizes (arogya-ui §6).
//
//   npm run shots -w client -- /dev/styleguide /dev/styleguide/tv
//
// Starts its own Vite dev server, so nothing else needs to be running.
// Saves full-page PNGs to client/.shots/<route>@<w>x<h>.png (gitignored).
// Flags: --viewport  capture only the visible viewport instead of the full page.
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
const routes = args.filter((a) => !a.startsWith('--'));
if (routes.length === 0) routes.push('/dev/styleguide');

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
const saved: string[] = [];
const problems: string[] = [];

try {
  for (const route of routes) {
    for (const viewport of VIEWPORTS) {
      const page = await browser.newPage({ viewport, deviceScaleFactor: 1 });
      page.on('pageerror', (err) => problems.push(`${route} @${viewport.width}: ${err.message}`));
      page.on('console', (msg) => {
        if (msg.type() === 'error') problems.push(`${route} @${viewport.width}: ${msg.text()}`);
      });

      await page.goto(base + route, { waitUntil: 'networkidle' });
      await page.evaluate(async () => {
        await document.fonts.ready;
      });

      // Report horizontal overflow (arogya-ui §6: nothing overflows).
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      if (overflow > 0)
        problems.push(`${route} @${viewport.width}: page overflows by ${overflow}px`);

      const file = path.join(outDir, `${slug(route)}@${viewport.width}x${viewport.height}.png`);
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
