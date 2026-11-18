// Fixture data for the public pages: the styleguide and the screenshot run
// (e2e/public-shots.spec.ts) serve these instead of live data, so every status,
// outcome and TV state can be shown deterministically. Never used by the real pages.
import type { PublicPlace, PublicVisitCard, TvBoard, TvColumn } from '@/api/types';

const ROOM_102: PublicPlace = {
  code: '102',
  name: 'Room 102',
  nameHi: 'कमरा 102',
  floor: 'Ground',
};
const LAB: PublicPlace = {
  code: 'L-1',
  name: 'Sample Collection Lab',
  nameHi: 'नमूना संग्रह प्रयोगशाला',
  floor: 'Ground',
};
const CT_MRI: PublicPlace = {
  code: 'R-2',
  name: 'Radiology – CT/MRI',
  nameHi: 'रेडियोलॉजी – सीटी/एमआरआई',
  floor: 'First',
};

const min = (now: Date, m: number) => new Date(now.getTime() + m * 60_000).toISOString();

export type PatientFixture =
  | 'waiting'
  | 'waiting-almost'
  | 'waiting-paused'
  | 'review-waiting'
  | 'called'
  | 'in-consult'
  | 'missed'
  | 'tests-pending'
  | 'reports-ready'
  | 'done-treated'
  | 'done-emergency'
  | 'done-no-show'
  | 'done-expired'
  | 'done-day-end';

export const PATIENT_FIXTURES: PatientFixture[] = [
  'waiting',
  'waiting-almost',
  'waiting-paused',
  'review-waiting',
  'called',
  'in-consult',
  'missed',
  'tests-pending',
  'reports-ready',
  'done-treated',
  'done-emergency',
  'done-no-show',
  'done-expired',
  'done-day-end',
];

export function patientFixture(name: PatientFixture, now: Date): PublicVisitCard {
  const base: PublicVisitCard = {
    publicId:
      'Fx' +
      name
        .replace(/[^a-z]/g, '')
        .slice(0, 8)
        .padEnd(8, 'x'),
    token: 'M-043',
    dept: { code: 'M', name: 'General Medicine', nameHi: 'सामान्य चिकित्सा' },
    lane: 'NEW',
    publicLane: 'GENERAL',
    status: 'WAITING',
    outcome: null,
    ahead: 6,
    almostTurn: false,
    estimate: { kind: 'RANGE', estimate: 30, min: 25, max: 40 },
    room: null,
    doctorName: null,
    tests: [],
    timeline: [{ event: 'REGISTERED', at: min(now, -35) }],
    reviewValidUntil: null,
    maxWaitMinutes: 90,
    rejoinUntil: null,
    advice: null,
  };
  const called = [
    { event: 'REGISTERED' as const, at: min(now, -52) },
    { event: 'CALLED' as const, at: min(now, -1) },
  ];
  const consulted = [
    { event: 'REGISTERED' as const, at: min(now, -90) },
    { event: 'CALLED' as const, at: min(now, -60) },
    { event: 'CONSULT_STARTED' as const, at: min(now, -58) },
  ];
  const tests: PublicVisitCard['tests'] = [
    { testKey: 'CBC', name: 'Complete Blood Count', status: 'COMPLETED', location: LAB },
    { testKey: 'SUGAR', name: 'Blood Sugar', status: 'ORDERED', location: LAB },
    { testKey: 'CT', name: 'CT Scan', status: 'ORDERED', location: CT_MRI },
  ];
  switch (name) {
    case 'waiting':
      return base;
    case 'waiting-almost':
      return {
        ...base,
        ahead: 2,
        almostTurn: true,
        estimate: { kind: 'RANGE', estimate: 8, min: 5, max: 10 },
      };
    case 'waiting-paused':
      return { ...base, publicLane: 'URGENT_CARE', ahead: 0, estimate: { kind: 'PAUSED' } };
    case 'review-waiting':
      return {
        ...base,
        token: 'MR-002',
        lane: 'REVIEW',
        publicLane: 'REPORTS_REVIEW',
        ahead: 0,
        almostTurn: true,
        estimate: { kind: 'NEXT' },
        tests: tests.map((t) => ({ ...t, status: 'COMPLETED' })),
        timeline: [
          { event: 'TESTS_ORDERED', at: min(now, -140) },
          { event: 'TEST_DONE', at: min(now, -100), testKey: 'CBC' },
          { event: 'TEST_DONE', at: min(now, -60), testKey: 'CT' },
          { event: 'CHECKED_IN', at: min(now, -10) },
        ],
      };
    case 'called':
      return {
        ...base,
        status: 'CALLED',
        ahead: null,
        estimate: null,
        room: ROOM_102,
        doctorName: 'Dr. Kaur',
        timeline: called,
      };
    case 'in-consult':
      return {
        ...base,
        status: 'IN_CONSULT',
        ahead: null,
        estimate: null,
        room: ROOM_102,
        doctorName: 'Dr. Harpreet Kaur',
        timeline: [...called, { event: 'CONSULT_STARTED', at: min(now, 0) }],
      };
    case 'missed':
      return {
        ...base,
        status: 'MISSED',
        ahead: null,
        estimate: null,
        rejoinUntil: min(now, 24.5),
        timeline: [...called, { event: 'MISSED', at: min(now, -5.5) }],
      };
    case 'tests-pending':
      return {
        ...base,
        status: 'TESTS_PENDING',
        ahead: null,
        estimate: null,
        tests,
        timeline: [
          ...consulted,
          { event: 'TESTS_ORDERED', at: min(now, -50) },
          { event: 'TEST_DONE', at: min(now, -20), testKey: 'CBC' },
        ],
      };
    case 'reports-ready':
      return {
        ...base,
        status: 'REPORTS_READY',
        ahead: null,
        estimate: null,
        tests: tests.map((t) => ({ ...t, status: 'COMPLETED' })),
        reviewValidUntil: min(now, 7 * 24 * 60),
        timeline: [
          ...consulted,
          { event: 'TESTS_ORDERED', at: min(now, -50) },
          { event: 'TEST_DONE', at: min(now, -20), testKey: 'CBC' },
          { event: 'TEST_DONE', at: min(now, -5), testKey: 'CT' },
        ],
      };
    case 'done-treated':
      return {
        ...base,
        status: 'COMPLETED',
        outcome: 'TREATED',
        ahead: null,
        estimate: null,
        advice:
          'Paracetamol 500 mg twice a day for 3 days. Drink plenty of water. Come back if the fever lasts more than 3 days.',
        timeline: [...consulted, { event: 'COMPLETED', at: min(now, -45) }],
      };
    case 'done-emergency':
      return {
        ...base,
        status: 'COMPLETED',
        outcome: 'EMERGENCY',
        ahead: null,
        estimate: null,
        publicLane: 'URGENT_CARE',
        timeline: [
          { event: 'REGISTERED', at: min(now, -20) },
          { event: 'COMPLETED', at: min(now, -18) },
        ],
      };
    case 'done-no-show':
      return {
        ...base,
        status: 'COMPLETED',
        outcome: 'NO_SHOW',
        ahead: null,
        estimate: null,
        timeline: [
          ...called,
          { event: 'MISSED', at: min(now, -40) },
          { event: 'COMPLETED', at: min(now, -5) },
        ],
      };
    case 'done-expired':
      return {
        ...base,
        status: 'COMPLETED',
        outcome: 'EXPIRED',
        ahead: null,
        estimate: null,
        tests: tests.map((t) => ({ ...t, status: 'COMPLETED' })),
        timeline: [
          ...consulted,
          { event: 'TESTS_ORDERED', at: min(now, -50) },
          { event: 'COMPLETED', at: min(now, -5) },
        ],
      };
    case 'done-day-end':
      return {
        ...base,
        status: 'COMPLETED',
        outcome: 'NOT_SEEN_DAY_END',
        ahead: null,
        estimate: null,
        timeline: [
          { event: 'REGISTERED', at: min(now, -240) },
          { event: 'COMPLETED', at: min(now, -1) },
        ],
      };
  }
}

