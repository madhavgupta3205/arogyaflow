// §17.9 GET /public/visit/:publicId — status-card data ONLY for the visit behind the
// link (§4.2 'ownLink'). The card is built from an explicit allow-list: never the
// patient's name/phone, band, triage, notes or any other visit.
import { Department } from '../../models/Department.js';
import { Doctor } from '../../models/Doctor.js';
import type { DeptCode, Lane, VisitOutcome, VisitStatus } from '../../models/enums.js';
import { Room } from '../../models/Room.js';
import { getSettings } from '../../models/Settings.js';
import { TestOrder } from '../../models/TestOrder.js';
import { Visit } from '../../models/Visit.js';
import { TEST_CATALOGUE } from '../../seed/data/testCatalogue.js';
import type { WaitEstimate } from '../queue/estimateWait.js';
import { getWaitEstimate, type LeanVisit } from '../queue/queries.js';

interface Place {
  code: string;
  name: string;
  nameHi: string;
  floor: string;
}
export type TimelineEvent =
  | 'REGISTERED'
  | 'CHECKED_IN'
  | 'CALLED'
  | 'CONSULT_STARTED'
  | 'MISSED'
  | 'TESTS_ORDERED'
  | 'TEST_DONE'
  | 'TEST_CANCELLED'
  | 'COMPLETED';

/** §13 F1 public lane name (same mapping as the slip): Urgent care / General / Reports review. */
export type PublicLane = 'URGENT_CARE' | 'GENERAL' | 'REPORTS_REVIEW';

export function publicLaneOf(lane: Lane, band: string | null | undefined): PublicLane {
  if (lane === 'REVIEW') return 'REPORTS_REVIEW';
  return band === 'URGENT' ? 'URGENT_CARE' : 'GENERAL';
}

export interface PublicVisitCard {
  publicId: string;
  token: string | null;
  dept: { code: DeptCode; name: string; nameHi: string };
  lane: Lane;
  /** §17 addition (Prompt 7). */
  publicLane: PublicLane;
  status: VisitStatus;
  outcome: VisitOutcome | null;
  ahead: number | null;
  /** §11.5 "Almost your turn": WAITING and `ahead ≤ almostTurnThreshold` (§18). */
  almostTurn: boolean;
  estimate: WaitEstimate | null;
  room: Place | null;
  doctorName: string | null;
  tests: {
    testKey: string;
    name: string;
    status: string;
    location: Place | null;
  }[];
  timeline: { event: TimelineEvent; at: Date; testKey?: string }[];
  reviewValidUntil: Date | null;
  /** §17 addition (Prompt 7): Settings `maxWaitMinutes`, for the max-wait promise (F3). */
  maxWaitMinutes: number;
  /** §17 addition (Prompt 7): MISSED only — `missedAt + missedRejoinMinutes`. */
  rejoinUntil: Date | null;
  /** §17 addition (Prompt 7): COMPLETED + TREATED only — the patient's own advice. */
  advice: string | null;
}

export interface CardInput {
  visit: LeanVisit;
  dept: { name: string; nameHi: string } | null;
  wait: { ahead: number; estimate: WaitEstimate } | null;
  /** Settings `almostTurnThreshold` (§18). */
  almostTurnThreshold: number;
  /** Settings `maxWaitMinutes` and `missedRejoinMinutes` (§18). */
  maxWaitMinutes: number;
  missedRejoinMinutes: number;
  room: Place | null;
  doctorName: string | null;
  tests: {
    testKey: string;
    status: string;
    orderedAt: Date;
    completedAt?: Date | null;
    location: Place | null;
  }[];
}

