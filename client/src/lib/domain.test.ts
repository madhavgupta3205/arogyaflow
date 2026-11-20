import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  BAND_LABELS,
  BANDS,
  DOCTOR_STATUSES,
  FUSION_STATUSES,
  LANE_LABELS,
  LANES,
  STATUS_TONES,
  statusMeta,
  TEST_ORDER_STATUSES,
  VISIT_STATUSES,
} from './domain';

const css = readFileSync(path.resolve(import.meta.dirname, '../index.css'), 'utf8');
const serverEnums = readFileSync(
  path.resolve(import.meta.dirname, '../../../server/src/models/enums.ts'),
  'utf8',
);

function serverList(name: string): string[] {
  const m = serverEnums.match(new RegExp(`export const ${name} = \\[([^\\]]*)\\]`));
  if (!m?.[1]) throw new Error(`${name} not found in server enums`);
  return [...m[1].matchAll(/'([A-Z_]+)'/g)].map((x) => x[1] as string);
}

describe('domain constants mirror the server enums', () => {
  it.each([
    ['BANDS', BANDS],
    ['LANES', LANES],
    ['VISIT_STATUSES', VISIT_STATUSES],
    ['TEST_ORDER_STATUSES', TEST_ORDER_STATUSES],
    ['DOCTOR_STATUSES', DOCTOR_STATUSES],
    ['FUSION_STATUSES', FUSION_STATUSES],
  ] as const)('%s', (name, values) => {
    expect([...values]).toEqual(serverList(name));
  });
});

describe('every value has a label and a tone', () => {
  it('bands and lanes have labels', () => {
    for (const b of BANDS) expect(BAND_LABELS[b]).toBeTruthy();
    for (const l of LANES) expect(LANE_LABELS[l]).toBeTruthy();
  });
  it.each([
    ['visit', VISIT_STATUSES],
    ['test', TEST_ORDER_STATUSES],
    ['doctor', DOCTOR_STATUSES],
    ['fusion', FUSION_STATUSES],
  ] as const)('%s statuses', (kind, values) => {
    for (const s of values) {
      const meta = statusMeta(kind, s);
      expect(meta?.label, s).toBeTruthy();
      expect(STATUS_TONES).toContain(meta?.tone);
    }
  });
  it('labels are sentence case without exclamation marks', () => {
    for (const kind of ['visit', 'test', 'doctor'] as const) {
      const values =
        kind === 'visit' ? VISIT_STATUSES : kind === 'test' ? TEST_ORDER_STATUSES : DOCTOR_STATUSES;
      for (const s of values) {
        const label = statusMeta(kind, s)?.label ?? '';
        expect(label).toMatch(/^[A-Z][a-z ]*$/);
      }
    }
  });
});

describe('every tone has its tokens in index.css', () => {
  it.each(STATUS_TONES)('%s', (tone) => {
    for (const part of ['bg', 'fg', 'border', 'dot']) {
      expect(css).toContain(`--color-status-${tone}-${part}:`);
    }
  });
  it('band and lane tokens exist', () => {
    for (const b of BANDS) {
      expect(css).toContain(`--color-band-${b.toLowerCase()}-bg:`);
      expect(css).toContain(`--color-band-${b.toLowerCase()}-fg:`);
    }
    for (const l of LANES) {
      expect(css).toContain(`--color-lane-${l.toLowerCase()}-bg:`);
      expect(css).toContain(`--color-lane-${l.toLowerCase()}-fg:`);
    }
  });
});
