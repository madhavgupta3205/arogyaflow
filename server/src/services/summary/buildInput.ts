// PRD §8A.4: the input the case history is built from, by code from MongoDB only.
// `buildSummaryInput` is pure; `loadSummarySource` reads Mongo. The structured card
// (Prompt 12) turns this into facts (§8A.5); the Phase 2 LLM layer will send the same
// input (with the prompt cap of §8A.4 applied there) and cite the same V-refs.
import { createHash } from 'node:crypto';
import { Types } from 'mongoose';
import { istDate } from '../../lib/date.js';
import { HttpError } from '../../lib/errors.js';
import { Doctor } from '../../models/Doctor.js';
import type { VisitOutcome, VisitStatus } from '../../models/enums.js';
import { Patient } from '../../models/Patient.js';
import { TestOrder } from '../../models/TestOrder.js';
import { Visit } from '../../models/Visit.js';
import { TEST_CATALOGUE } from '../../seed/data/testCatalogue.js';
import type {
  BuiltInput,
  InputTest,
  InputVisit,
  RefLink,
  SourceTest,
  SourceVisit,
  SummarySettings,
  SummarySource,
} from './types.js';

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/**
 * Outcomes with nothing clinical in them (§8A.4). EXPIRED is **not** here: it is a review
 * that expired after a real consult with tests (approved deviation, Prompt 12 Q1).
 */
export const EXCLUDED_OUTCOMES: readonly VisitOutcome[] = ['NO_SHOW', 'NOT_SEEN_DAY_END'];
/** Not seen yet, so no notes, advice or tests can exist. */
export const NOT_SEEN_STATUSES: readonly VisitStatus[] = [
  'WAITING',
  'CALLED',
  'IN_CONSULT',
  'MISSED',
];

/** A visit that can appear in the case history (before the lookback and count limits). */
export function isIncludable(v: SourceVisit): boolean {
  if (NOT_SEEN_STATUSES.includes(v.status)) return false;
  return !(v.outcome && EXCLUDED_OUTCOMES.includes(v.outcome));
}

/** Trimmed text cut to `limit` characters (ending in "…" when cut); empty → undefined. */
export function truncate(s: string | null | undefined, limit: number): string | undefined {
  const t = s?.trim();
  if (!t) return undefined;
  if (t.length <= limit) return t;
  return `${t.slice(0, Math.max(0, limit - 1)).trimEnd()}…`;
}

/** JSON with object keys sorted at every level, so equal inputs hash equally. */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_k, v: unknown) => {
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      return Object.fromEntries(
        Object.entries(v as Record<string, unknown>).sort(([a], [b]) =>
          a < b ? -1 : a > b ? 1 : 0,
        ),
      );
    }
    return v;
  });
}

export function hashInput(value: unknown): string {
  return createHash('sha256').update(canonicalJson(value)).digest('hex');
}

const newestFirst = (a: SourceVisit, b: SourceVisit) =>
  b.arrivalAt.getTime() - a.arrivalAt.getTime() || (a._id.toString() < b._id.toString() ? 1 : -1);

