import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { CUSTOM_TEXT_SIZES, cn } from './utils';

describe('cn (tailwind-merge with the arogya-ui scale)', () => {
  it('keeps a custom font size and a text colour together', () => {
    expect(cn('text-primary-foreground', 'text-public')).toBe(
      'text-primary-foreground text-public',
    );
    expect(cn('text-table', 'text-muted-foreground')).toBe('text-table text-muted-foreground');
  });
  it('still lets a later size replace an earlier one', () => {
    expect(cn('text-base', 'text-public')).toBe('text-public');
    expect(cn('text-table', 'text-title')).toBe('text-title');
  });
  it('lists every custom --text-* token of index.css', () => {
    const css = readFileSync(path.resolve(import.meta.dirname, '../index.css'), 'utf8');
    const builtIn = new Set(['xs', 'sm', 'base', 'lg', 'xl']);
    const tokens = [...css.matchAll(/--text-([a-z0-9-]+):/g)]
      .map((m) => m[1] as string)
      .filter((n) => !n.endsWith('-line-height') && !builtIn.has(n));
    expect([...new Set(tokens)].sort()).toEqual([...CUSTOM_TEXT_SIZES].sort());
  });
});
