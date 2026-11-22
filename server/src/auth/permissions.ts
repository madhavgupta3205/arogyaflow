import type { Role } from '../models/enums.js';

/**
 * PRD §4.2 permission matrix, one entry per row. Pure data + pure lookup.
 *
 * Scope says how far the permission reaches; handlers that own the data
 * enforce the narrower scopes:
 *  - 'all'       unrestricted
 *  - 'ownStatus' DOCTOR may change only their own roster status (§5.4)
 *  - 'ownDept'   DOCTOR read-only, own department only
 *  - 'ownLink'   public, only the visit behind the patient's own link
 *  - 'ownPatient' DOCTOR only on the patient they called (CALLED / IN_CONSULT)
 */
export type Scope = 'all' | 'ownStatus' | 'ownDept' | 'ownLink' | 'ownPatient';
export type Actor = Role | 'PUBLIC';

export const PERMISSIONS = {
  /** Register patient, run triage, confirm band */
  registerPatient: { STAFF: 'all' },
  /** Redirect to Emergency / keep in OPD */
  redirectEmergency: { STAFF: 'all' },
  /** Change band (with reason) */
  changeBand: { STAFF: 'all', DOCTOR: 'ownPatient' },
  /** Check in returning patient for review */
  checkInReview: { STAFF: 'all' },
  /** Rejoin missed patient */
  rejoinMissed: { STAFF: 'all' },
  /** Edit roster (room, status) */
  editRoster: { STAFF: 'all', DOCTOR: 'ownStatus' },
  /** Call next / call specific patient (with reason) */
  callPatient: { DOCTOR: 'all' },
  /** Start consult, complete, order tests, refer, mark not here */
  consultActions: { DOCTOR: 'all' },
  /** View patient history */
  viewPatientHistory: { DOCTOR: 'all' },
  /** View test worklists, upload results */
  diagnostics: { TECHNICIAN: 'all' },
  /** View fairness stats, audit log */
  viewStatsAudit: { STAFF: 'all', DOCTOR: 'ownDept' },
  /** Demo mode controls */
  demoControls: { STAFF: 'all' },
  /** View own visit status */
  viewOwnVisit: { PUBLIC: 'ownLink' },
  /** View TV board */
  viewTvBoard: { PUBLIC: 'all' },
  /** View the rules of the queue (§13 F6, §17.9; Prompt 7) */
  viewRules: { PUBLIC: 'all' },
  /** Re-run a failed MRI+PET fusion (§17.8, E21; Prompt 10) */
  runFusion: { DOCTOR: 'all', TECHNICIAN: 'all' },
  /** View the fused image (§17.8; Prompt 10). Any doctor, like result files. */
  viewFusionImage: { DOCTOR: 'all' },
  /** Case history card (§8A.2: DOCTOR only; any doctor, like History; Prompt 12). */
  caseSummary: { DOCTOR: 'all' },
} as const satisfies Record<string, Partial<Record<Actor, Scope>>>;

export type Permission = keyof typeof PERMISSIONS;
export const PERMISSION_KEYS = Object.keys(PERMISSIONS) as Permission[];

/** Scope granted to `actor` for `action`, or null if not allowed. */
export function can(actor: Actor, action: Permission): Scope | null {
  const row: Partial<Record<Actor, Scope>> = PERMISSIONS[action];
  return row[actor] ?? null;
}

export function isPublic(action: Permission): boolean {
  return can('PUBLIC', action) !== null;
}
