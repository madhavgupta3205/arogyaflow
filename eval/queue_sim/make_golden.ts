/**
 * Golden fixtures for the queue simulator (PRD §25.1): random waiting-patient sets run through the
 * REAL server queue functions (§7.2 New lane order, §7.3 review order + reservation, §7.5
 * chooseNext). tests/test_golden.py asserts that eval/queue_sim/ordering.py gives identical
 * results, which shows the simulator follows the system's rules.
 *
 * Imports each pure module directly (not services/queue/index.ts, which pulls in mongoose).
 * Times are integer milliseconds, so both languages do the same float arithmetic.
 * Rejoin insertion (§7.4) is not covered: the simulation has no missed calls.
 *
 * Run: npm run eval:queue (or tsx this file). Writes eval/queue_sim/golden.ndjson.
 */
import { writeFileSync } from 'node:fs';
import { SETTINGS_DEFAULTS as D } from '../../server/src/config/settingsDefaults.js';
import type { Band, DoctorStatus } from '../../server/src/models/enums.js';
import { chooseNext } from '../../server/src/services/queue/chooseNext.js';
import { computeNewLaneOrder } from '../../server/src/services/queue/newLane.js';
import {
  callableReviews,
  computeReviewLaneOrder,
} from '../../server/src/services/queue/reviewLane.js';
import { type QueueSettings, type QueueVisit } from '../../server/src/services/queue/types.js';

const MIN = 60_000;
const NOW = Date.UTC(2026, 10, 21, 6, 0, 0); // 11:30 IST
const BANDS: Band[] = ['URGENT', 'PRIORITY', 'ROUTINE'];
const DOCTORS = ['d1', 'd2', 'd3', 'd4'];

/** mulberry32: small seeded PRNG, so the fixtures are reproducible. */
function prng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rnd = prng(20261121);
const int = (lo: number, hi: number) => lo + Math.floor(rnd() * (hi - lo + 1));
const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length)]!;

const DEFAULT_SETTINGS: QueueSettings = {
  bandPoints: { ...D.bandPoints },
  agingRate: D.agingRate,
  maxWaitMinutes: D.maxWaitMinutes,
  rejoinPosition: D.rejoinPosition,
  reviewInterleave: D.reviewInterleave,
  defaultConsultMinutes: { ...D.defaultConsultMinutes },
};
/** Non-default values, so a port that hard-codes the §18 numbers fails. */
const OTHER_SETTINGS: QueueSettings[] = [
  {
    ...DEFAULT_SETTINGS,
    bandPoints: { URGENT: 45, PRIORITY: 20, ROUTINE: 0 },
    agingRate: 0.5,
    maxWaitMinutes: 60,
  },
  {
    ...DEFAULT_SETTINGS,
    bandPoints: { URGENT: 90, PRIORITY: 40, ROUTINE: 5 },
    agingRate: 2,
    maxWaitMinutes: 120,
  },
];

interface FixtureVisit {
  id: string;
  token: string | null;
  reviewToken: string | null;
  band: Band;
  arrivalMs: number;
  preferredDoctorId: string | null;
  reviewReservedUntilMs: number | null;
}
type Live = QueueVisit & { id: string };

function toLive(v: FixtureVisit): Live {
  return {
    id: v.id,
    token: v.token,
    reviewToken: v.reviewToken,
    band: v.band,
    arrivalAt: new Date(v.arrivalMs),
    preferredDoctorId: v.preferredDoctorId,
    reviewReservedUntil:
      v.reviewReservedUntilMs === null ? null : new Date(v.reviewReservedUntilMs),
  };
}

/** Wait times chosen to hit the edge cases: whole minutes (score ties), the cap boundary, equal arrivals. */
function waitMs(s: QueueSettings, prev: number[]): number {
  const r = rnd();
  if (r < 0.3) return int(0, 150) * MIN; // whole minutes: many exact score ties across bands
  if (r < 0.4) return s.maxWaitMinutes * MIN + pick([-1, 0, 0, 1]); // at / around the cap
  if (r < 0.5 && prev.length > 0) return pick(prev); // same arrival as someone else: token decides
  return int(0, 150 * MIN);
}

