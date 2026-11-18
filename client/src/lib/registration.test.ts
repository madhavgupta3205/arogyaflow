import { describe, expect, it } from 'vitest';
import {
  EMPTY_FORM,
  findDuplicate,
  isSearchQuery,
  isValidPhone,
  parseAge,
  shouldAutoFollowUp,
  toTriageInput,
  triageKey,
  validateRegisterForm,
  visitToken,
  type LookupVisit,
  type RegisterFormValues,
} from './registration';

const valid: RegisterFormValues = {
  phone: '98111 00001',
  name: 'Ramesh Kumar',
  age: '40',
  gender: 'M',
  dept: 'M',
  chips: ['COUGH', 'FEVER'],
  freeText: '',
  duration: '1–3 days',
  severity: 'Mild',
  followUp: false,
};

const visit = (o: Partial<LookupVisit>): LookupVisit => ({
  _id: 'v1',
  deptCode: 'M',
  status: 'WAITING',
  lane: 'NEW',
  token: 'M-031',
  date: '2026-11-18',
  arrivalAt: '2026-11-18T04:00:00Z',
  ...o,
});

describe('§8.2 form validation', () => {
  it('accepts a complete form', () => {
    expect(validateRegisterForm(valid)).toEqual({});
  });
  it('flags every missing required field', () => {
    expect(validateRegisterForm(EMPTY_FORM)).toEqual({
      phone: 'phoneInvalid',
      name: 'nameRequired',
      age: 'ageInvalid',
      gender: 'genderRequired',
      dept: 'deptRequired',
      chips: 'symptomsRequired',
      duration: 'durationRequired',
      severity: 'severityRequired',
    });
  });
  it('needs at least one chip or free text', () => {
    expect(validateRegisterForm({ ...valid, chips: [] }).chips).toBe('symptomsRequired');
    expect(validateRegisterForm({ ...valid, chips: [], freeText: '  ' }).chips).toBe(
      'symptomsRequired',
    );
    expect(validateRegisterForm({ ...valid, chips: [], freeText: 'pet dard' })).toEqual({});
  });
  it('phone is 10 digits (spaces and dashes allowed), age 0–120', () => {
    expect(isValidPhone('98111-00001')).toBe(true);
    expect(isValidPhone('981110000')).toBe(false);
    expect(isValidPhone('98111000012')).toBe(false);
    expect(parseAge('0')).toBe(0);
    expect(parseAge('120')).toBe(120);
    expect(parseAge('121')).toBeNull();
    expect(parseAge('4a')).toBeNull();
    expect(parseAge('')).toBeNull();
  });
});

describe('triage input', () => {
  it('keeps chips in §8.3 order, trims text, drops empty text', () => {
    expect(toTriageInput({ ...valid, freeText: '  khansi  ' })).toEqual({
      age: 40,
      chips: ['FEVER', 'COUGH'],
      freeText: 'khansi',
      duration: '1–3 days',
      severity: 'Mild',
    });
    expect(toTriageInput(valid)).not.toHaveProperty('freeText');
  });
  it('the result goes stale only when a triage input changes', () => {
    const k = triageKey(valid);
    expect(triageKey({ ...valid, name: 'Other', dept: 'O', followUp: true })).toBe(k);
    expect(triageKey({ ...valid, chips: ['FEVER', 'COUGH'] })).toBe(k); // order-insensitive
    expect(triageKey({ ...valid, age: '41' })).not.toBe(k);
    expect(triageKey({ ...valid, severity: 'Severe' })).not.toBe(k);
    expect(triageKey({ ...valid, freeText: 'x' })).not.toBe(k);
  });
});

describe('§8.2 follow-up auto-tick', () => {
  it('ticks only for a COMPLETED visit in the selected dept', () => {
    const lookup = {
      patient: { name: 'Ramesh Kumar' },
      recentVisits: [visit({ status: 'COMPLETED', deptCode: 'O' })],
    };
    expect(shouldAutoFollowUp(lookup, 'O', 'Ramesh Kumar')).toBe(true);
    expect(shouldAutoFollowUp(lookup, 'M', 'Ramesh Kumar')).toBe(false);
    expect(shouldAutoFollowUp(lookup, '', 'Ramesh Kumar')).toBe(false);
    const waiting = { ...lookup, recentVisits: [visit({ status: 'WAITING', deptCode: 'O' })] };
    expect(shouldAutoFollowUp(waiting, 'O', 'Ramesh Kumar')).toBe(false);
    expect(shouldAutoFollowUp(undefined, 'O', 'Ramesh Kumar')).toBe(false);
    expect(shouldAutoFollowUp({ recentVisits: lookup.recentVisits }, 'O', 'x')).toBe(false);
  });

  it('ticks while the name is empty or matches the looked-up patient (any case/spaces)', () => {
    const lookup = {
      patient: { name: 'Ramesh Kumar' },
      recentVisits: [visit({ status: 'COMPLETED', deptCode: 'O' })],
    };
    expect(shouldAutoFollowUp(lookup, 'O', '')).toBe(true);
    expect(shouldAutoFollowUp(lookup, 'O', '  ramesh KUMAR ')).toBe(true);
  });

  it('does not tick for a family member on the same phone', () => {
    const lookup = {
      patient: { name: 'Ramesh Kumar' },
      recentVisits: [visit({ status: 'COMPLETED', deptCode: 'O' })],
    };
    expect(shouldAutoFollowUp(lookup, 'O', 'Sunita Kumari')).toBe(false);
  });
});

describe('§11.2a duplicate warning (E1)', () => {
  const lookup = {
    patient: { name: 'Ramesh Kumar' },
    activeVisitsToday: [visit({ deptCode: 'M' })],
  };
  it('blocks the same patient in the same dept', () => {
    expect(findDuplicate(lookup, 'M', 'ramesh kumar ')?.token).toBe('M-031');
    expect(findDuplicate(lookup, 'M', '')?.token).toBe('M-031');
  });
  it('does not block another dept, another name on the same phone, or no patient', () => {
    expect(findDuplicate(lookup, 'O', 'Ramesh Kumar')).toBeNull();
    expect(findDuplicate(lookup, 'M', 'Sunita Kumari')).toBeNull();
    expect(findDuplicate(lookup, '', 'Ramesh Kumar')).toBeNull();
    expect(findDuplicate({ activeVisitsToday: [] }, 'M', 'x')).toBeNull();
    expect(findDuplicate(undefined, 'M', 'x')).toBeNull();
  });
  it('shows the review token for review-lane visits', () => {
    expect(visitToken({ lane: 'REVIEW', token: 'M-001', reviewToken: 'MR-002' })).toBe('MR-002');
    expect(visitToken({ lane: 'NEW', token: 'M-001', reviewToken: null })).toBe('M-001');
  });
});

describe('§11.2c check-in search', () => {
  it('takes a phone or a token', () => {
    for (const q of ['9876511001', '98765 11001', 'M-043', 'm-43', 'NR-2', 'OR-001'])
      expect(isSearchQuery(q), q).toBe(true);
    for (const q of ['', 'M043', 'X-001', 'Kamla', '98765', 'M-0001'])
      expect(isSearchQuery(q), q).toBe(false);
  });
});
