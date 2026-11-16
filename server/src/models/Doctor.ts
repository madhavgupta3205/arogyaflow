import { Schema, model, type InferSchemaType } from 'mongoose';
import { DEPT_CODES } from './enums.js';

const doctorSchema = new Schema({
  name: { type: String, required: true },
  deptCode: { type: String, enum: DEPT_CODES, required: true },
  userId: { type: Schema.Types.ObjectId, ref: 'User' },
});

export type DoctorDoc = InferSchemaType<typeof doctorSchema>;
export const Doctor = model('Doctor', doctorSchema);
