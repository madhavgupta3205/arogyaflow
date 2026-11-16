import { Schema, model, type InferSchemaType } from 'mongoose';

// _id = '{date}:{dept}:{NEW|REVIEW}'; atomic $inc for tokens (PRD §16, §12.1).
const counterSchema = new Schema({
  _id: { type: String, required: true },
  seq: { type: Number, required: true, default: 0 },
});

export type CounterDoc = InferSchemaType<typeof counterSchema>;
export const Counter = model('Counter', counterSchema);

export function counterId(date: string, deptCode: string, lane: 'NEW' | 'REVIEW'): string {
  return `${date}:${deptCode}:${lane}`;
}
