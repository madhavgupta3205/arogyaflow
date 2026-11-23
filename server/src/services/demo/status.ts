import { Visit } from '../../models/Visit.js';
import { Patient } from '../../models/Patient.js';
import { DEFAULT_DEMO_CONFIG, PRELOAD_COUNT } from './config.js';
import type { DemoEngine } from './engine.js';
import { datasetPairs } from './files.js';

/** Who acts for a doctor right now (shown on the Demo page). */
export type Driver = 'HUMAN' | 'BOT' | 'NOT_ACTING' | 'NO_BOTS';

export function driverOf(d: {
  humanDriven: boolean;
  status: string;
  running: boolean;
  autoDoctors: boolean;
}): Driver {
  if (d.humanDriven) return 'HUMAN';
  if (!d.running || !d.autoDoctors) return 'NO_BOTS';
  if (d.status === 'BREAK' || d.status === 'OFF_DUTY') return 'NOT_ACTING';
  return 'BOT';
}

/** §17.10 GET /demo/status */
export async function demoStatus(engine: DemoEngine, now: Date) {
  const [byStatus, patients, doctors, close] = await Promise.all([
    Visit.aggregate<{ _id: string; n: number }>([
      { $match: { isSimulated: true } },
      { $group: { _id: '$status', n: { $sum: 1 } } },
    ]),
    Patient.countDocuments({ isSimulated: true }),
    engine.doctorSnapshots(now),
    engine.afterClose(now),
  ]);
  const config = engine.currentConfig;
  const visits = Object.fromEntries(byStatus.map((r) => [r._id, r.n]));
  return {
    running: engine.isRunning,
    startedAt: engine.since?.toISOString() ?? null,
    config,
    defaults: DEFAULT_DEMO_CONFIG,
    preloadCount: PRELOAD_COUNT,
    preload: engine.preload,
    activity: engine.activity,
    errors: engine.errors,
    simulated: {
      patients,
      visits: Object.values(visits).reduce((a, b) => a + b, 0),
      byStatus: visits,
    },
    doctors: doctors.map((d) => ({
      doctorId: d.doctorId,
      name: d.name,
      dept: d.dept,
      roomCode: d.roomCode,
      status: d.status,
      token: d.token,
      patientSimulated: d.active?.isSimulated ?? null,
      driver: driverOf({
        humanDriven: d.humanDriven,
        status: d.status,
        running: engine.isRunning,
        autoDoctors: config.autoDoctors,
      }),
    })),
    datasetPairs: datasetPairs().length,
    ...close,
  };
}
