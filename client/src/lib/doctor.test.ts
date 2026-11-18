import { describe, expect, it } from 'vitest';
import type { QueueRow, QueueView, RosterRow } from '@/api/types';
import {
  activeMode,
  callNextBlock,
  chiefComplaintPrefill,
  doctorCounters,
  isImage,
  maskPhone,
  orderReviewLane,
  referTargets,
  resultFilePath,
  triageBandNote,
  visitToken,
} from './doctor';
import { doctorRooms } from './socket-invalidation';

const NOW = new Date('2026-11-18T05:00:00Z');
const LATER = '2026-11-18T05:20:00Z';
const EARLIER = '2026-11-18T04:40:00Z';

function row(id: string, over: Partial<QueueRow> = {}): QueueRow {
  return {
    id,
    publicId: `p-${id}`,
    token: `MR-00${id}`,
    lane: 'REVIEW',
    status: 'WAITING',
    band: 'ROUTINE',
    tags: [],
    arrivalAt: EARLIER,
    patient: { name: `P${id}`, age: 40, gender: 'M' },
    rejoinCount: 0,
    redFlags: [],
    topReason: null,
    preferredDoctorId: null,
    reviewReservedUntil: null,
    waitMinutes: 5,
    ...over,
  };
}

function roster(over: Partial<RosterRow> = {}): RosterRow {
  return {
    id: 'r1',
    doctorId: 'me',
    doctorName: 'Dr. Me',
    deptCode: 'M',
    roomCode: '101',
    roomName: 'Room 101',
    status: 'AVAILABLE',
    currentToken: null,
    currentStatus: null,
    currentVisitId: null,
    seenToday: 3,
    ...over,
  };
}

const ON_DUTY = new Map([
  ['me', 'AVAILABLE'],
  ['other', 'AVAILABLE'],
] as const);

describe('orderReviewLane (§7.3, §11.3 "Yours")', () => {
  it('puts reviews reserved to me first, keeping server order inside each group', () => {
    const rows = [
      row('1'),
      row('2', { preferredDoctorId: 'me', reviewReservedUntil: LATER }),
      row('3', { preferredDoctorId: 'other', reviewReservedUntil: LATER }),
      row('4', { preferredDoctorId: 'me', reviewReservedUntil: LATER }),
    ];
    const out = orderReviewLane(rows, 'me', NOW, ON_DUTY);
    expect(out.map((r) => r.id)).toEqual(['2', '4', '1', '3']);
    expect(out.map((r) => r.yours)).toEqual([true, true, false, false]);
    expect(out.map((r) => r.reservedForOther)).toEqual([false, false, false, true]);
  });

  it('an expired reservation is nobody’s: not Yours, not reserved', () => {
    const out = orderReviewLane(
      [row('1', { preferredDoctorId: 'me', reviewReservedUntil: EARLIER })],
      'me',
      NOW,
      ON_DUTY,
    );
    expect(out[0]).toMatchObject({ yours: false, reservedForOther: false });
  });

  it('without a doctor id nothing is Yours', () => {
    const out = orderReviewLane(
      [row('1', { preferredDoctorId: 'me', reviewReservedUntil: LATER })],
      null,
      NOW,
      ON_DUTY,
    );
    expect(out[0]).toMatchObject({ yours: false, reservedForOther: true });
  });

  it('E8: preferred doctor OFF_DUTY or not on the roster → neither Yours nor reserved', () => {
    const rows = [
      row('1', { preferredDoctorId: 'me', reviewReservedUntil: LATER }),
      row('2', { preferredDoctorId: 'other', reviewReservedUntil: LATER }),
      row('3', { preferredDoctorId: 'ghost', reviewReservedUntil: LATER }),
    ];
    const status = new Map([
      ['me', 'OFF_DUTY'],
      ['other', 'OFF_DUTY'],
    ] as const);
    const out = orderReviewLane(rows, 'me', NOW, status);
    expect(out.map((r) => r.id)).toEqual(['1', '2', '3']);
    for (const r of out) expect(r).toMatchObject({ yours: false, reservedForOther: false });
  });

  it('BREAK keeps the reservation (§7.3)', () => {
    const out = orderReviewLane(
      [row('1', { preferredDoctorId: 'other', reviewReservedUntil: LATER })],
      'me',
      NOW,
      new Map([['other', 'BREAK']] as const),
    );
    expect(out[0]).toMatchObject({ yours: false, reservedForOther: true });
  });
});

describe('doctorCounters', () => {
  it('counts urgent NEW-lane rows and takes Seen today from the roster', () => {
    const queue = {
      newLane: [row('1', { band: 'URGENT' }), row('2'), row('3', { band: 'URGENT' })],
      reviewLane: [row('4')],
      counters: { newWaiting: 3, reviewWaiting: 1 },
    } as unknown as QueueView;
    expect(doctorCounters(queue, roster())).toEqual({
      newWaiting: 3,
      urgentWaiting: 2,
      reviewWaiting: 1,
      seenToday: 3,
    });
  });

  it('is null while loading', () => {
    expect(doctorCounters(undefined, undefined)).toEqual({
      newWaiting: null,
      urgentWaiting: null,
      reviewWaiting: null,
      seenToday: null,
    });
  });
});

