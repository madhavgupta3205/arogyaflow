import { Schema, model, type InferSchemaType } from 'mongoose';
import { TEST_CATEGORIES, TEST_ORDER_STATUSES } from './enums.js';

const fileSchema = new Schema(
  {
    path: { type: String, required: true },
    mimeType: { type: String, required: true },
    originalName: { type: String, required: true },
    size: { type: Number, required: true },
  },
  { _id: false },
);

const testOrderSchema = new Schema({
  visitId: { type: Schema.Types.ObjectId, ref: 'Visit', required: true, index: true },
  testKey: { type: String, required: true },
  category: { type: String, enum: TEST_CATEGORIES, required: true },
  locationCode: { type: String, required: true },
  /** §16 addition (Prompt 8 review): the visit's token when the test was ordered (T9/T15). */
  token: { type: String, required: true },
  status: { type: String, enum: TEST_ORDER_STATUSES, required: true, default: 'ORDERED' },
  orderedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  orderedAt: { type: Date, required: true },
  note: String,
  files: { type: [fileSchema], default: [] },
  completedBy: { type: Schema.Types.ObjectId, ref: 'User' },
  completedAt: Date,
  resultNote: String,
  cancelReason: String,
  /** §16 addition (Prompt 13): copied from the visit (§19.3); Reset deletes these. */
  isSimulated: { type: Boolean, required: true, default: false, index: true },
});

export type TestOrderDoc = InferSchemaType<typeof testOrderSchema>;
export const TestOrder = model('TestOrder', testOrderSchema);
