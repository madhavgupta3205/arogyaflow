import { Department } from '../../models/Department.js';
import { Doctor } from '../../models/Doctor.js';
import type { DeptCode, Lane } from '../../models/enums.js';
import { getSettings } from '../../models/Settings.js';
import type { WaitEstimate } from '../queue/estimateWait.js';
import { getWaitEstimate, type LeanVisit } from '../queue/queries.js';

/**
 * §12.3 slip data: no band, no symptoms, no patient details (F7). The client picks the
 * lane label (Urgent care / General / Reports review) from what the desk confirmed.
 */
export interface Slip {
  token: string;
  deptCode: DeptCode;
  deptName: string;
  deptNameHi: string;
  lane: Lane;
  issuedAt: Date;
  publicId: string;
  /** §12.2 patient link path; the client prefixes its host. */
  patientPath: string;
  estimate: WaitEstimate | null;
  maxWaitMinutes: number;
  /** REVIEW slips only (§11.2c, §17 addition Prompt 5b). */
  preferredDoctorName?: string | null;
  reviewReservedUntil?: Date | null;
}

/** Builds the slip for a WAITING visit (registration T1 or review check-in T12). */
export async function buildSlip(visit: LeanVisit, now: Date): Promise<Slip> {
  const [dept, wait, s, doctor] = await Promise.all([
    Department.findOne({ code: visit.deptCode }).lean(),
    getWaitEstimate(visit._id, now),
    getSettings(),
    visit.lane === 'REVIEW' && visit.preferredDoctorId
      ? Doctor.findById(visit.preferredDoctorId, { name: 1 }).lean()
      : Promise.resolve(null),
  ]);
  const token = visit.lane === 'REVIEW' ? (visit.reviewToken ?? visit.token) : visit.token;
  return {
    token: token ?? '',
    deptCode: visit.deptCode,
    deptName: dept?.name ?? visit.deptCode,
    deptNameHi: dept?.nameHi ?? visit.deptCode,
    lane: visit.lane,
    issuedAt: visit.arrivalAt,
    publicId: visit.publicId,
    patientPath: `/p/${visit.publicId}`,
    estimate: wait?.estimate ?? null,
    maxWaitMinutes: s.maxWaitMinutes,
    ...(visit.lane === 'REVIEW'
      ? {
          preferredDoctorName: doctor?.name ?? null,
          reviewReservedUntil: visit.reviewReservedUntil ?? null,
        }
      : {}),
  };
}
