// §19.2 "Auto-doctors — bots act for every doctor except those logged in by a human".
// A doctor counts as human-driven while their Doctor View is open: that page joins
// `doctor:{id}` over a socket authenticated with that doctor's JWT (canJoinRoom). The
// registry keeps the socket ids per doctor and when the last one left; for
// HUMAN_GRACE_MS after that the doctor still counts as human, so a page reload doesn't
// hand the patient to a bot. Logging in alone doesn't count.

export const HUMAN_GRACE_MS = 30_000;

interface Entry {
  sockets: Set<string>;
  lastLeftAt: number | null;
}

export class PresenceRegistry {
  private readonly doctors = new Map<string, Entry>();

  private entry(doctorId: string): Entry {
    let e = this.doctors.get(doctorId);
    if (!e) {
      e = { sockets: new Set(), lastLeftAt: null };
      this.doctors.set(doctorId, e);
    }
    return e;
  }

  joined(doctorId: string, socketId: string): void {
    this.entry(doctorId).sockets.add(socketId);
  }

  left(doctorId: string, socketId: string, now: Date): void {
    const e = this.doctors.get(doctorId);
    if (!e || !e.sockets.delete(socketId)) return;
    if (e.sockets.size === 0) e.lastLeftAt = now.getTime();
  }

  /** Every doctor room the socket was in (on disconnect). */
  socketGone(socketId: string, now: Date): void {
    for (const [doctorId, e] of this.doctors) {
      if (e.sockets.has(socketId)) this.left(doctorId, socketId, now);
    }
  }

  isHumanDriven(doctorId: string, now: Date, graceMs: number = HUMAN_GRACE_MS): boolean {
    const e = this.doctors.get(doctorId);
    if (!e) return false;
    if (e.sockets.size > 0) return true;
    return e.lastLeftAt !== null && now.getTime() - e.lastLeftAt < graceMs;
  }

  openViews(doctorId: string): number {
    return this.doctors.get(doctorId)?.sockets.size ?? 0;
  }

  clear(): void {
    this.doctors.clear();
  }
}

/** The server's registry, fed by socket/server.ts. */
export const presence = new PresenceRegistry();
