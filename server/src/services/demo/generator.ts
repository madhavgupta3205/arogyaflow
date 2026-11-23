// PRD §19.3 simulated patient generation (pure, seeded).
import type { DeptCode, GENDERS } from '../../models/enums.js';

type Gender = (typeof GENDERS)[number];
import type { TriageInputBody } from '../triage/schema.js';
import { RETURNING_RATE, type DemoConfig } from './config.js';
import {
  AGE_GROUPS,
  FEMALE_FIRST,
  MALE_FIRST,
  SIKH_FEMALE_FIRST,
  SIKH_MALE_FIRST,
  SIKH_SURNAMES,
  SURNAMES,
} from './names.js';
import { pick, weighted, type Rng } from './rng.js';
import { SYMPTOM_TEMPLATES, type SymptomTemplate } from './templates.js';

export interface SimPatient {
  name: string;
  age: number;
  gender: Gender;
  phone: string;
}

/** An earlier simulated patient whose visits are all closed (may come back). */
export interface ReturningCandidate extends SimPatient {
  depts: DeptCode[];
}

export interface Arrival {
  patient: SimPatient;
  returning: boolean;
  deptCode: DeptCode;
  template: SymptomTemplate;
  triageInput: TriageInputBody;
  followUp: boolean;
}

export function randomPhone(rng: Rng): string {
  let s = '9';
  for (let i = 0; i < 9; i++) s += Math.floor(rng() * 10).toString();
  return s;
}

export function randomName(rng: Rng, gender: Gender): string {
  const sikh = rng() < 0.2;
  if (gender === 'F') {
    return sikh
      ? `${pick(rng, SIKH_FEMALE_FIRST)} Kaur`
      : `${pick(rng, FEMALE_FIRST)} ${pick(rng, SURNAMES)}`;
  }
  return sikh
    ? `${pick(rng, SIKH_MALE_FIRST)} Singh ${pick(rng, SIKH_SURNAMES)}`
    : `${pick(rng, MALE_FIRST)} ${pick(rng, SURNAMES)}`;
}

/** An age from AGE_GROUPS that fits the template's range (falls back to uniform in it). */
export function randomAge(rng: Rng, [min, max]: readonly [number, number]): number {
  const groups = Object.fromEntries(AGE_GROUPS.map((g, i) => [String(i), g.weight]));
  for (let i = 0; i < 10; i++) {
    const g = AGE_GROUPS[Number(weighted(rng, groups))]!;
    const age = g.min + Math.floor(rng() * (g.max - g.min + 1));
    if (age >= min && age <= max) return age;
  }
  return min + Math.floor(rng() * (max - min + 1));
}

/** Templates for (dept, band, red flag); any dept if that dept has none. */
export function templatePool(
  dept: DeptCode,
  band: SymptomTemplate['band'],
  redFlag: boolean,
  templates: readonly SymptomTemplate[] = SYMPTOM_TEMPLATES,
): SymptomTemplate[] {
  const kind = templates.filter((t) => t.redFlag === redFlag && (redFlag || t.band === band));
  const own = kind.filter((t) => t.dept === dept);
  return own.length > 0 ? own : kind;
}

/**
 * One arrival: dept from `deptMix` (a 0% dept is never drawn), red flag with
 * `redFlagPct`, else the band from `bandMix`; then a template for that dept and band,
 * and a new patient (or, RETURNING_RATE of the time, an earlier simulated patient of a
 * fitting age, so §8A.10 history shows).
 */
export function generateArrival(
  rng: Rng,
  config: Pick<DemoConfig, 'bandMix' | 'deptMix' | 'redFlagPct'>,
  returning: readonly ReturningCandidate[] = [],
): Arrival {
  const deptCode = weighted(rng, config.deptMix);
  const redFlag = rng() * 100 < config.redFlagPct;
  const band = redFlag ? 'URGENT' : weighted(rng, config.bandMix);
  const template = pick(rng, templatePool(deptCode, band, redFlag));

  let patient: SimPatient | undefined;
  let back: ReturningCandidate | undefined;
  if (returning.length > 0 && rng() < RETURNING_RATE) {
    const fits = returning.filter((p) => p.age >= template.ages[0] && p.age <= template.ages[1]);
    if (fits.length > 0) {
      back = pick(rng, fits);
      patient = { name: back.name, age: back.age, gender: back.gender, phone: back.phone };
    }
  }
  if (!patient) {
    const gender: Gender = rng() < 0.5 ? 'M' : 'F';
    patient = {
      name: randomName(rng, gender),
      age: randomAge(rng, template.ages),
      gender,
      phone: randomPhone(rng),
    };
  }
  return {
    patient,
    returning: !!back,
    deptCode,
    template,
    triageInput: {
      age: patient.age,
      chips: [...template.chips],
      freeText: template.text,
      duration: template.duration,
      severity: template.severity,
    },
    followUp: !!back && back.depts.includes(deptCode),
  };
}