function newVisits(n: number, s: QueueSettings, prefix: string): FixtureVisit[] {
  const waits: number[] = [];
  const tokens = new Set<number>();
  const out: FixtureVisit[] = [];
  for (let i = 0; i < n; i++) {
    const w = waitMs(s, waits);
    waits.push(w);
    let t = int(1, 400);
    while (tokens.has(t)) t = int(1, 400);
    tokens.add(t);
    out.push({
      id: `${prefix}${i}`,
      token: rnd() < 0.03 ? null : `M-${String(t).padStart(3, '0')}`,
      reviewToken: null,
      band: pick(BANDS),
      arrivalMs: NOW - w,
      preferredDoctorId: null,
      reviewReservedUntilMs: null,
    });
  }
  return out;
}

function reviewVisits(n: number, reservationMinutes: number, prefix: string): FixtureVisit[] {
  const out: FixtureVisit[] = [];
  for (let i = 0; i < n; i++) {
    const arrivalMs = NOW - (rnd() < 0.3 ? int(0, 90) * MIN : int(0, 90 * MIN));
    const preferred = rnd() < 0.8 ? pick(DOCTORS) : null;
    out.push({
      id: `${prefix}${i}`,
      token: `M-${String(int(1, 400)).padStart(3, '0')}`,
      reviewToken: `MR-${String(i + 1 + int(0, 3)).padStart(3, '0')}`,
      band: pick(BANDS),
      arrivalMs,
      preferredDoctorId: preferred,
      reviewReservedUntilMs:
        preferred && rnd() < 0.85 ? arrivalMs + reservationMinutes * MIN : null,
    });
  }
  return out;
}

function randomRoster(): Record<string, DoctorStatus> {
  // d4 is left off the roster on purpose (not rostered = reservation released).
  const statuses: DoctorStatus[] = ['AVAILABLE', 'BUSY', 'BREAK', 'OFF_DUTY'];
  return { d1: pick(statuses), d2: pick(statuses), d3: pick(statuses) };
}

// 1. §7.2 New lane order.
const newLane = Array.from({ length: 300 }, (_, i) => {
  const settings = i % 5 === 4 ? OTHER_SETTINGS[i % 2]! : DEFAULT_SETTINGS;
  const n = i < 3 ? i : int(0, 40); // 0, 1, 2 patients first
  const visits = newVisits(n, settings, 'n');
  const order = computeNewLaneOrder(visits.map(toLive), new Date(NOW), settings);
  return {
    settings,
    nowMs: NOW,
    visits,
    expected: order.map((r) => ({
      id: r.visit.id,
      score: r.score,
      capped: r.capped,
      waitMinutes: r.waitMinutes,
    })),
  };
});

// 2. §7.3 review lane order + callable reviews for one doctor.
const reviewLane = Array.from({ length: 150 }, () => {
  const visits = reviewVisits(int(0, 15), D.reviewReservationMinutes, 'r');
  const roster = randomRoster();
  const doctorId = pick(DOCTORS.slice(0, 3));
  const live = visits.map(toLive);
  return {
    nowMs: NOW,
    doctorId,
    roster,
    visits,
    expectedOrder: computeReviewLaneOrder(live).map((v) => v.id),
    expectedCallable: callableReviews(
      live,
      doctorId,
      new Date(NOW),
      new Map(Object.entries(roster)),
    ).map((v) => v.id),
  };
});

// 3. §7.5 chooseNext on its own (interleave counter, E5, E6).
const choose = Array.from({ length: 200 }, () => {
  const reviews = Array.from({ length: int(0, 2) }, (_, i) => `r${i}`);
  const news = Array.from({ length: int(0, 2) }, (_, i) => `n${i}`);
  const newSinceReview = int(0, 5);
  const reviewInterleave = int(1, 4);
  const c = chooseNext({ reviews, news, newSinceReview, reviewInterleave });
  return {
    reviews,
    news,
    newSinceReview,
    reviewInterleave,
    expected: c ? { pick: c.pick, lane: c.lane, newSinceReview: c.newSinceReview } : null,
  };
});

