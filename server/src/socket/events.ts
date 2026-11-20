import type { DeptCode, FusionStatus, Lane, VisitStatus } from '../models/enums.js';

// PRD §15: the server emits small "something changed" events; clients refetch.
// Services emit through a swappable sink. Prompt 4 binds it to Socket.IO;
// until then the default sink does nothing, and tests install a recording sink.

export interface EventPayloads {
  'queue:changed': { dept: DeptCode };
  'visit:called': {
    token: string;
    roomCode: string;
    roomName: string;
    dept: DeptCode;
    lane: Lane;
  };
  'visit:changed': { publicId: string; status: VisitStatus };
  'tests:changed': { visitId: string };
  'fusion:changed': { visitId: string; fusionStatus: FusionStatus };
  'roster:changed': { dept: DeptCode };
}
export type EventName = keyof EventPayloads;

export type OutboundEvent = {
  [E in EventName]: { event: E; rooms: string[]; payload: EventPayloads[E] };
}[EventName];

export type EventSink = (e: OutboundEvent) => void;

export const socketRooms = {
  dept: (d: DeptCode) => `dept:${d}`,
  doctor: (id: string) => `doctor:${id}`,
  visit: (publicId: string) => `visit:${publicId}`,
  diagnostics: 'diagnostics',
  staff: 'staff',
} as const;

let sink: EventSink = () => {};

/** Replace the sink; returns the previous one so callers can restore it. */
export function setEventSink(next: EventSink): EventSink {
  const prev = sink;
  sink = next;
  return prev;
}

export function emitEvent(e: OutboundEvent): void {
  try {
    sink(e);
  } catch (err) {
    // A broken sink must never fail a state change that is already committed.
    console.error('event sink failed', err);
  }
}

// ---- Builders for the §15 table (room lists in one place) ----

export function queueChanged(dept: DeptCode): OutboundEvent {
  return {
    event: 'queue:changed',
    rooms: [socketRooms.dept(dept), socketRooms.staff],
    payload: { dept },
  };
}

export function rosterChanged(dept: DeptCode): OutboundEvent {
  return {
    event: 'roster:changed',
    rooms: [socketRooms.dept(dept), socketRooms.staff],
    payload: { dept },
  };
}

export function visitCalled(v: {
  publicId: string;
  token: string;
  roomCode: string;
  roomName: string;
  dept: DeptCode;
  lane: Lane;
}): OutboundEvent {
  return {
    event: 'visit:called',
    rooms: [socketRooms.dept(v.dept), socketRooms.visit(v.publicId)],
    payload: {
      token: v.token,
      roomCode: v.roomCode,
      roomName: v.roomName,
      dept: v.dept,
      lane: v.lane,
    },
  };
}

export function visitChanged(v: {
  publicId: string;
  status: VisitStatus;
  doctorId?: { toString(): string } | null;
}): OutboundEvent {
  return {
    event: 'visit:changed',
    rooms: [
      socketRooms.visit(v.publicId),
      ...(v.doctorId ? [socketRooms.doctor(v.doctorId.toString())] : []),
    ],
    payload: { publicId: v.publicId, status: v.status },
  };
}

export function testsChanged(v: {
  visitId: string;
  publicId: string;
  doctorId?: { toString(): string } | null;
}): OutboundEvent {
  return {
    event: 'tests:changed',
    rooms: [
      socketRooms.diagnostics,
      socketRooms.visit(v.publicId),
      ...(v.doctorId ? [socketRooms.doctor(v.doctorId.toString())] : []),
    ],
    payload: { visitId: v.visitId },
  };
}

/**
 * §15 fusion:changed → the doctor rooms that may be reviewing the visit (the preferred
 * doctor from T9 and the doctor currently holding it, if different) and `diagnostics`.
 */
export function fusionChanged(v: {
  _id: { toString(): string };
  fusionStatus: FusionStatus;
  doctorId?: { toString(): string } | null;
  preferredDoctorId?: { toString(): string } | null;
}): OutboundEvent {
  const doctors = [
    ...new Set([v.preferredDoctorId, v.doctorId].flatMap((d) => (d ? [d.toString()] : []))),
  ];
  return {
    event: 'fusion:changed',
    rooms: [...doctors.map(socketRooms.doctor), socketRooms.diagnostics],
    payload: { visitId: v._id.toString(), fusionStatus: v.fusionStatus },
  };
}
