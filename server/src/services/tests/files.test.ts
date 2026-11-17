import { describe, expect, it } from 'vitest';
import { JPG, PDF, PNG } from '../../test/apiFixtures.js';
import { MAX_FILE_BYTES, detectFileType, validateUploads } from './files.js';
import { compareWorklist } from './worklist.js';

const f = (buffer: Buffer, size = buffer.length, originalname = 'r') => ({
  buffer,
  size,
  originalname,
});

describe('§9.5 upload checks (pure)', () => {
  it('detects PDF, PNG and JPG from magic bytes only', () => {
    expect(detectFileType(PDF)).toBe('pdf');
    expect(detectFileType(PNG)).toBe('png');
    expect(detectFileType(JPG)).toBe('jpg');
    expect(detectFileType(Buffer.from('GIF89a'))).toBeNull();
    expect(detectFileType(Buffer.from('<html>'))).toBeNull();
    expect(detectFileType(Buffer.alloc(0))).toBeNull();
  });

  it('LAB takes PDF/JPG/PNG; RADIOLOGY images only (§9.1)', () => {
    expect(validateUploads([f(PDF), f(PNG), f(JPG)], 'LAB')).toEqual({
      ok: true,
      kinds: ['pdf', 'png', 'jpg'],
    });
    expect(validateUploads([f(PNG), f(JPG)], 'RADIOLOGY')).toMatchObject({ ok: true });
    expect(validateUploads([f(PDF)], 'RADIOLOGY')).toMatchObject({
      ok: false,
      code: 'FILE_TYPE_NOT_ALLOWED',
    });
    expect(validateUploads([f(Buffer.from('MZ'))], 'LAB')).toMatchObject({
      ok: false,
      status: 400,
    });
  });

  it('1–5 files, each ≤ 10 MB (E23)', () => {
    expect(validateUploads([], 'LAB')).toMatchObject({ ok: false, code: 'NO_FILES' });
    expect(validateUploads(Array(6).fill(f(PDF)), 'LAB')).toMatchObject({
      ok: false,
      code: 'TOO_MANY_FILES',
    });
    expect(validateUploads(Array(5).fill(f(PDF)), 'LAB')).toMatchObject({ ok: true });
    expect(validateUploads([f(PDF, MAX_FILE_BYTES)], 'LAB')).toMatchObject({ ok: true });
    expect(validateUploads([f(PDF, MAX_FILE_BYTES + 1)], 'LAB')).toMatchObject({
      ok: false,
      status: 413,
    });
  });
});

describe('§9.4 worklist order (pure)', () => {
  it('band URGENT → PRIORITY → ROUTINE, then orderedAt oldest first', () => {
    const t = (m: number) => new Date(Date.UTC(2026, 10, 16, 5, m));
    const rows = [
      { id: 'a', band: 'ROUTINE' as const, orderedAt: t(1) },
      { id: 'b', band: 'URGENT' as const, orderedAt: t(9) },
      { id: 'c', band: 'PRIORITY' as const, orderedAt: t(5) },
      { id: 'd', band: 'URGENT' as const, orderedAt: t(3) },
      { id: 'e', band: 'PRIORITY' as const, orderedAt: t(2) },
    ];
    expect(rows.sort(compareWorklist).map((r) => r.id)).toEqual(['d', 'b', 'e', 'c', 'a']);
  });
});
