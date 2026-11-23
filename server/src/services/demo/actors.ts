// The accounts the demo bots act as (§19.2). Staff-desk and diagnostics bots have their
// own users, so the Audit page says "Demo bot (staff desk)" rather than a real person.
// Bot doctors act as the doctor's own user: the state machine only lets the doctor who
// called a patient act on them. The bot users get a random password nobody knows.
import { randomBytes } from 'node:crypto';
import { hashPassword } from '../../auth/password.js';
import { User } from '../../models/User.js';
import type { Actor } from '../visits/common.js';

export const BOT_STAFF_EMAIL = 'demo-staff@arogya.demo';
export const BOT_TECH_EMAIL = 'demo-tech@arogya.demo';

async function upsertBot(
  email: string,
  role: 'STAFF' | 'TECHNICIAN',
  name: string,
): Promise<Actor> {
  const found = await User.findOne({ email }, { _id: 1, role: 1 }).lean();
  if (found) return { userId: found._id, role };
  const passwordHash = await hashPassword(randomBytes(24).toString('hex'));
  try {
    const u = await User.create({ email, role, name, passwordHash });
    return { userId: u._id, role };
  } catch {
    // Two first calls racing: the unique email index lets one win.
    const again = await User.findOne({ email }, { _id: 1 }).lean();
    if (!again) throw new Error(`Could not create ${email}`);
    return { userId: again._id, role };
  }
}

export interface BotActors {
  staff: Actor;
  tech: Actor;
}

export async function ensureBotActors(): Promise<BotActors> {
  const [staff, tech] = await Promise.all([
    upsertBot(BOT_STAFF_EMAIL, 'STAFF', 'Demo bot (staff desk)'),
    upsertBot(BOT_TECH_EMAIL, 'TECHNICIAN', 'Demo bot (diagnostics)'),
  ]);
  return { staff, tech };
}
