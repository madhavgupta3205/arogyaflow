// PRD §8A.10: bot doctors write short templated notes and advice, so simulated
// returning patients have history for the case-history card.
import type { DeptCode } from '../../models/enums.js';
import type { ConsultNotes } from '../visits/consult.js';
import { pick, type Rng } from './rng.js';

const NOTES: Record<DeptCode, string[]> = {
  M: [
    'Afebrile now. Chest clear, pulse regular.',
    'Mild dehydration. Abdomen soft, non-tender.',
    'Throat congested. No breathing difficulty.',
  ],
  O: [
    'Local tenderness, movement painful but possible.',
    'No deformity. Range of motion reduced.',
    'Swelling over the joint, no wound.',
  ],
  N: [
    'Alert and oriented. No focal deficit.',
    'Power normal in all limbs. Reflexes normal.',
    'Neck supple. Pupils equal and reacting.',
  ],
};

const ADVICE: Record<DeptCode, string[]> = {
  M: [
    'Tab Paracetamol 500 mg SOS. ORS and plenty of fluids. Review if not better in 3 days.',
    'Tab Cetirizine 10 mg at night for 5 days. Warm saline gargles.',
    'Diet advice given. Come back if fever returns.',
  ],
  O: [
    'Tab Ibuprofen 400 mg twice daily after food for 5 days. Rest and ice packs.',
    'Crepe bandage. Avoid lifting weight for 2 weeks.',
    'Physiotherapy exercises explained. Review in 2 weeks.',
  ],
  N: [
    'Tab Paracetamol 500 mg SOS. Sleep 7–8 hours, limit screen time.',
    'Keep a headache diary. Review in 2 weeks.',
    'Come back at once if weakness, fits or fainting happen again.',
  ],
};

/** Simulated consult notes; the chief complaint is the patient's own words. */
export function botNotes(rng: Rng, dept: DeptCode, complaint: string | undefined): ConsultNotes {
  return {
    ...(complaint ? { chiefComplaint: complaint } : {}),
    notes: `${pick(rng, NOTES[dept])} (simulated)`,
    advice: pick(rng, ADVICE[dept]),
  };
}
