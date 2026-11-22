// PRD §8A.5: everything countable on the case history card, computed by code only.
// Pure: built from the §8A.4 input, so every fact cites a V-ref of that input.
import { DEPT_CODES } from '../../models/enums.js';
import type {
  BuiltInput,
  Counts,
  Facts,
  InputVisit,
  NotRecorded,
  OpenItem,
  TestFact,
  TimelineEntry,
} from './types.js';

export function buildFacts(built: Pick<BuiltInput, 'input' | 'omitted'>): Facts {
  const visits = built.input.visits; // newest first
  return {
    counts: buildCounts(visits, built.omitted),
    timeline: buildTimeline(visits),
    tests: buildTests(visits),
    openItems: buildOpenItems(visits),
    notRecorded: buildNotRecorded(visits),
  };
}

export function buildCounts(visits: readonly InputVisit[], omitted: number): Counts {
  const dates = visits.map((v) => v.date).sort();
  const byDept = DEPT_CODES.map((dept) => ({
    dept,
    count: visits.filter((v) => v.dept === dept).length,
  }))
    .filter((d) => d.count > 0)
    .sort((a, b) => b.count - a.count); // stable: equal counts keep M, O, N order
  return {
    visits: visits.length,
    firstDate: dates[0] ?? '',
    lastDate: dates[dates.length - 1] ?? '',
    byDept,
    omitted,
  };
}

/**
 * Timeline, newest first (date · dept · doctor · outcome). E34: a referral chain is kept
 * together as one group, placed where its newest visit falls, its visits newest first;
 * `chain` is the ref of the chain's first visit.
 */
export function buildTimeline(visits: readonly InputVisit[]): TimelineEntry[] {
  const byRef = new Map(visits.map((v) => [v.ref, v]));
  const rootOf = (v: InputVisit): string => {
    let cur = v;
    const seen = new Set<string>();
    while (cur.referredFrom?.ref && byRef.has(cur.referredFrom.ref) && !seen.has(cur.ref)) {
      seen.add(cur.ref);
      cur = byRef.get(cur.referredFrom.ref)!;
    }
    return cur.ref;
  };
  const groups = new Map<string, InputVisit[]>();
  for (const v of visits) {
    const root = rootOf(v);
    groups.set(root, [...(groups.get(root) ?? []), v]);
  }
  // `visits` is newest first, so Map insertion order is each group's newest visit.
  return [...groups.entries()].flatMap(([chain, members]) =>
    members.map((v) => ({
      ref: v.ref,
      visitId: v.visitId,
      date: v.date,
      dept: v.dept,
      doctor: v.doctor,
      lane: v.lane,
      band: v.band,
      status: v.status,
      outcome: v.outcome,
      ...(v.chiefComplaint ? { chiefComplaint: v.chiefComplaint } : {}),
      chain,
      referredFrom: v.referredFrom,
      referredTo: v.referredTo,
    })),
  );
}

/** Tests history (test · date · status · result note), newest order first. */
export function buildTests(visits: readonly InputVisit[]): TestFact[] {
  return visits
    .flatMap((v) =>
      v.tests.map((t) => ({
        ref: v.ref,
        visitId: v.visitId,
        orderId: t.orderId,
        testKey: t.testKey,
        name: t.name,
        orderedAt: t.orderedAt,
        status: t.status,
        ...(t.completedAt ? { completedAt: t.completedAt } : {}),
        ...(t.resultNote ? { resultNote: t.resultNote } : {}),
        ...(t.cancelReason ? { cancelReason: t.cancelReason } : {}),
        fileCount: t.files.length,
      })),
    )
    .sort((a, b) => (a.orderedAt < b.orderedAt ? 1 : a.orderedAt > b.orderedAt ? -1 : 0));
}

/** Outcomes that mean the patient was seen in the referral's target department. */
const REFERRAL_DONE = new Set(['TREATED', 'REFERRED', 'EXPIRED', 'EMERGENCY']);

/**
 * §8A.5 open items: tests still pending, a review that expired without being seen, a
 * referral not yet completed, and earlier red flags / Emergency redirects. Newest first.
 */
export function buildOpenItems(visits: readonly InputVisit[]): OpenItem[] {
  const items: OpenItem[] = [];
  for (const v of visits) {
    const base = { ref: v.ref, visitId: v.visitId, date: v.date };
    for (const t of v.tests) {
      if (t.status === 'ORDERED') items.push({ kind: 'TEST_PENDING', ...base, testName: t.name });
    }
    if (v.outcome === 'EXPIRED') items.push({ kind: 'REVIEW_EXPIRED', ...base });
    const to = v.referredTo;
    if (to && !to.current) {
      const done =
        to.status === 'COMPLETED' && to.outcome !== null && REFERRAL_DONE.has(to.outcome);
      if (!done) {
        items.push({
          kind: 'REFERRAL_NOT_COMPLETED',
          ...base,
          targetDept: to.dept,
          targetRef: to.ref,
        });
      }
    }
    if (v.redFlags.length > 0 || v.outcome === 'EMERGENCY') {
      items.push({
        kind: 'RED_FLAG',
        ...base,
        redFlags: [...v.redFlags],
        redirected: v.outcome === 'EMERGENCY',
      });
    }
  }
  return items;
}

/** A doctor saw the patient in this visit, so notes and advice are expected. */
function wasConsulted(v: InputVisit): boolean {
  if (v.outcome === 'EMERGENCY') return false; // sent from the desk, never consulted
  return v.outcome !== null || v.status === 'TESTS_PENDING' || v.status === 'REPORTS_READY';
}

/** Fields the records leave empty: shown as "Not recorded" (§8A.7), never guessed. */
export function buildNotRecorded(visits: readonly InputVisit[]): NotRecorded[] {
  const out: NotRecorded[] = [];
  for (const v of visits) {
    const base = { ref: v.ref, visitId: v.visitId };
    if (wasConsulted(v)) {
      if (!v.chiefComplaint) out.push({ ...base, field: 'chiefComplaint' });
      if (!v.notes && !v.reviewNotes) out.push({ ...base, field: 'notes' });
      if (!v.advice && !v.reviewAdvice) out.push({ ...base, field: 'advice' });
    }
    for (const t of v.tests) {
      if (t.status === 'COMPLETED' && !t.resultNote) {
        out.push({ ...base, field: 'resultNote', testName: t.name });
      }
    }
  }
  return out;
}
