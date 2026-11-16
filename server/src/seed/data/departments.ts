import type { DeptCode } from '../../models/enums.js';

// PRD §5.1. Hindi names are our own translation (listed in PROGRESS.md for review).
export const DEPARTMENTS: { code: DeptCode; name: string; nameHi: string }[] = [
  { code: 'M', name: 'General Medicine', nameHi: 'सामान्य चिकित्सा' },
  { code: 'O', name: 'Orthopaedics', nameHi: 'अस्थि रोग' },
  { code: 'N', name: 'Neurology', nameHi: 'तंत्रिका रोग' },
];
