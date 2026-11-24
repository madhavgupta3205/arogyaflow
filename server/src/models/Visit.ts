import { Schema, model, type InferSchemaType } from 'mongoose';
import {
  BANDS,
  CONFIDENCES,
  DEPT_CODES,
  FUSION_STATUSES,
  LANES,
  LLM_STATUSES,
  VISIT_OUTCOMES,
  VISIT_STATUSES,
  VISIT_TAGS,
} from './enums.js';

const triageSchema = new Schema(
  {
    chips: { type: [String], default: [] },
    freeText: String,
    duration: { type: String, required: true },
    severity: { type: String, required: true },
    symptoms: { type: [String], default: [] },
    redFlags: { type: [String], default: [] },
    reasons: { type: [String], default: [] },
    suggestedBand: { type: String, enum: BANDS, required: true },
    confidence: { type: String, enum: CONFIDENCES, required: true },
    llmStatus: { type: String, enum: LLM_STATUSES, required: true },
    llmRaw: Schema.Types.Mixed,
    summaryEn: String,
    changedByStaff: { type: Boolean, required: true, default: false },
    changeReason: String,
    ms: { type: Number, required: true, default: 0 },
  },
  { _id: false },
);

const notesSchema = new Schema(
  { chiefComplaint: String, notes: String, advice: String },
  { _id: false },
);

const fusionSourceSchema = new Schema(
  {
    orderId: { type: String, required: true },
    filename: { type: String, required: true },
    mimeType: { type: String, required: true },
  },
  { _id: false },
);

const fusionSchema = new Schema(
  {
    imagePath: { type: String, required: true },
    metrics: {
      entropy: Number,
      ssim: Number,
      mutualInformation: Number,
      qabf: Number,
    },
    model: String,
    ms: Number,
    /** Unique per run: the client keys the fused-image cache on it, so a re-run never
     *  shows an older image (a timestamp could repeat under the demo/test clock). */
    runId: String,
    /** The exact MRI and PET files this image was fused from (§9.5 "first image"). */
    sources: {
      type: new Schema(
        {
          mri: { type: fusionSourceSchema, required: true },
          pet: { type: fusionSourceSchema, required: true },
        },
        { _id: false },
      ),
    },
  },
  { _id: false },
);

/** One ended consult (approved §16 addition, Prompt 13 review): appended on Complete,
 *  Order tests or Refer in either lane, never cleared, so a review keeps the first
 *  consult's times (§7.7 estimates and §20.2 consult time read these). */
const consultEntrySchema = new Schema(
  {
    lane: { type: String, enum: LANES, required: true },
    startAt: { type: Date, required: true },
    endAt: { type: Date, required: true },
    doctorId: { type: Schema.Types.ObjectId, ref: 'Doctor', required: true },
  },
  { _id: false },
);

const visitSchema = new Schema(
  {
    publicId: { type: String, required: true, unique: true },
    patientId: { type: Schema.Types.ObjectId, ref: 'Patient', required: true, index: true },
    deptCode: { type: String, enum: DEPT_CODES, required: true },
    lane: { type: String, enum: LANES, required: true },
    status: { type: String, enum: VISIT_STATUSES, required: true },
    outcome: { type: String, enum: VISIT_OUTCOMES },
    token: String,
    reviewToken: String,
    /** IST date of the review check-in, the day `reviewToken` was issued (approved §16
     *  addition, Prompt 13 review); `date` stays the first registration date. */
    reviewDate: { type: String, match: /^\d{4}-\d{2}-\d{2}$/ },
    date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    band: { type: String, enum: BANDS, required: true },
    tags: { type: [{ type: String, enum: VISIT_TAGS }], default: [] },
    triage: { type: triageSchema, required: true },

    arrivalAt: { type: Date, required: true },
    calledAt: Date,
    consultStartAt: Date,
    consultEndAt: Date,
    consults: { type: [consultEntrySchema], default: [] },
    doctorId: { type: Schema.Types.ObjectId, ref: 'Doctor' },
    roomCode: String,

    missedAt: Date,
    rejoinCount: { type: Number, required: true, default: 0 },
    /** Patients still to be called before this rejoined visit (§7.4); decremented on each claim. */
    rejoinPosition: Number,
    /** Orders several rejoined visits (approved §16 addition, Prompt 2). */
    rejoinedAt: Date,

    preferredDoctorId: { type: Schema.Types.ObjectId, ref: 'Doctor' },
    reviewReservedUntil: Date,
    reviewValidUntil: Date,

    referredFromVisitId: { type: Schema.Types.ObjectId, ref: 'Visit' },
    referredToVisitId: { type: Schema.Types.ObjectId, ref: 'Visit' },

    consult: { type: notesSchema, default: () => ({}) },
    review: { type: notesSchema, default: () => ({}) },

    fusionStatus: {
      type: String,
      enum: FUSION_STATUSES,
      required: true,
      default: 'NOT_APPLICABLE',
    },
    fusion: fusionSchema,

    isSimulated: { type: Boolean, required: true, default: false },
  },
  { timestamps: true },
);
visitSchema.index({ deptCode: 1, status: 1, lane: 1 });
visitSchema.index({ date: 1, deptCode: 1 });
visitSchema.index({ deptCode: 1, 'consults.endAt': -1 });
// A token is never stored twice on one day (Prompt 13 review); `nextToken` users retry
// on the next counter value when they hit these (`withFreshToken`).
visitSchema.index(
  { date: 1, token: 1 },
  { unique: true, partialFilterExpression: { token: { $exists: true } } },
);
visitSchema.index(
  { reviewDate: 1, reviewToken: 1 },
  {
    unique: true,
    partialFilterExpression: { reviewDate: { $exists: true }, reviewToken: { $exists: true } },
  },
);

export type VisitDoc = InferSchemaType<typeof visitSchema>;
export const Visit = model('Visit', visitSchema);
