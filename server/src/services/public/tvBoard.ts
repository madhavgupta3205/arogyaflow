// §17.9 GET /public/tv — per dept: last 3 calls, next 8 tokens per lane, break status.
// Tokens and rooms only: never names, scores or symptoms.
import { z } from 'zod';
import { istDate, istDateTime } from '../../lib/date.js';
import { Department } from '../../models/Department.js';
import { DEPT_CODES, type DeptCode } from '../../models/enums.js';
import { Room } from '../../models/Room.js';
import { getSettings } from '../../models/Settings.js';
import { Visit } from '../../models/Visit.js';
import { countActiveDoctors } from '../queue/estimateWait.js';
import { computeNewLaneOrder } from '../queue/newLane.js';
import { loadNewLane, loadReviewLane, rosterStatuses, type LeanVisit } from '../queue/queries.js';
import { computeReviewLaneOrder } from '../queue/reviewLane.js';
import { toQueueSettings } from '../queue/types.js';

export const TV_LAST_CALLS = 3;
export const TV_NEXT_TOKENS = 8;

export const tvQuerySchema = z.object({
  dept: z
    .string()
    .optional()
    .transform((s) => (s ? s.split(',').map((d) => d.trim().toUpperCase()) : [...DEPT_CODES]))
    .pipe(z.array(z.enum(DEPT_CODES)).min(1)),
});

/**
 * §11.6 lane blocks: Urgent care = URGENT band, General = PRIORITY + ROUTINE, both in
 * the computed §7.2 order (a capped Priority/Routine patient stays in General, on top).
 * Pure.
 */
export function splitNewLane<V extends { band: string }>(
  ordered: readonly V[],
  limit = TV_NEXT_TOKENS,
): { urgent: V[]; general: V[] } {
  return {
    urgent: ordered.filter((v) => v.band === 'URGENT').slice(0, limit),
    general: ordered.filter((v) => v.band !== 'URGENT').slice(0, limit),
  };
}

export async function buildTvBoard(depts: DeptCode[], now: Date) {
  const settings = await getSettings();
  const s = toQueueSettings(settings);
  const date = istDate(now);
  const dayStart = istDateTime(date, '00:00');
  const [deptDocs, rooms] = await Promise.all([
    Department.find({ code: { $in: depts } }).lean(),
    Room.find({ type: 'CONSULT' }).lean(),
  ]);
  const roomBy = new Map(rooms.map((r) => [r.code, r]));
  const deptBy = new Map(deptDocs.map((d) => [d.code, d]));

  const columns = await Promise.all(
    depts.map(async (dept) => {
      const [news, reviews, statuses, recent] = await Promise.all([
        loadNewLane(dept),
        loadReviewLane(dept),
        rosterStatuses(date, dept),
        Visit.find({ deptCode: dept, calledAt: { $gte: dayStart }, roomCode: { $ne: null } })
          .sort({ calledAt: -1 })
          .limit(TV_LAST_CALLS)
          .lean<LeanVisit[]>(),
      ]);
      const tokenOf = (v: LeanVisit) =>
        (v.lane === 'REVIEW' ? (v.reviewToken ?? v.token) : v.token) ?? '';
      const d = deptBy.get(dept);
      const split = splitNewLane(computeNewLaneOrder(news, now, s).map((r) => r.visit));
      return {
        dept,
        name: d?.name ?? dept,
        nameHi: d?.nameHi ?? dept,
        lastCalls: recent.map((v) => {
          const r = roomBy.get(v.roomCode ?? '');
          return {
            token: tokenOf(v),
            lane: v.lane,
            roomCode: v.roomCode ?? '',
            roomName: r?.name ?? v.roomCode ?? '',
            roomNameHi: r?.nameHi ?? v.roomCode ?? '',
            calledAt: v.calledAt,
          };
        }),
        nextUrgent: split.urgent.map(tokenOf),
        nextGeneral: split.general.map(tokenOf),
        nextReview: computeReviewLaneOrder(reviews).slice(0, TV_NEXT_TOKENS).map(tokenOf),
        // §7.8 / E9: no doctor AVAILABLE or BUSY → "Doctors on break".
        onBreak: countActiveDoctors(statuses.values()) === 0,
      };
    }),
  );
  // §17 addition (Prompt 7): numbers for the ticker (§11.6) and the voice order (§14.2).
  return {
    depts: columns,
    settings: {
      maxWaitMinutes: settings.maxWaitMinutes,
      reviewInterleave: settings.reviewInterleave,
      ttsOrder: [...settings.ttsOrder],
    },
  };
}
