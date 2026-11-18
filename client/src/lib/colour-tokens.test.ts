// arogya-ui §2: "never use raw hex in components" — colours come from the tokens in
// index.css. Catches hard-coded colours such as the slip's `bg-white text-black` or the
// QR's `fill="#000"`, and checks the slip tokens stay black on white (§3, §12.3).
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = path.resolve(import.meta.dirname, '..');

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return sources(full);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [full] : [];
  });
}

const PALETTE =
  'white|black|slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose';
const RAW_COLOUR = new RegExp(
  [
    // Tailwind palette utilities (bg-white, text-black, border-slate-200, fill-red-600 …)
    `\\b(?:bg|text|border(?:-[trblxy])?|fill|stroke|ring|outline|divide|decoration|from|via|to)-(?:${PALETTE})(?:-\\d{2,3})?\\b`,
    // hex and rgb()/hsl() literals
    '#[0-9a-fA-F]{3,8}\\b',
    '\\b(?:rgb|rgba|hsl|hsla)\\(',
  ].join('|'),
);

describe('no raw colours in components (arogya-ui §2)', () => {
  const files = sources(SRC);
  it('finds the source files', () => {
    expect(files.length).toBeGreaterThan(20);
  });
  it.each(files.map((f) => [path.relative(SRC, f), f]))('%s uses tokens only', (_rel, file) => {
    const hits = readFileSync(file, 'utf8')
      .split('\n')
      .flatMap((line, i) => {
        const m = line.match(RAW_COLOUR);
        return m ? [`${i + 1}: ${m[0]}`] : [];
      });
    expect(hits).toEqual([]);
  });
});

describe('slip tokens', () => {
  const css = readFileSync(path.join(SRC, 'index.css'), 'utf8');
  it('are black on white', () => {
    expect(css).toMatch(/--slip-bg:\s*var\(--color-white\);/);
    expect(css).toMatch(/--slip-fg:\s*var\(--color-black\);/);
    expect(css).toMatch(/--color-slip-bg:\s*var\(--slip-bg\);/);
    expect(css).toMatch(/--color-slip-fg:\s*var\(--slip-fg\);/);
  });
  it('are what the slip and QR use', () => {
    const slip = readFileSync(path.join(SRC, 'components/slip.tsx'), 'utf8');
    const qr = readFileSync(path.join(SRC, 'components/qr-code.tsx'), 'utf8');
    expect(slip).toContain('bg-slip-bg');
    expect(slip).toContain('text-slip-fg');
    expect(qr).toContain('fill-slip-bg');
    expect(qr).toContain('fill-slip-fg');
  });
});