describe('callNextBlock (§11.3 disabled states)', () => {
  it.each([
    [roster(), null],
    [roster({ currentVisitId: 'v1', status: 'BUSY' }), 'activePatient'],
    [roster({ status: 'BUSY' }), 'activePatient'],
    [roster({ status: 'BREAK' }), 'onBreak'],
    [roster({ status: 'OFF_DUTY' }), 'offDuty'],
    [null, 'notRostered'],
  ] as const)('%#', (me, expected) => {
    expect(callNextBlock(me)).toBe(expected);
  });
});

describe('activeMode', () => {
  it('maps status and lane to a screen', () => {
    expect(activeMode(null)).toBe('empty');
    expect(activeMode({ status: 'CALLED', lane: 'NEW' })).toBe('called');
    expect(activeMode({ status: 'CALLED', lane: 'REVIEW' })).toBe('called');
    expect(activeMode({ status: 'IN_CONSULT', lane: 'NEW' })).toBe('consult');
    expect(activeMode({ status: 'IN_CONSULT', lane: 'REVIEW' })).toBe('review');
    expect(activeMode({ status: 'TESTS_PENDING', lane: 'NEW' })).toBe('empty');
  });
});

describe('maskPhone', () => {
  it('shows only the last 4 digits', () => {
    expect(maskPhone('9876543210')).toBe('••••••3210');
    expect(maskPhone('98765 43210')).toBe('••••••3210');
    expect(maskPhone('123')).toBe('123');
    expect(maskPhone(undefined)).toBe('');
  });
});

describe('chiefComplaintPrefill', () => {
  const base = {
    symptoms: ['FEVER', 'COUGH'] as const,
    duration: '1–3 days' as const,
    severity: 'Moderate' as const,
  };
  it('uses the LLM summary when there is one', () => {
    expect(
      chiefComplaintPrefill({ ...base, symptoms: [...base.symptoms], summaryEn: ' Fever. ' }),
    ).toBe('Fever.');
  });
  it('otherwise builds symptoms · duration · severity and adds the free text', () => {
    expect(
      chiefComplaintPrefill({ ...base, symptoms: [...base.symptoms], freeText: ' since Sunday ' }),
    ).toBe('Fever, Cough · 1–3 days · Moderate\nsince Sunday');
  });
  it('leaves out OTHER', () => {
    expect(
      chiefComplaintPrefill({ symptoms: ['OTHER'], duration: '<1 day', severity: 'Mild' }),
    ).toBe('Less than 1 day · Mild');
  });
});

describe('small helpers', () => {
  it('referTargets excludes the current dept (§7.6)', () => {
    expect(referTargets('M', ['M', 'O', 'N'])).toEqual(['O', 'N']);
  });
  it('isImage', () => {
    expect(isImage('image/png')).toBe(true);
    expect(isImage('image/jpeg')).toBe(true);
    expect(isImage('application/pdf')).toBe(false);
  });
  it('resultFilePath encodes each part', () => {
    expect(resultFilePath('v1', 'o1', 'a b.png')).toBe('/files/v1/o1/a%20b.png');
  });
  it('doctorRooms joins own dept and own doctor room (§15)', () => {
    expect(doctorRooms('N', 'd1')).toEqual(['dept:N', 'doctor:d1']);
    expect(doctorRooms(null, null)).toEqual([]);
  });
});

describe('visitToken', () => {
  it('uses the review token in the REVIEW lane', () => {
    expect(visitToken({ lane: 'NEW', token: 'M-004', reviewToken: 'MR-001' })).toBe('M-004');
    expect(visitToken({ lane: 'REVIEW', token: 'M-004', reviewToken: 'MR-001' })).toBe('MR-001');
    expect(visitToken({ lane: 'REVIEW', token: 'M-004' })).toBe('M-004');
  });
});

describe('triageBandNote (§11.3 triage card)', () => {
  it('"Changed by staff" with the reason only when changedByStaff is set', () => {
    expect(
      triageBandNote(
        { changedByStaff: true, changeReason: 'Looks unwell', suggestedBand: 'ROUTINE' },
        'URGENT',
      ),
    ).toEqual({ kind: 'changedByStaff', reason: 'Looks unwell' });
  });

  it('a later band change (not by staff at registration) is neutral and drops the reason', () => {
    expect(
      triageBandNote(
        {
          changedByStaff: false,
          changeReason: 'Doctor: chest pain on exam',
          suggestedBand: 'ROUTINE',
        },
        'URGENT',
      ),
    ).toEqual({ kind: 'changed' });
  });

  it('same band, not changed → As suggested', () => {
    expect(
      triageBandNote({ changedByStaff: false, suggestedBand: 'PRIORITY' }, 'PRIORITY'),
    ).toEqual({ kind: 'asSuggested' });
  });
});
