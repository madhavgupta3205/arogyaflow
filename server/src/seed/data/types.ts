import type { Band, DeptCode } from '../../models/enums.js';
import type { TestKey } from './testCatalogue.js';

// §8.2 values
export type Duration = '<1 day' | '1–3 days' | '4–7 days' | '>1 week';
export type Severity = 'Mild' | 'Moderate' | 'Severe';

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
  band: Band;
  chips: string[];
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
    'daysAgo' | 'time' | 'band' | 'chips' | 'freeText' | 'duration' | 'severity' | 'referTo'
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
