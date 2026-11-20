// Defaults for the Settings document: PRD §18 plus the §8A.12 summary keys.
// Code must read these via getSettings(), never hard-code them.
export const SETTINGS_DEFAULTS = {
  bandPoints: { URGENT: 60, PRIORITY: 30, ROUTINE: 0 },
  agingRate: 1.0,
  maxWaitMinutes: 90,
  reviewInterleave: 3,
  reviewReservationMinutes: 30,
  reviewValidityDays: 7,
  missedRejoinMinutes: 30,
  rejoinPosition: 2,
  maxRejoins: 1,
  followUpLookbackDays: 60,
  defaultConsultMinutes: { NEW: 5, REVIEW: 2 },
  almostTurnThreshold: 3,
  opdOpenTime: '09:00',
  opdCloseTime: '16:00',
  registrationCloseTime: '13:00',
  llmModel: 'llama3.2:3b', // best LLM red-flag recall, then pipeline symptoms (eval/triage_eval/results/REPORT.md)
  llmTimeoutMs: 6000,
  fusionServiceUrl: 'http://localhost:8001',
  fusionTimeoutMs: 60000,
  ttsOrder: ['hi', 'en'],
  // §8A.12
  summaryEnabled: true,
  summaryPrefetchOnCall: true,
  summaryMaxVisits: 10,
  summaryLookbackDays: 365,
  summaryTimeoutMs: 25000,
  summaryMaxConcurrent: 1,
  summaryFieldCharLimit: 600,
} as const;
