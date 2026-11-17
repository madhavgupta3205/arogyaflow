// §12.3 slip helpers (pure). The band and symptoms are never printed; the lane label
// follows §13 F1/F2: only a staff-confirmed URGENT patient is in "Urgent care".
import type { Band, Lane } from './domain';

export type SlipLaneLabel = 'URGENT_CARE' | 'GENERAL' | 'REPORTS_REVIEW';

export function slipLaneLabel(lane: Lane, band: Band | null | undefined): SlipLaneLabel {
  if (lane === 'REVIEW') return 'REPORTS_REVIEW';
  return band === 'URGENT' ? 'URGENT_CARE' : 'GENERAL';
}

export type WaitEstimate =
  | { kind: 'NEXT' }
  | { kind: 'PAUSED' }
  | { kind: 'RANGE'; estimate: number; min: number; max: number };

/** Full patient link for the QR (§12.2): `{origin}/p/{publicId}`. */
export function patientUrl(origin: string, patientPath: string): string {
  return origin.replace(/\/+$/, '') + (patientPath.startsWith('/') ? '' : '/') + patientPath;
}
