// Diagnostics Desk (PRD §9.4, §9.5, §11.4, E23). Pure helpers, tested in Node.
import type { CatalogueTest, TestCategory, WorklistItem } from '@/api/types';
import { formatClock, istDateKey } from './format';

export const TEST_CATEGORIES = ['LAB', 'RADIOLOGY'] as const satisfies readonly TestCategory[];

// §9.5 upload rules — the same numbers and checks as server/src/services/tests/files.ts.
export const MAX_FILES = 5;
export const MAX_FILE_BYTES = 10 * 1024 * 1024; // ≤ 10 MB each

export type FileKind = 'pdf' | 'png' | 'jpg';

/** §9.1 result types: LAB = PDF/JPG/PNG, RADIOLOGY = images (JPG/PNG). */
export const ALLOWED_KINDS: Record<TestCategory, readonly FileKind[]> = {
  LAB: ['pdf', 'jpg', 'png'],
  RADIOLOGY: ['jpg', 'png'],
};

/** The `accept` hint for the file picker (the real check is on the bytes). */
export const ACCEPT: Record<TestCategory, string> = {
  LAB: '.pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png',
  RADIOLOGY: '.jpg,.jpeg,.png,image/jpeg,image/png',
};

/** File type from its first bytes (magic numbers), like the server; null if none. */
export function detectFileKind(head: Uint8Array): FileKind | null {
  const starts = (sig: number[]) => sig.every((b, i) => head[i] === b);
  if (starts([0x25, 0x50, 0x44, 0x46, 0x2d])) return 'pdf'; // %PDF-
  if (starts([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'png';
  if (starts([0xff, 0xd8, 0xff])) return 'jpg';
  return null;
}

export interface FileCandidate {
  name: string;
  size: number;
  /** From `detectFileKind` on the first 8 bytes. */
  kind: FileKind | null;
}

export type FileProblem = 'TOO_LARGE' | 'WRONG_TYPE' | 'TOO_MANY';

/**
 * E23: split newly added files into accepted and rejected, given how many are already
 * picked. Size first, then type for the category, then the 1–5 limit.
 */
export function checkFiles<T extends FileCandidate>(
  incoming: readonly T[],
  category: TestCategory,
  alreadyPicked = 0,
): { accepted: T[]; rejected: { file: T; problem: FileProblem }[] } {
  const accepted: T[] = [];
  const rejected: { file: T; problem: FileProblem }[] = [];
  for (const file of incoming) {
    if (file.size > MAX_FILE_BYTES) rejected.push({ file, problem: 'TOO_LARGE' });
    else if (!file.kind || !ALLOWED_KINDS[category].includes(file.kind))
      rejected.push({ file, problem: 'WRONG_TYPE' });
    else if (alreadyPicked + accepted.length >= MAX_FILES)
      rejected.push({ file, problem: 'TOO_MANY' });
    else accepted.push(file);
  }
  return { accepted, rejected };
}

/** Token search: case-insensitive, ignoring the dash ("o-012", "O012" and "012" find O-012). */
export function normalizeToken(s: string): string {
  return s.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export interface WorklistFilter {
  category: TestCategory;
  testKey: string | null;
  query: string;
}

/** One tab of the worklist, keeping the server's §9.4 order. */
export function filterWorklist(items: readonly WorklistItem[], f: WorklistFilter): WorklistItem[] {
  const q = normalizeToken(f.query);
  return items.filter(
    (i) =>
      i.category === f.category &&
      (!f.testKey || i.testKey === f.testKey) &&
      (!q || normalizeToken(i.token).includes(q)),
  );
}

/** Open orders per tab (the tab labels). */
export function tabCounts(items: readonly WorklistItem[]): Record<TestCategory, number> {
  const counts: Record<TestCategory, number> = { LAB: 0, RADIOLOGY: 0 };
  for (const i of items) counts[i.category] += 1;
  return counts;
}

/** Test types offered by the filter for a tab, in catalogue order. */
export function testOptions(
  category: TestCategory,
  catalogue: readonly CatalogueTest[] | undefined,
): CatalogueTest[] {
  return (catalogue ?? []).filter((t) => t.category === category);
}

/** "1.2 MB" / "840 KB" for the picked-file list. */
export function formatFileSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/** Which empty-state line the worklist shows (i18n key + params, category in words). */
export function worklistEmptyKey(f: WorklistFilter): {
  key: 'emptySearch' | 'emptyTest' | 'emptyCategory';
  detailKey: 'emptySearchDetail' | 'emptyDetail';
} {
  if (f.query.trim()) return { key: 'emptySearch', detailKey: 'emptySearchDetail' };
  if (f.testKey) return { key: 'emptyTest', detailKey: 'emptyDetail' };
  return { key: 'emptyCategory', detailKey: 'emptyDetail' };
}

/**
 * Waiting time as an i18n key + values: "42 min", "3 h 12 min", "3 d 9 h" (an order can
 * wait days: TESTS_PENDING visits don't close at day end, §6.3).
 */
export function waitingParts(minutes: number): {
  key: 'minutes' | 'hours' | 'days';
  values: Record<string, number>;
} {
  const m = Math.max(0, Math.floor(minutes));
  if (m < 60) return { key: 'minutes', values: { m } };
  if (m < 24 * 60) return { key: 'hours', values: { h: Math.floor(m / 60), m: m % 60 } };
  return { key: 'days', values: { d: Math.floor(m / 1440), h: Math.floor((m % 1440) / 60) } };
}

const dayMonth = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  timeZone: 'Asia/Kolkata',
});

/** "10:42" for today (IST), "16 Nov, 10:42" for an earlier day. */
export function formatOrderedAt(orderedAt: string | Date, now: Date): string {
  const at = new Date(orderedAt);
  if (Number.isNaN(at.getTime())) return '–';
  return istDateKey(at) === istDateKey(now)
    ? formatClock(at)
    : `${dayMonth.format(at)}, ${formatClock(at)}`;
}
