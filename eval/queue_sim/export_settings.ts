/**
 * Writes eval/queue_sim/settings.json from the server's Settings defaults (PRD §18), so the
 * simulation never copies a number by hand. Run: npm run eval:queue (or tsx this file).
 */
import { writeFileSync } from 'node:fs';
import { SETTINGS_DEFAULTS as D } from '../../server/src/config/settingsDefaults.js';

export const SIM_SETTINGS = {
  source:
    'server/src/config/settingsDefaults.ts (PRD §18), written by eval/queue_sim/export_settings.ts',
  bandPoints: { ...D.bandPoints },
  agingRate: D.agingRate,
  maxWaitMinutes: D.maxWaitMinutes,
  reviewInterleave: D.reviewInterleave,
  reviewReservationMinutes: D.reviewReservationMinutes,
  rejoinPosition: D.rejoinPosition,
  defaultConsultMinutes: { ...D.defaultConsultMinutes },
  opdOpenTime: D.opdOpenTime,
  registrationCloseTime: D.registrationCloseTime,
  opdCloseTime: D.opdCloseTime,
};

const out = new URL('./settings.json', import.meta.url);
writeFileSync(out, JSON.stringify(SIM_SETTINGS, null, 2) + '\n');
console.log(`Wrote ${out.pathname}`);
