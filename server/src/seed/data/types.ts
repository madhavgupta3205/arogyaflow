import type { Band, DeptCode } from '../../models/enums.js';
import type { ChipKey, Duration, Severity } from '../../services/triage/types.js';
import type { TestKey } from './testCatalogue.js';

export type { Duration, Severity };

export interface NotesSpec {
  chiefComplaint: string;
  notes: string;
  advice: string;
}

export interface TestSpec {
  key: TestKey;
  note?: string;
  /** Technician result note; omit together with pending: true for an ORDERED test. */
  resultNote?: string;
  pending?: boolean;
}

/** One past consult. Outcome is derived: tests + review → reviewed; tests + expired → EXPIRED; pending test → TESTS_PENDING; referTo → REFERRED. */
export interface VisitSpec {
  dept: DeptCode;
  daysAgo: number;
  time: string; // IST 'HH:MM' arrival
  doctor?: string; // doctor name; otherwise picked from dept
  /** Final (staff-confirmed) band. Must equal the triage suggestion unless changeReason is set. */
  band: Band;
  /** Staff override reason (§8.9); set only on visits whose band differs from the suggestion. */
  changeReason?: string;
  chips: ChipKey[];
  freeText?: string;
  duration: Duration;
  severity: Severity;
  consult: NotesSpec;
  tests?: TestSpec[];
  review?: { daysAfter: number; time: string; notes: string; advice: string };
  expired?: boolean;
  /** Referral (T-referral, §7.6): new visit in target dept, same day, keeps arrivalAt. */
  referTo?: Omit<
    VisitSpec,
    | 'daysAgo'
    | 'time'
    | 'band'
    | 'changeReason'
    | 'chips'
    | 'freeText'
    | 'duration'
    | 'severity'
    | 'referTo'
  > & {
    band?: Band;
  };
}

export interface PatientSpec {
  name: string;
  age: number;
  gender: 'M' | 'F' | 'O';
  phone: string;
  visits: VisitSpec[]; // oldest first
}
