import { SETTINGS_DEFAULTS as D } from '../../config/settingsDefaults.js';
import type { Band, Lane } from '../../models/enums.js';

/** The Settings fields the queue engine reads (PRD §18). Never hard-code these. */
export interface QueueSettings {
  bandPoints: Record<Band, number>;
  agingRate: number;
  maxWaitMinutes: number;
  rejoinPosition: number;
  reviewInterleave: number;
  defaultConsultMinutes: Record<Lane, number>;
}

/** Settings document as read by getSettings(); nested objects are typed as optional by Mongoose. */
export interface SettingsLike {
  bandPoints?: Partial<Record<Band, number | null>> | null;
  agingRate: number;
  maxWaitMinutes: number;
  rejoinPosition: number;
  reviewInterleave: number;
  defaultConsultMinutes?: Partial<Record<Lane, number | null>> | null;
}

/** Picks the queue fields from the Settings document (§18 defaults only if a nested key is missing). */
export function toQueueSettings(s: SettingsLike): QueueSettings {
  return {
    bandPoints: {
      URGENT: s.bandPoints?.URGENT ?? D.bandPoints.URGENT,
      PRIORITY: s.bandPoints?.PRIORITY ?? D.bandPoints.PRIORITY,
      ROUTINE: s.bandPoints?.ROUTINE ?? D.bandPoints.ROUTINE,
    },
    agingRate: s.agingRate,
    maxWaitMinutes: s.maxWaitMinutes,
    rejoinPosition: s.rejoinPosition,
    reviewInterleave: s.reviewInterleave,
    defaultConsultMinutes: {
      NEW: s.defaultConsultMinutes?.NEW ?? D.defaultConsultMinutes.NEW,
      REVIEW: s.defaultConsultMinutes?.REVIEW ?? D.defaultConsultMinutes.REVIEW,
    },
  };
}

/** Minimal visit shape the pure functions need. Lean Visit documents satisfy it. */
export interface QueueVisit {
  token?: string | null;
  reviewToken?: string | null;
  band: Band;
  arrivalAt: Date;
  /** Set on rejoin (§7.4): patients still to be called before this one. */
  rejoinPosition?: number | null;
  rejoinedAt?: Date | null;
  preferredDoctorId?: { toString(): string } | null;
  reviewReservedUntil?: Date | null;
}

export const MS_PER_MINUTE = 60_000;

/** `M-043` → 43, `NR-002` → 2. Missing/odd tokens sort last. */
export function tokenNumber(token: string | null | undefined): number {
  const m = token ? /-(\d+)$/.exec(token) : null;
  return m ? Number(m[1]) : Number.MAX_SAFE_INTEGER;
}

export function isRejoined(v: QueueVisit): boolean {
  return v.rejoinPosition !== null && v.rejoinPosition !== undefined;
}
