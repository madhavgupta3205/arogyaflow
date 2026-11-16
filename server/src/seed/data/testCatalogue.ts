// PRD §9.1 test catalogue.
export const TEST_CATALOGUE = {
  CBC: { name: 'Complete Blood Count', category: 'LAB', location: 'L-1' },
  SUGAR: { name: 'Blood Sugar', category: 'LAB', location: 'L-1' },
  KFT: { name: 'Kidney Function Test', category: 'LAB', location: 'L-1' },
  LFT: { name: 'Liver Function Test', category: 'LAB', location: 'L-1' },
  URINE: { name: 'Urine Routine', category: 'LAB', location: 'L-1' },
  XRAY: { name: 'X-ray', category: 'RADIOLOGY', location: 'R-1' },
  CT: { name: 'CT Scan', category: 'RADIOLOGY', location: 'R-2' },
  MRI: { name: 'MRI (brain)', category: 'RADIOLOGY', location: 'R-2' },
  PET: { name: 'PET (brain)', category: 'RADIOLOGY', location: 'R-3' },
} as const;

export type TestKey = keyof typeof TEST_CATALOGUE;
