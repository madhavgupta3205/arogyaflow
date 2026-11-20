// PRD §9.1 / §9.5 / E23 upload rules. Pure checks on the bytes, not the client's
// declared MIME type.
import { env } from '../../config/env.js';

export const MAX_FILES = 5;
export const MAX_FILE_BYTES = 10 * 1024 * 1024; // ≤ 10 MB each
/**
 * Largest image side accepted (E23). A small PNG/JPG can declare a huge canvas
 * (decompression bomb); the fusion service refuses the same limit before decoding
 * (fusion-service/app/preprocess.py MAX_SIDE).
 */
export const MAX_IMAGE_SIDE = 4096;

export type FileKind = 'pdf' | 'png' | 'jpg';
export const MIME: Record<FileKind, string> = {
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
};

/** §9.1 result types: LAB = PDF/JPG/PNG, RADIOLOGY = image (JPG/PNG). */
export const ALLOWED_KINDS = {
  LAB: ['pdf', 'jpg', 'png'],
  RADIOLOGY: ['jpg', 'png'],
} as const satisfies Record<'LAB' | 'RADIOLOGY', readonly FileKind[]>;

/** File type from magic bytes; null if not PDF / PNG / JPG. */
export function detectFileType(buf: Uint8Array): FileKind | null {
  const starts = (sig: number[]) => sig.every((b, i) => buf[i] === b);
  if (starts([0x25, 0x50, 0x44, 0x46, 0x2d])) return 'pdf'; // %PDF-
  if (starts([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'png';
  if (starts([0xff, 0xd8, 0xff])) return 'jpg';
  return null;
}

const be16 = (b: Uint8Array, i: number) => (b[i]! << 8) | b[i + 1]!;
const be32 = (b: Uint8Array, i: number) =>
  ((b[i]! << 24) >>> 0) + (b[i + 1]! << 16) + be16(b, i + 2);
// JPEG start-of-frame markers (carry the size); C4, C8 and CC are not frames.
const JPEG_SOF = new Set([
  0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf,
]);

/**
 * Width and height from a PNG (IHDR) or JPEG (SOF) header, without decoding the image.
 * null when the header can't be read. Pure.
 */
export function imageDimensions(
  buf: Uint8Array,
  kind: FileKind,
): { width: number; height: number } | null {
  if (kind === 'png') {
    const ihdr = buf.length >= 24 && String.fromCharCode(...buf.subarray(12, 16)) === 'IHDR';
    return ihdr ? { width: be32(buf, 16), height: be32(buf, 20) } : null;
  }
  if (kind !== 'jpg') return null;
  let i = 2;
  while (i + 4 <= buf.length) {
    if (buf[i] !== 0xff) return null;
    const marker = buf[i + 1]!;
    if (marker === 0xff) {
      i += 1; // fill byte
    } else if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) {
      i += 2; // no length
    } else if (marker === 0xd9 || marker === 0xda) {
      return null; // end / scan before any frame header
    } else {
      const length = be16(buf, i + 2);
      if (length < 2) return null;
      if (JPEG_SOF.has(marker)) {
        return i + 9 <= buf.length ? { width: be16(buf, i + 7), height: be16(buf, i + 5) } : null;
      }
      i += 2 + length;
    }
  }
  return null;
}

export interface UploadCandidate {
  originalname: string;
  size: number;
  buffer: Uint8Array;
}

export type UploadCheck =
  { ok: true; kinds: FileKind[] } | { ok: false; status: 400 | 413; code: string; message: string };

/** §9.5: 1–5 files, each ≤ 10 MB, of a type allowed for the test's category. Pure. */
export function validateUploads(
  files: readonly UploadCandidate[],
  category: 'LAB' | 'RADIOLOGY',
): UploadCheck {
  if (files.length === 0) {
    return { ok: false, status: 400, code: 'NO_FILES', message: 'Attach at least one result file' };
  }
  if (files.length > MAX_FILES) {
    return {
      ok: false,
      status: 400,
      code: 'TOO_MANY_FILES',
      message: `At most ${MAX_FILES} files`,
    };
  }
  const allowed: readonly FileKind[] = ALLOWED_KINDS[category];
  const kinds: FileKind[] = [];
  for (const f of files) {
    if (f.size > MAX_FILE_BYTES) {
      return {
        ok: false,
        status: 413,
        code: 'FILE_TOO_LARGE',
        message: `${f.originalname} is larger than 10 MB`,
      };
    }
    const kind = detectFileType(f.buffer);
    if (!kind || !allowed.includes(kind)) {
      const names = allowed.map((k) => k.toUpperCase()).join('/');
      return {
        ok: false,
        status: 400,
        code: 'FILE_TYPE_NOT_ALLOWED',
        message: `${f.originalname}: only ${names} files are accepted for ${category.toLowerCase()} tests`,
      };
    }
    // E23: refuse a huge declared canvas. An unreadable header is let through here; the
    // file is only ever shown by the browser or decoded by the fusion service, which
    // refuses headers it can't read.
    const dims = kind === 'pdf' ? null : imageDimensions(f.buffer, kind);
    if (dims && (dims.width > MAX_IMAGE_SIDE || dims.height > MAX_IMAGE_SIDE)) {
      return {
        ok: false,
        status: 400,
        code: 'IMAGE_TOO_LARGE',
        message: `${f.originalname} is ${dims.width}×${dims.height} pixels; images must be at most ${MAX_IMAGE_SIDE}×${MAX_IMAGE_SIDE}`,
      };
    }
    kinds.push(kind);
  }
  return { ok: true, kinds };
}

let uploadsDir = env.UPLOADS_DIR;
export function getUploadsDir(): string {
  return uploadsDir;
}
/** Tests only. */
export function setUploadsDir(dir: string): void {
  uploadsDir = dir;
}
