import type { DeptCode, Lane } from '../models/enums.js';

/** PRD §12.1: New `M-043`, Review `NR-002` (3 digits, zero-padded). */
export function formatToken(dept: DeptCode, lane: Lane, seq: number): string {
  return `${dept}${lane === 'REVIEW' ? 'R' : ''}-${String(seq).padStart(3, '0')}`;
}

export const NEW_TOKEN_RE = /^[MON]-\d{3}$/;
export const REVIEW_TOKEN_RE = /^[MON]R-\d{3}$/;

/** In-memory per-(date, dept, lane) sequence used while seeding; flushed to Counter docs. */
export class SeedTokenAllocator {
  readonly seqs = new Map<string, number>();

  next(date: string, dept: DeptCode, lane: Lane): string {
    const id = `${date}:${dept}:${lane}`;
    const seq = (this.seqs.get(id) ?? 0) + 1;
    this.seqs.set(id, seq);
    return formatToken(dept, lane, seq);
  }
}
