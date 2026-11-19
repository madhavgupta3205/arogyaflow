// Styleguide-only sample data. Not used by any feature screen.
import type { Band, Lane, VisitStatus } from '@/lib/domain';

export interface SampleRow {
  token: string;
  name: string;
  nameLang?: 'hi';
  age: number;
  sex: 'M' | 'F' | 'O';
  band: Band;
  lane: Lane;
  status: VisitStatus;
  arrivedAt: string;
  waitedMin: number;
}

// Times are IST (+05:30) so formatClock shows them as written.
export const SAMPLE_ROWS: SampleRow[] = [
  {
    token: 'M-003',
    name: 'Venkatasubramanian Raghunathan',
    age: 67,
    sex: 'M',
    band: 'URGENT',
    lane: 'NEW',
    status: 'CALLED',
    arrivedAt: '2026-11-17T09:12:00+05:30',
    waitedMin: 88,
  },
  {
    token: 'M-007',
    name: 'Kamla Devi',
    age: 72,
    sex: 'F',
    band: 'PRIORITY',
    lane: 'REVIEW',
    status: 'WAITING',
    arrivedAt: '2026-11-17T09:40:00+05:30',
    waitedMin: 60,
  },
  {
    token: 'M-012',
    name: 'सावित्री देवी',
    nameLang: 'hi',
    age: 58,
    sex: 'F',
    band: 'URGENT',
    lane: 'NEW',
    status: 'WAITING',
    arrivedAt: '2026-11-17T09:58:00+05:30',
    waitedMin: 42,
  },
  {
    token: 'M-015',
    name: 'Mohammed Abdul Rahman Siddiqui',
    age: 34,
    sex: 'M',
    band: 'ROUTINE',
    lane: 'NEW',
    status: 'MISSED',
    arrivedAt: '2026-11-17T10:05:00+05:30',
    waitedMin: 35,
  },
  {
    token: 'M-021',
    name: 'Harjit Singh',
    age: 45,
    sex: 'M',
    band: 'PRIORITY',
    lane: 'REVIEW',
    status: 'REPORTS_READY',
    arrivedAt: '2026-11-17T10:31:00+05:30',
    waitedMin: 9,
  },
  {
    token: 'M-024',
    name: 'Anjali Ramachandran-Iyer',
    age: 8,
    sex: 'F',
    band: 'ROUTINE',
    lane: 'NEW',
    status: 'IN_CONSULT',
    arrivedAt: '2026-11-17T10:42:00+05:30',
    waitedMin: 0,
  },
];

// Approved Hindi strings (PROGRESS.md "Hindi names" and "Hindi chip labels").
export const HINDI_SAMPLES = {
  depts: [
    { code: 'M', en: 'General Medicine', hi: 'सामान्य चिकित्सा' },
    { code: 'O', en: 'Orthopaedics', hi: 'अस्थि रोग' },
    { code: 'N', en: 'Neurology', hi: 'न्यूरोलॉजी' },
  ],
  room101: 'कमरा 101',
  chips: [
    { en: 'Breathlessness', hi: 'साँस फूलना' },
    { en: 'Chest pain', hi: 'सीने में दर्द' },
    { en: 'Weakness on one side', hi: 'एक तरफ़ कमज़ोरी' },
  ],
} as const;

export const STAFF_SECTION = { id: 'staff-parts', label: 'Staff Desk parts' } as const;
export const DOCTOR_SECTION = { id: 'doctor-parts', label: 'Doctor View parts' } as const;
export const DIAGNOSTICS_SECTION = { id: 'diagnostics-parts', label: 'Diagnostics parts' } as const;
