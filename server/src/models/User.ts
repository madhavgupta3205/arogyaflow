import { Schema, model, type InferSchemaType, type Types } from 'mongoose';
import { ROLES, type Role } from './enums.js';

const userSchema = new Schema({
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  passwordHash: { type: String, required: true, select: false },
  role: { type: String, enum: ROLES, required: true },
  name: { type: String, required: true },
  doctorId: { type: Schema.Types.ObjectId, ref: 'Doctor' },
});

export type UserDoc = InferSchemaType<typeof userSchema>;
export const User = model('User', userSchema);

export interface PublicUser {
  id: string;
  email: string;
  role: Role;
  name: string;
  doctorId?: string;
}

/** User shape safe to send to clients (never includes passwordHash). */
export function toPublicUser(u: {
  _id: Types.ObjectId;
  email: string;
  role: Role;
  name: string;
  doctorId?: Types.ObjectId | null;
}): PublicUser {
  return {
    id: u._id.toString(),
    email: u.email,
    role: u.role,
    name: u.name,
    ...(u.doctorId ? { doctorId: u.doctorId.toString() } : {}),
  };
}
