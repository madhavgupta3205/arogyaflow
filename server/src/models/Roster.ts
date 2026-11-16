import { Schema, model, type InferSchemaType } from 'mongoose';
import { DOCTOR_STATUSES } from './enums.js';

const rosterSchema = new Schema({
  date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
  doctorId: { type: Schema.Types.ObjectId, ref: 'Doctor', required: true },
  roomCode: { type: String, required: true },
  status: { type: String, enum: DOCTOR_STATUSES, required: true, default: 'AVAILABLE' },
  newSinceReview: { type: Number, required: true, default: 0 },
});
rosterSchema.index({ date: 1, doctorId: 1 }, { unique: true });
rosterSchema.index({ date: 1, roomCode: 1 }, { unique: true });

export type RosterDoc = InferSchemaType<typeof rosterSchema>;
export const Roster = model('Roster', rosterSchema);
