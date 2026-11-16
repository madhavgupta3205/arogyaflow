import { Schema, model, type InferSchemaType } from 'mongoose';
import { DEPT_CODES } from './enums.js';

const departmentSchema = new Schema({
  code: { type: String, enum: DEPT_CODES, required: true, unique: true },
  name: { type: String, required: true },
  nameHi: { type: String, required: true },
});

export type DepartmentDoc = InferSchemaType<typeof departmentSchema>;
export const Department = model('Department', departmentSchema);