/** Pure: assemble the card from allow-listed fields. */
export function toPublicVisitCard(c: CardInput): PublicVisitCard {
  const v = c.visit;
  const timeline: PublicVisitCard['timeline'] = [];
  const add = (event: TimelineEvent, at: Date | null | undefined, testKey?: string) => {
    if (at) timeline.push({ event, at, ...(testKey ? { testKey } : {}) });
  };
  add(v.lane === 'REVIEW' ? 'CHECKED_IN' : 'REGISTERED', v.arrivalAt);
  add('CALLED', v.calledAt);
  add('CONSULT_STARTED', v.consultStartAt);
  add('MISSED', v.missedAt);
  if (c.tests.length > 0) {
    add('TESTS_ORDERED', new Date(Math.min(...c.tests.map((t) => t.orderedAt.getTime()))));
  }
  for (const t of c.tests) {
    if (t.status === 'COMPLETED') add('TEST_DONE', t.completedAt, t.testKey);
  }
  if (v.status === 'COMPLETED') add('COMPLETED', v.consultEndAt ?? v.updatedAt);
  timeline.sort((a, b) => a.at.getTime() - b.at.getTime());

  return {
    publicId: v.publicId,
    token: (v.lane === 'REVIEW' ? (v.reviewToken ?? v.token) : v.token) ?? null,
    dept: {
      code: v.deptCode,
      name: c.dept?.name ?? v.deptCode,
      nameHi: c.dept?.nameHi ?? v.deptCode,
    },
    lane: v.lane,
    publicLane: publicLaneOf(v.lane, v.band),
    status: v.status,
    outcome: v.outcome ?? null,
    ahead: c.wait?.ahead ?? null,
    almostTurn: v.status === 'WAITING' && !!c.wait && c.wait.ahead <= c.almostTurnThreshold,
    estimate: c.wait?.estimate ?? null,
    room: c.room,
    doctorName: c.doctorName,
    tests: c.tests.map((t) => ({
      testKey: t.testKey,
      name: TEST_CATALOGUE[t.testKey as keyof typeof TEST_CATALOGUE]?.name ?? t.testKey,
      status: t.status,
      location: t.location,
    })),
    timeline,
    reviewValidUntil: v.reviewValidUntil ?? null,
    maxWaitMinutes: c.maxWaitMinutes,
    rejoinUntil:
      v.status === 'MISSED' && v.missedAt
        ? new Date(v.missedAt.getTime() + c.missedRejoinMinutes * 60_000)
        : null,
    advice: adviceOf(v),
  };
}

/** The advice of the visit's last stage (review for the REVIEW lane), TREATED only. */
function adviceOf(v: LeanVisit): string | null {
  if (v.status !== 'COMPLETED' || v.outcome !== 'TREATED') return null;
  const notes = v.lane === 'REVIEW' ? v.review : v.consult;
  const text = notes?.advice?.trim();
  return text ? text : null;
}

function place(
  r: { code: string; name: string; nameHi: string; floor: string } | undefined | null,
): Place | null {
  return r ? { code: r.code, name: r.name, nameHi: r.nameHi, floor: r.floor } : null;
}

/** Card for `publicId`, `{ redirectTo }` after a referral (§12.2 / E26), or null. */
export async function getPublicVisit(
  publicId: string,
  now: Date,
): Promise<PublicVisitCard | { redirectTo: string } | null> {
  const visit = await Visit.findOne({ publicId }).lean<LeanVisit>();
  if (!visit) return null;
  if (visit.referredToVisitId) {
    const next = await Visit.findById(visit.referredToVisitId, { publicId: 1 }).lean();
    if (next) return { redirectTo: next.publicId };
  }
  const orders = await TestOrder.find({ visitId: visit._id }).sort({ orderedAt: 1 }).lean();
  const roomCodes = [...new Set([visit.roomCode, ...orders.map((o) => o.locationCode)])].filter(
    (c): c is string => !!c,
  );
  const [dept, rooms, doctor, wait, settings] = await Promise.all([
    Department.findOne({ code: visit.deptCode }).lean(),
    Room.find({ code: { $in: roomCodes } }).lean(),
    visit.doctorId ? Doctor.findById(visit.doctorId, { name: 1 }).lean() : null,
    visit.status === 'WAITING' ? getWaitEstimate(visit._id, now) : null,
    getSettings(),
  ]);
  const roomBy = new Map(rooms.map((r) => [r.code, r]));
  const showRoom = visit.status === 'CALLED' || visit.status === 'IN_CONSULT';
  return toPublicVisitCard({
    visit,
    dept,
    wait,
    almostTurnThreshold: settings.almostTurnThreshold,
    maxWaitMinutes: settings.maxWaitMinutes,
    missedRejoinMinutes: settings.missedRejoinMinutes,
    room: showRoom ? place(roomBy.get(visit.roomCode ?? '')) : null,
    doctorName: showRoom ? (doctor?.name ?? null) : null,
    tests: orders.map((o) => ({
      testKey: o.testKey,
      status: o.status,
      orderedAt: o.orderedAt,
      completedAt: o.completedAt ?? null,
      location: place(roomBy.get(o.locationCode)),
    })),
  });
}