// 4. Call sequences: doctors take turns calling from one shared snapshot, the clock moving on
//    between calls, so aging, the cap, reservation expiry and each doctor's own counter all
//    act together, as in the simulator's dispatch.
const sequences = Array.from({ length: 80 }, (_, i) => {
  const settings = i % 4 === 3 ? OTHER_SETTINGS[i % 2]! : DEFAULT_SETTINGS;
  const reviewInterleave = settings === DEFAULT_SETTINGS ? D.reviewInterleave : int(1, 4);
  const news = newVisits(int(0, 25), settings, 'n');
  const reviews = reviewVisits(int(0, 8), D.reviewReservationMinutes, 'r');
  const doctors = DOCTORS.slice(0, int(1, 3));
  const roster = Object.fromEntries(doctors.map((d) => [d, 'AVAILABLE' as DoctorStatus]));
  const stepMs = int(0, 6) * MIN + int(0, 59_999);
  const calls = int(1, 40);

  const counters: Record<string, number> = Object.fromEntries(doctors.map((d) => [d, int(0, 3)]));
  const startCounters = { ...counters };
  let waitingNew = news.map(toLive);
  let waitingReview = reviews.map(toLive);
  const picks: ({ doctorId: string; id: string; lane: string } | { doctorId: string; id: null })[] =
    [];
  for (let k = 0; k < calls; k++) {
    const now = new Date(NOW + k * stepMs);
    const doctorId = doctors[k % doctors.length]!;
    const ordered = computeNewLaneOrder(waitingNew, now, settings).map((r) => r.visit);
    const callable = callableReviews(waitingReview, doctorId, now, new Map(Object.entries(roster)));
    const c = chooseNext({
      reviews: callable,
      news: ordered,
      newSinceReview: counters[doctorId]!,
      reviewInterleave,
    });
    if (!c) {
      picks.push({ doctorId, id: null });
      continue;
    }
    counters[doctorId] = c.newSinceReview;
    picks.push({ doctorId, id: c.pick.id, lane: c.lane });
    waitingNew = waitingNew.filter((v) => v.id !== c.pick.id);
    waitingReview = waitingReview.filter((v) => v.id !== c.pick.id);
  }
  return {
    settings: { ...settings, reviewInterleave },
    startMs: NOW,
    stepMs,
    doctors,
    startCounters,
    roster,
    news,
    reviews,
    expected: picks,
  };
});

// One JSON object per line: a meta line, then one line per case (readable, diffable per case).
const lines = [
  JSON.stringify({
    kind: 'meta',
    generatedBy: 'eval/queue_sim/make_golden.ts (real server/src/services/queue functions)',
    defaults: {
      bandPoints: { ...D.bandPoints },
      agingRate: D.agingRate,
      maxWaitMinutes: D.maxWaitMinutes,
      reviewInterleave: D.reviewInterleave,
      reviewReservationMinutes: D.reviewReservationMinutes,
      defaultConsultMinutes: { ...D.defaultConsultMinutes },
    },
  }),
  ...newLane.map((c) => JSON.stringify({ kind: 'newLane', ...c })),
  ...reviewLane.map((c) => JSON.stringify({ kind: 'reviewLane', ...c })),
  ...choose.map((c) => JSON.stringify({ kind: 'choose', ...c })),
  ...sequences.map((c) => JSON.stringify({ kind: 'sequences', ...c })),
];
const out = new URL('./golden.ndjson', import.meta.url);
writeFileSync(out, lines.join('\n') + '\n');
console.log(
  `Wrote ${out.pathname}: ${newLane.length} new-lane sets, ${reviewLane.length} review sets, ` +
    `${choose.length} chooseNext cases, ${sequences.length} call sequences`,
);