// ---- TV ----

export type TvFixture = 'busy' | 'break' | 'empty';

const seq = (prefix: string, from: number, n: number) =>
  Array.from({ length: n }, (_, i) => `${prefix}-${String(from + i).padStart(3, '0')}`);

const DEPTS = {
  M: { name: 'General Medicine', nameHi: 'सामान्य चिकित्सा' },
  O: { name: 'Orthopaedics', nameHi: 'अस्थि रोग' },
  N: { name: 'Neurology', nameHi: 'न्यूरोलॉजी' },
} as const;

function column(dept: 'M' | 'O' | 'N', room: string, now: Date, busy: boolean): TvColumn {
  return {
    dept,
    ...DEPTS[dept],
    lastCalls: busy
      ? [
          {
            token: `${dept}-043`,
            lane: 'NEW',
            roomCode: room,
            roomName: `Room ${room}`,
            roomNameHi: `कमरा ${room}`,
            calledAt: min(now, -0.05),
          },
          {
            token: `${dept}R-002`,
            lane: 'REVIEW',
            roomCode: room,
            roomName: `Room ${room}`,
            roomNameHi: `कमरा ${room}`,
            calledAt: min(now, -4),
          },
          {
            token: `${dept}-041`,
            lane: 'NEW',
            roomCode: room,
            roomName: `Room ${room}`,
            roomNameHi: `कमरा ${room}`,
            calledAt: min(now, -9),
          },
        ]
      : [],
    nextUrgent: busy ? seq(dept, 60, dept === 'M' ? 8 : 3) : [],
    nextGeneral: busy ? seq(dept, 44, 8) : [],
    nextReview: busy ? seq(`${dept}R`, 3, dept === 'N' ? 8 : 4) : [],
    onBreak: false,
  };
}

export function tvFixture(name: TvFixture, now: Date): TvBoard {
  const settings = { maxWaitMinutes: 90, reviewInterleave: 3, ttsOrder: ['hi', 'en'] };
  if (name === 'empty') {
    return {
      depts: [
        column('M', '101', now, false),
        column('O', '201', now, false),
        column('N', '301', now, false),
      ],
      settings,
    };
  }
  const depts = [
    column('M', '102', now, true),
    column('O', '201', now, true),
    column('N', '301', now, true),
  ];
  if (name === 'break') {
    depts[1] = {
      ...depts[1]!,
      onBreak: true,
      lastCalls: depts[1]!.lastCalls.map((c) => ({ ...c, calledAt: min(now, -20) })),
    };
    depts[2] = { ...depts[2]!, onBreak: true, lastCalls: [] };
  }
  return { depts, settings };
}
