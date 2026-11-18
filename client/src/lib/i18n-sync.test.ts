// Prompt 5b: the Staff Desk mirrors the server's triage catalogue, and every string the
// UI asks for exists in the i18n files ("every user-facing string in the i18n files").
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import en from '@/i18n/en.json';
import hi from '@/i18n/hi.json';
import {
  CHIP_KEYS,
  CONFIDENCES,
  DEPT_CODES,
  DURATIONS,
  GENDERS,
  LLM_STATUSES,
  RED_FLAG_KEYS,
  ROLES,
  SEVERITIES,
  VISIT_OUTCOMES,
  VISIT_TAGS,
} from './domain';

const server = (rel: string) =>
  readFileSync(path.resolve(import.meta.dirname, '../../../server/src', rel), 'utf8');
const enums = server('models/enums.ts');
const triageTypes = server('services/triage/types.ts');
const chipsSrc = server('services/triage/chips.ts');
const redFlagsSrc = server('services/triage/redFlags.ts');

function list(src: string, name: string): string[] {
  const m = src.match(new RegExp(`export const ${name} = \\[([^\\]]*)\\]`));
  if (!m?.[1]) throw new Error(`${name} not found`);
  return [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1] as string);
}

describe('mirrors of the server', () => {
  it.each([
    ['VISIT_TAGS', VISIT_TAGS, enums],
    ['VISIT_OUTCOMES', VISIT_OUTCOMES, enums],
    ['CONFIDENCES', CONFIDENCES, enums],
    ['LLM_STATUSES', LLM_STATUSES, enums],
    ['DEPT_CODES', DEPT_CODES, enums],
    ['GENDERS', GENDERS, enums],
    ['ROLES', ROLES, enums],
    ['CHIP_KEYS', CHIP_KEYS, triageTypes],
    ['RED_FLAG_KEYS', RED_FLAG_KEYS, triageTypes],
    ['DURATIONS', DURATIONS, triageTypes],
    ['SEVERITIES', SEVERITIES, triageTypes],
  ] as const)('%s', (name, values, src) => {
    expect([...values]).toEqual(list(src, name));
  });

  it('chip labels (en + hi) match server chips.ts', () => {
    const rows = [...chipsSrc.matchAll(/\{ key: '(\w+)', en: '([^']+)', hi: '([^']+)' \}/g)];
    expect(rows.map((r) => r[1])).toEqual([...CHIP_KEYS]);
    for (const [, key, enLabel, hiLabel] of rows) {
      expect(en.chips[key as keyof typeof en.chips], key).toBe(enLabel);
      expect(hi.chips[key as keyof typeof hi.chips], key).toBe(hiLabel);
    }
  });

  it('red-flag labels match the server reasons', () => {
    const rows = [...redFlagsSrc.matchAll(/key: '(\w+)',\s*reason: '([^']+)'/g)];
    expect(rows.map((r) => r[1])).toEqual([...RED_FLAG_KEYS]);
    for (const [, key, reason] of rows) {
      expect(en.redFlag.keys[key as keyof typeof en.redFlag.keys], key).toBe(reason);
    }
  });

  it('every enum value has an English label', () => {
    for (const k of VISIT_TAGS) expect(en.domain.tag[k]).toBeTruthy();
    for (const k of CONFIDENCES) expect(en.domain.confidence[k]).toBeTruthy();
    for (const k of DEPT_CODES) expect(en.domain.dept[k]).toBeTruthy();
    for (const k of GENDERS) expect(en.domain.gender[k]).toBeTruthy();
    for (const k of ROLES) expect(en.domain.role[k]).toBeTruthy();
    for (const k of DURATIONS) expect(en.domain.duration[k]).toBeTruthy();
    for (const k of SEVERITIES) expect(en.domain.severity[k]).toBeTruthy();
  });
});

// ---- every t('…') / hi('…') key used in the source exists ----

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = path.join(dir, f);
    if (statSync(p).isDirectory()) return f === 'dev' ? [] : sources(p);
    return /\.tsx?$/.test(f) && !f.endsWith('.test.ts') ? [p] : [];
  });
}

function has(obj: unknown, key: string): boolean {
  // i18next plurals: `patient.ahead` is stored as ahead_one / ahead_other (+ _zero).
  return hasExact(obj, key) || hasExact(obj, `${key}_other`);
}

function hasExact(obj: unknown, key: string): boolean {
  let cur: unknown = obj;
  for (const part of key.split('.')) {
    if (cur === null || typeof cur !== 'object' || !(part in cur)) return false;
    cur = (cur as Record<string, unknown>)[part];
  }
  return true;
}

const files = sources(path.resolve(import.meta.dirname, '..'));

describe('i18n keys used in the UI exist', () => {
  it.each([
    ['t', en],
    ['hi', hi],
  ] as const)('%s(…) keys', (fn, dict) => {
    const missing: string[] = [];
    let count = 0;
    for (const f of files) {
      const src = readFileSync(f, 'utf8');
      for (const m of src.matchAll(new RegExp(`\\b${fn}\\(\\s*'([a-zA-Z0-9_.]+)'`, 'g'))) {
        count++;
        if (!has(dict, m[1]!)) missing.push(`${path.basename(f)}: ${m[1]}`);
      }
      // Template keys: the static prefix must be an object in the dictionary.
      for (const m of src.matchAll(new RegExp(`\\b${fn}\\(\\s*\`([a-zA-Z0-9_.]+)\\.\\$\\{`, 'g'))) {
        count++;
        if (!has(dict, m[1]!)) missing.push(`${path.basename(f)}: ${m[1]}.*`);
      }
    }
    expect(count).toBeGreaterThan(fn === 't' ? 100 : 5);
    expect(missing).toEqual([]);
  });

  it('staff-facing English has no exclamation marks (arogya-ui §1)', () => {
    expect(JSON.stringify(en)).not.toContain('!');
  });

  it('patient-facing Hindi calls the registration counter "पंजीकरण (पर्ची) काउंटर"', () => {
    const text = JSON.stringify(hi);
    expect(text).toContain('पंजीकरण (पर्ची) काउंटर');
    expect(text).not.toMatch(/पंजीकरण काउंटर/);
    const rooms = server('seed/data/rooms.ts');
    expect(rooms).toContain("nameHi: 'पंजीकरण (पर्ची) काउंटर'");
  });
});
