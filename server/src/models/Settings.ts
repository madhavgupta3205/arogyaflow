import { Schema, model, type InferSchemaType } from 'mongoose';
import { SETTINGS_DEFAULTS as D } from '../config/settingsDefaults.js';

export const SETTINGS_ID = 'global';

const settingsSchema = new Schema(
  {
    _id: { type: String, default: SETTINGS_ID },
    bandPoints: {
      URGENT: { type: Number, default: D.bandPoints.URGENT },
      PRIORITY: { type: Number, default: D.bandPoints.PRIORITY },
      ROUTINE: { type: Number, default: D.bandPoints.ROUTINE },
    },
    agingRate: { type: Number, default: D.agingRate },
    maxWaitMinutes: { type: Number, default: D.maxWaitMinutes },
    reviewInterleave: { type: Number, default: D.reviewInterleave },
    reviewReservationMinutes: { type: Number, default: D.reviewReservationMinutes },
    reviewValidityDays: { type: Number, default: D.reviewValidityDays },
    missedRejoinMinutes: { type: Number, default: D.missedRejoinMinutes },
    rejoinPosition: { type: Number, default: D.rejoinPosition },
    maxRejoins: { type: Number, default: D.maxRejoins },
    followUpLookbackDays: { type: Number, default: D.followUpLookbackDays },
    defaultConsultMinutes: {
      NEW: { type: Number, default: D.defaultConsultMinutes.NEW },
      REVIEW: { type: Number, default: D.defaultConsultMinutes.REVIEW },
    },
    almostTurnThreshold: { type: Number, default: D.almostTurnThreshold },
    opdOpenTime: { type: String, default: D.opdOpenTime },
    opdCloseTime: { type: String, default: D.opdCloseTime },
    registrationCloseTime: { type: String, default: D.registrationCloseTime },
    llmModel: { type: String, default: D.llmModel },
    llmTimeoutMs: { type: Number, default: D.llmTimeoutMs },
    fusionServiceUrl: { type: String, default: D.fusionServiceUrl },
    fusionTimeoutMs: { type: Number, default: D.fusionTimeoutMs },
    ttsOrder: { type: [String], default: () => [...D.ttsOrder] },
    summaryEnabled: { type: Boolean, default: D.summaryEnabled },
    summaryPrefetchOnCall: { type: Boolean, default: D.summaryPrefetchOnCall },
    summaryMaxVisits: { type: Number, default: D.summaryMaxVisits },
    summaryLookbackDays: { type: Number, default: D.summaryLookbackDays },
    summaryTimeoutMs: { type: Number, default: D.summaryTimeoutMs },
    summaryMaxConcurrent: { type: Number, default: D.summaryMaxConcurrent },
    summaryFieldCharLimit: { type: Number, default: D.summaryFieldCharLimit },
  },
  { timestamps: true },
);

export type SettingsDoc = InferSchemaType<typeof settingsSchema>;
export const Settings = model('Settings', settingsSchema);

/** Returns the global Settings document, creating it with §18 defaults if missing. */
export async function getSettings() {
  const doc = await Settings.findOneAndUpdate(
    { _id: SETTINGS_ID },
    { $setOnInsert: { _id: SETTINGS_ID } },
    { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
  ).lean();
  if (!doc) throw new Error('Settings upsert returned no document');
  return doc;
}