export function buildSummaryInput(
  src: SummarySource,
  settings: SummarySettings,
  now: Date,
): BuiltInput {
  const limit = settings.summaryFieldCharLimit;
  const cut = (s: string | null | undefined) => truncate(s, limit);
  const since = now.getTime() - settings.summaryLookbackDays * MS_PER_DAY;
  const currentId = src.current._id.toString();

  const eligible = src.others
    .filter((v) => v._id.toString() !== currentId)
    .filter(isIncludable)
    .filter((v) => v.arrivalAt.getTime() >= since)
    .sort(newestFirst);
  const included = eligible.slice(0, Math.max(0, settings.summaryMaxVisits));
  const omitted = eligible.length - included.length;

  // V1 = oldest included visit; the list itself stays newest first.
  const refOf = new Map<string, string>();
  included.forEach((v, i) => refOf.set(v._id.toString(), `V${included.length - i}`));
  const byId = new Map(src.others.map((v) => [v._id.toString(), v]));

  const link = (id: SourceVisit['referredToVisitId']): RefLink | null => {
    if (!id) return null;
    const key = id.toString();
    const target = key === currentId ? src.current : byId.get(key);
    if (!target) return null;
    return {
      ref: refOf.get(key) ?? null,
      visitId: key,
      dept: target.deptCode,
      status: target.status,
      outcome: target.outcome ?? null,
      current: key === currentId,
    };
  };

  const testsOf = (visitId: string): InputTest[] =>
    src.tests
      .filter((t) => t.visitId.toString() === visitId)
      .sort((a, b) => a.orderedAt.getTime() - b.orderedAt.getTime())
      .map((t: SourceTest) => ({
        orderId: t._id.toString(),
        testKey: t.testKey,
        name: src.testNames[t.testKey] ?? t.testKey,
        status: t.status,
        orderedAt: t.orderedAt.toISOString(),
        ...(t.completedAt ? { completedAt: t.completedAt.toISOString() } : {}),
        ...optional('resultNote', cut(t.resultNote)),
        ...optional('cancelReason', cut(t.cancelReason)),
        files: (t.files ?? []).map((f) => f.originalName),
      }));

  const visits: InputVisit[] = included.map((v) => {
    const id = v._id.toString();
    return {
      ref: refOf.get(id)!,
      visitId: id,
      date: istDate(v.arrivalAt),
      arrivalAt: v.arrivalAt.toISOString(),
      dept: v.deptCode,
      doctor: v.doctorId ? (src.doctorNames[v.doctorId.toString()] ?? null) : null,
      lane: v.lane,
      band: v.band,
      status: v.status,
      outcome: v.outcome ?? null,
      symptoms: [...(v.triage.symptoms ?? [])],
      redFlags: [...(v.triage.redFlags ?? [])],
      ...optional('triageSummary', cut(v.triage.summaryEn)),
      ...optional('chiefComplaint', cut(v.consult?.chiefComplaint)),
      ...optional('notes', cut(v.consult?.notes)),
      ...optional('advice', cut(v.consult?.advice)),
      ...optional('reviewNotes', cut(v.review?.notes)),
      ...optional('reviewAdvice', cut(v.review?.advice)),
      tests: testsOf(id),
      fusionStatus: v.fusionStatus ?? 'NOT_APPLICABLE',
      referredFrom: link(v.referredFromVisitId),
      referredTo: link(v.referredToVisitId),
    };
  });

  const c = src.current;
  const input = {
    patient: { age: src.patient.age, gender: src.patient.gender },
    current: {
      date: istDate(c.arrivalAt),
      dept: c.deptCode,
      lane: c.lane,
      band: c.band,
      symptoms: [...(c.triage.symptoms ?? [])],
      redFlags: [...(c.triage.redFlags ?? [])],
      ...optional('triageSummary', cut(c.triage.summaryEn)),
    },
    visits,
  };
  return {
    input,
    firstVisit: visits.length === 0,
    refMap: Object.fromEntries(visits.map((v) => [v.ref, v.visitId])),
    includedVisitIds: visits.map((v) => v.visitId),
    omitted,
    inputHash: hashInput(input),
  };
}

function optional<K extends string>(key: K, v: string | undefined): { [P in K]?: string } {
  return (v === undefined ? {} : { [key]: v }) as { [P in K]?: string };
}

/** Reads everything `buildSummaryInput` needs for one current visit (404 if missing). */
export async function loadSummarySource(visitId: string): Promise<SummarySource> {
  if (!Types.ObjectId.isValid(visitId)) throw new HttpError(404, 'NOT_FOUND', 'Visit not found');
  const current = await Visit.findById(visitId).lean<SourceVisit & { patientId: Types.ObjectId }>();
  if (!current) throw new HttpError(404, 'NOT_FOUND', 'Visit not found');
  const [patient, others] = await Promise.all([
    Patient.findById(current.patientId, { age: 1, gender: 1 }).lean(),
    Visit.find({ patientId: current.patientId, _id: { $ne: current._id } }).lean<SourceVisit[]>(),
  ]);
  if (!patient) throw new HttpError(404, 'NOT_FOUND', 'Patient not found');
  const doctorIds = [...others, current].flatMap((v) => (v.doctorId ? [v.doctorId] : []));
  const [tests, doctors] = await Promise.all([
    TestOrder.find({ visitId: { $in: others.map((v) => v._id.toString()) } }).lean<SourceTest[]>(),
    Doctor.find({ _id: { $in: doctorIds } }, { name: 1 }).lean(),
  ]);
  return {
    patient: { age: patient.age, gender: patient.gender },
    current,
    others,
    tests,
    doctorNames: Object.fromEntries(doctors.map((d) => [d._id.toString(), d.name])),
    testNames: Object.fromEntries(Object.entries(TEST_CATALOGUE).map(([k, v]) => [k, v.name])),
  };
}
