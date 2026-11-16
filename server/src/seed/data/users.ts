import type { Role } from '../../models/enums.js';

// PRD §24. Doctor users come from DOCTORS. Password for all: demo1234.
export const DEMO_PASSWORD = 'demo1234';

export const NON_DOCTOR_USERS: { email: string; role: Exclude<Role, 'DOCTOR'>; name: string }[] = [
  { email: 'staff1@arogya.demo', role: 'STAFF', name: 'Registration Staff 1' },
  { email: 'staff2@arogya.demo', role: 'STAFF', name: 'Registration Staff 2' },
  { email: 'tech1@arogya.demo', role: 'TECHNICIAN', name: 'Diagnostics Technician 1' },
];
