// §11.2b queue row helpers (pure).
import type { RowTag, VisitTag } from './domain';

/** Tags shown on a row: stored tags + Rejoined (rejoinCount > 0) + Capped (§7.2). */
export function rowTags(r: {
  tags: readonly VisitTag[];
  rejoinCount: number;
  capped?: boolean | undefined;
}): RowTag[] {
  const out: RowTag[] = [...r.tags];
  if (r.rejoinCount > 0 && !out.includes('REJOINED')) out.push('REJOINED');
  if (r.capped) out.push('CAPPED');
  return out;
}
