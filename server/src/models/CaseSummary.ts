import { Schema, model, type InferSchemaType } from 'mongoose';
import { SUMMARY_STATUSES } from './enums.js';

// PRD §8A.12 (§16 addition).
const caseSummarySchema = new Schema(
  {
    visitId: { type: Schema.Types.ObjectId, ref: 'Visit', required: true, unique: true },
    patientId: { type: Schema.Types.ObjectId, ref: 'Patient', required: true },
    doctorId: { type: Schema.Types.ObjectId, ref: 'Doctor' },
    status: { type: String, enum: SUMMARY_STATUSES, required: true },
    inputHash: { type: String, required: true },
    includedVisitIds: [{ type: Schema.Types.ObjectId, ref: 'Visit' }],
    refMap: { type: Map, of: Schema.Types.ObjectId, default: () => new Map() }, // { V1: visitId, … }
    facts: {
      counts: { type: Schema.Types.Mixed, default: () => ({}) },
      timeline: { type: [Schema.Types.Mixed], default: [] },
      tests: { type: [Schema.Types.Mixed], default: [] },
      openItems: { type: [Schema.Types.Mixed], default: [] },
    },
    llm: {
      type: new Schema(
        {
          overview: String,
          keyPoints: [Schema.Types.Mixed],
          recurringIssues: [Schema.Types.Mixed],
          advice: [Schema.Types.Mixed],
          notRecorded: [Schema.Types.Mixed],
        },
        { _id: false },
      ),
    },
    droppedItems: { type: Number, required: true, default: 0 },
    model: String,
    ms: Number,
    feedback: {
      type: new Schema(
        {
          helpful: { type: Boolean, required: true },
          reason: String,
          at: { type: Date, required: true },
        },
        { _id: false },
      ),
    },
    isSimulated: { type: Boolean, required: true, default: false },
  },
  { timestamps: true },
);

export type CaseSummaryDoc = InferSchemaType<typeof caseSummarySchema>;
export const CaseSummary = model('CaseSummary', caseSummarySchema);
