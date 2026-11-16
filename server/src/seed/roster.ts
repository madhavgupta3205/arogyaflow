import { istDate } from '../lib/date.js';
import { Doctor } from '../models/Doctor.js';
import { Roster } from '../models/Roster.js';
import { DOCTORS } from './data/doctors.js';

/**
 * PRD §5.4: if no roster exists for `date`, create the default mapping
 * (Sharma→101 … Mehta→301), all AVAILABLE. Returns the number of rows created.
 */
export async function ensureTodayRoster(date: string = istDate()): Promise<number> {
  if (await Roster.exists({ date })) return 0;
  const doctors = await Doctor.find({ name: { $in: DOCTORS.map((d) => d.name) } }).lean();
  const byName = new Map(doctors.map((d) => [d.name, d._id]));
  const rows = DOCTORS.flatMap((d) => {
    const doctorId = byName.get(d.name);
    return doctorId
      ? [
          {
            date,
            doctorId,
            roomCode: d.defaultRoom,
            status: 'AVAILABLE' as const,
            newSinceReview: 0,
          },
        ]
      : [];
  });
  if (rows.length === 0) return 0;
  try {
    await Roster.insertMany(rows, { ordered: false });
  } catch (err) {
    // Another process created it concurrently (unique (date, doctorId)); that's fine.
    if (!(err && typeof err === 'object' && 'code' in err && err.code === 11000)) throw err;
  }
  return rows.length;
}
