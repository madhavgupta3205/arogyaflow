import { Schema, model, type InferSchemaType } from 'mongoose';
import { DEPT_CODES, FLOORS, ROOM_TYPES } from './enums.js';

const roomSchema = new Schema({
  code: { type: String, required: true, unique: true },
  name: { type: String, required: true },
  nameHi: { type: String, required: true },
  type: { type: String, enum: ROOM_TYPES, required: true },
  deptCode: { type: String, enum: DEPT_CODES },
  floor: { type: String, enum: FLOORS, required: true },
  mapX: Number,
  mapY: Number,
});

export type RoomDoc = InferSchemaType<typeof roomSchema>;
export const Room = model('Room', roomSchema);
