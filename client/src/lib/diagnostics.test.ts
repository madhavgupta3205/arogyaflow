// Diagnostics Desk pure logic (PRD §9.4, §9.5, E23; Prompt 8).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { CatalogueTest, WorklistItem } from '@/api/types';
import {
  ALLOWED_KINDS,
  MAX_FILE_BYTES,
  MAX_FILES,
  checkFiles,
  detectFileKind,
  filterWorklist,
  formatFileSize,
  normalizeToken,
  tabCounts,
  testOptions,
  worklistEmptyKey,
} from './diagnostics';
import { diagnosticsRooms, keysForEvent, qk } from './socket-invalidation';

const bytes = (...b: number[]) => new Uint8Array(b);
const PDF = bytes(0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34);
const PNG = bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);
const JPG = bytes(0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0);
const DOCX = bytes(0x50, 0x4b, 0x03, 0x04, 0, 0, 0, 0); // zip

describe('detectFileKind (magic bytes, like the server)', () => {
  it('knows PDF, PNG and JPG', () => {
    expect(detectFileKind(PDF)).toBe('pdf');
    expect(detectFileKind(PNG)).toBe('png');
    expect(detectFileKind(JPG)).toBe('jpg');
  });
  it('rejects anything else, short or empty files included', () => {
    expect(detectFileKind(DOCX)).toBeNull();
    expect(detectFileKind(bytes(0x25, 0x50))).toBeNull();
    expect(detectFileKind(bytes())).toBeNull();
  });
  it('uses the same limits as the server', () => {
    const src = readFileSync(
      path.resolve(import.meta.dirname, '../../../server/src/services/tests/files.ts'),
      'utf8',
    );
    expect(src).toContain(`MAX_FILES = ${MAX_FILES};`);
    expect(src).toContain('MAX_FILE_BYTES = 10 * 1024 * 1024;');
    expect(MAX_FILE_BYTES).toBe(10 * 1024 * 1024);
    expect(src).toContain(`LAB: [${ALLOWED_KINDS.LAB.map((k) => `'${k}'`).join(', ')}]`);
    expect(src).toContain(
      `RADIOLOGY: [${ALLOWED_KINDS.RADIOLOGY.map((k) => `'${k}'`).join(', ')}]`,
    );
  });
});

describe('checkFiles (§9.5, E23)', () => {
  const f = (name: string, kind: 'pdf' | 'png' | 'jpg' | null, size = 1000) => ({
    name,
    kind,
    size,
  });

  it('lab takes PDF, JPG and PNG', () => {
    const r = checkFiles([f('a.pdf', 'pdf'), f('b.jpg', 'jpg'), f('c.png', 'png')], 'LAB');
    expect(r.accepted.map((x) => x.name)).toEqual(['a.pdf', 'b.jpg', 'c.png']);
    expect(r.rejected).toEqual([]);
  });
  it('radiology takes images only', () => {
    const r = checkFiles([f('x.pdf', 'pdf'), f('x.png', 'png')], 'RADIOLOGY');
    expect(r.accepted.map((x) => x.name)).toEqual(['x.png']);
    expect(r.rejected).toEqual([{ file: f('x.pdf', 'pdf'), problem: 'WRONG_TYPE' }]);
  });
  it('rejects an unknown type and a file over 10 MB, each with its own problem', () => {
    const r = checkFiles(
      [f('report.docx', null), f('big.png', 'png', MAX_FILE_BYTES + 1), f('ok.png', 'png')],
      'LAB',
    );
    expect(r.rejected.map((x) => [x.file.name, x.problem])).toEqual([
      ['report.docx', 'WRONG_TYPE'],
      ['big.png', 'TOO_LARGE'],
    ]);
    expect(r.accepted.map((x) => x.name)).toEqual(['ok.png']);
  });
  it('exactly 10 MB is allowed', () => {
    expect(checkFiles([f('edge.png', 'png', MAX_FILE_BYTES)], 'LAB').accepted).toHaveLength(1);
  });
  it('never goes past 5 files, counting the ones already picked', () => {
    const six = Array.from({ length: 6 }, (_, i) => f(`${i}.png`, 'png'));
    const r = checkFiles(six, 'LAB');
    expect(r.accepted).toHaveLength(5);
    expect(r.rejected.map((x) => [x.file.name, x.problem])).toEqual([['5.png', 'TOO_MANY']]);
    const more = checkFiles([f('a.png', 'png'), f('b.png', 'png')], 'LAB', 4);
    expect(more.accepted.map((x) => x.name)).toEqual(['a.png']);
    expect(more.rejected[0]?.problem).toBe('TOO_MANY');
  });
});

const item = (o: Partial<WorklistItem>): WorklistItem => ({
  orderId: 'o',
  visitId: 'v',
  token: 'O-001',
  band: 'ROUTINE',
  patient: { name: 'A', age: 40, gender: 'F' },
  testKey: 'CBC',
  testName: 'Complete Blood Count',
  category: 'LAB',
  locationCode: 'L-1',
  note: null,
  orderedBy: 'Dr X',
  orderedAt: '2026-11-19T04:30:00Z',
  waitingMinutes: 0,
  ...o,
});

