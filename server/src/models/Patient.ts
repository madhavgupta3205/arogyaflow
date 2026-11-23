import { Schema, model, type InferSchemaType } from 'mongoose';
import { GENDERS } from './enums.js';

const patientSchema = new Schema(
  {
    name: { type: String, required: true },
    age: { type: Number, required: true, min: 0 },
    gender: { type: String, enum: GENDERS, required: true },
    phone: { type: String, required: true, index: true },
    /** §16 addition (Prompt 13): demo-mode patient (§19.3); Reset deletes these. */
    isSimulated: { type: Boolean, required: true, default: false, index: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

export type PatientDoc = InferSchemaType<typeof patientSchema>;
export const Patient = model('Patient', patientSchema);
