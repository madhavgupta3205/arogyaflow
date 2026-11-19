import type { useStaffT } from '@/i18n/use-staff-t';
import { waitingParts } from '@/lib/diagnostics';

/** "42 min" / "3 h 12 min" / "3 d 9 h" (keys `diagnostics.wait.*`). */
export function waitingText(t: ReturnType<typeof useStaffT>, minutes: number): string {
  const p = waitingParts(minutes);
  return t(`diagnostics.wait.${p.key}`, p.values);
}