describe('worklist tabs, filter and search (§9.4, §11.4)', () => {
  const items = [
    item({ orderId: '1', token: 'O-012', band: 'URGENT', testKey: 'CBC' }),
    item({ orderId: '2', token: 'O-012', band: 'URGENT', testKey: 'XRAY', category: 'RADIOLOGY' }),
    item({ orderId: '3', token: 'M-004', band: 'PRIORITY', testKey: 'SUGAR' }),
    item({ orderId: '4', token: 'O-003', band: 'ROUTINE', testKey: 'CBC' }),
  ];
  const ids = (xs: WorklistItem[]) => xs.map((x) => x.orderId);

  it('keeps the server order inside a tab', () => {
    expect(ids(filterWorklist(items, { category: 'LAB', testKey: null, query: '' }))).toEqual([
      '1',
      '3',
      '4',
    ]);
    expect(ids(filterWorklist(items, { category: 'RADIOLOGY', testKey: null, query: '' }))).toEqual(
      ['2'],
    );
  });
  it('filters by test type', () => {
    expect(ids(filterWorklist(items, { category: 'LAB', testKey: 'CBC', query: '' }))).toEqual([
      '1',
      '4',
    ]);
  });
  it('searches the token, ignoring case and the dash', () => {
    for (const q of ['O-012', 'o012', ' o-012 ', '012']) {
      expect(ids(filterWorklist(items, { category: 'LAB', testKey: null, query: q }))).toEqual([
        '1',
      ]);
    }
    expect(filterWorklist(items, { category: 'LAB', testKey: null, query: 'N-9' })).toEqual([]);
    expect(normalizeToken('o-012')).toBe('O012');
  });
  it('counts open orders per tab', () => {
    expect(tabCounts(items)).toEqual({ LAB: 3, RADIOLOGY: 1 });
    expect(tabCounts([])).toEqual({ LAB: 0, RADIOLOGY: 0 });
  });
  it('offers the test types of the tab', () => {
    const cat: CatalogueTest[] = [
      { key: 'CBC', name: 'Complete Blood Count', category: 'LAB', location: 'L-1' },
      { key: 'XRAY', name: 'X-ray', category: 'RADIOLOGY', location: 'R-1' },
    ];
    expect(testOptions('RADIOLOGY', cat).map((c) => c.key)).toEqual(['XRAY']);
    expect(testOptions('LAB', undefined)).toEqual([]);
  });
  it('picks the empty-state line', () => {
    expect(worklistEmptyKey({ category: 'LAB', testKey: null, query: '' }).key).toBe(
      'emptyCategory',
    );
    expect(worklistEmptyKey({ category: 'LAB', testKey: 'CBC', query: '' }).key).toBe('emptyTest');
    expect(worklistEmptyKey({ category: 'LAB', testKey: 'CBC', query: 'O-1' }).key).toBe(
      'emptySearch',
    );
  });
  it('formats file sizes', () => {
    expect(formatFileSize(10)).toBe('1 KB');
    expect(formatFileSize(840 * 1024)).toBe('840 KB');
    expect(formatFileSize(1.25 * 1024 * 1024)).toBe('1.3 MB');
  });
});

describe('§15 diagnostics room', () => {
  it('joins only the diagnostics room', () => {
    expect(diagnosticsRooms()).toEqual(['diagnostics']);
  });
  it('tests:changed refetches the worklist and the completed list', () => {
    expect(keysForEvent('tests:changed', { visitId: 'v' })).toContainEqual(qk.diagnostics);
    expect(keysForEvent('visit:changed', { publicId: 'p' })).not.toContainEqual(qk.diagnostics);
    expect(qk.worklist.slice(0, 1)).toEqual(qk.diagnostics);
    expect(qk.completedToday('LAB').slice(0, 1)).toEqual(qk.diagnostics);
  });
});

describe('waiting and ordered time', () => {
  it('reads minutes, hours or days', async () => {
    const { waitingParts } = await import('./diagnostics');
    expect(waitingParts(0)).toEqual({ key: 'minutes', values: { m: 0 } });
    expect(waitingParts(59)).toEqual({ key: 'minutes', values: { m: 59 } });
    expect(waitingParts(60)).toEqual({ key: 'hours', values: { h: 1, m: 0 } });
    expect(waitingParts(192)).toEqual({ key: 'hours', values: { h: 3, m: 12 } });
    expect(waitingParts(4880)).toEqual({ key: 'days', values: { d: 3, h: 9 } });
    expect(waitingParts(-5)).toEqual({ key: 'minutes', values: { m: 0 } });
  });
  it('shows the date only for an order from an earlier IST day', async () => {
    const { formatOrderedAt } = await import('./diagnostics');
    const now = new Date('2026-11-19T06:00:00Z'); // 11:30 IST
    expect(formatOrderedAt('2026-11-19T04:46:00Z', now)).toBe('10:16');
    expect(formatOrderedAt('2026-11-18T19:00:00Z', now)).toBe('00:30'); // 19 Nov IST
    expect(formatOrderedAt('2026-11-16T04:46:00Z', now)).toBe('16 Nov, 10:16');
    expect(formatOrderedAt('bad', now)).toBe('–');
  });
});
