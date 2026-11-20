import { describe, expect, it } from 'vitest';
import { JPG, PDF, PNG, jpegDeclaring, pngDeclaring } from '../../test/apiFixtures.js';
import {
  MAX_FILE_BYTES,
  MAX_IMAGE_SIDE,
  detectFileType,
  imageDimensions,
  validateUploads,
} from './files.js';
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

describe('E23 image size from the header (decompression bomb)', () => {
  it('reads PNG and JPEG dimensions without decoding', () => {
    expect(imageDimensions(pngDeclaring(300, 200), 'png')).toEqual({ width: 300, height: 200 });
    expect(imageDimensions(pngDeclaring(20000, 20000), 'png')).toEqual({
      width: 20000,
      height: 20000,
    });
    expect(imageDimensions(jpegDeclaring(340, 120), 'jpg')).toEqual({ width: 340, height: 120 });
    // Headers that can't be read.
    expect(imageDimensions(PNG, 'png')).toBeNull();
    expect(imageDimensions(JPG, 'jpg')).toBeNull();
    expect(imageDimensions(PDF, 'pdf')).toBeNull();
  });

  it('a small PNG declaring 20000×20000 is refused at upload with a clear message', () => {
    const bomb = pngDeclaring(20000, 20000);
    expect(bomb.length).toBeLessThan(100);
    expect(validateUploads([f(bomb, bomb.length, 'scan.png')], 'RADIOLOGY')).toEqual({
      ok: false,
      status: 400,
      code: 'IMAGE_TOO_LARGE',
      message: 'scan.png is 20000×20000 pixels; images must be at most 4096×4096',
    });
  });

  it('one side over the limit is refused (JPEG and LAB too); exactly the limit is fine', () => {
    const wide = jpegDeclaring(MAX_IMAGE_SIDE + 1, 10);
    expect(validateUploads([f(wide)], 'RADIOLOGY')).toMatchObject({ code: 'IMAGE_TOO_LARGE' });
    expect(validateUploads([f(pngDeclaring(10, MAX_IMAGE_SIDE + 1))], 'LAB')).toMatchObject({
      code: 'IMAGE_TOO_LARGE',
    });
    expect(
      validateUploads([f(pngDeclaring(MAX_IMAGE_SIDE, MAX_IMAGE_SIDE))], 'RADIOLOGY'),
    ).toMatchObject({ ok: true });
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
