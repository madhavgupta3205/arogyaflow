// PRD §9.1 / §9.5 / E23 upload rules. Pure checks on the bytes, not the client's
// declared MIME type.
import { env } from '../../config/env.js';

export const MAX_FILES = 5;
export const MAX_FILE_BYTES = 10 * 1024 * 1024; // ≤ 10 MB each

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
