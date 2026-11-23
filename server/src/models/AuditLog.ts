import { Schema, model, type InferSchemaType } from 'mongoose';
import { AUDIT_ACTIONS, ROLES } from './enums.js';

const auditLogSchema = new Schema({
  at: { type: Date, required: true, default: () => new Date() },
  actorUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  actorRole: { type: String, enum: ROLES, required: true },
  action: { type: String, enum: AUDIT_ACTIONS, required: true },
  visitId: { type: Schema.Types.ObjectId, ref: 'Visit' },
  details: { type: Schema.Types.Mixed, default: () => ({}) },
  reason: String,
  /** §16 addition (Prompt 13): the entry is about a simulated visit (§19.3). */
  isSimulated: { type: Boolean, required: true, default: false, index: true },
});
auditLogSchema.index({ at: -1 });

export type AuditLogDoc = InferSchemaType<typeof auditLogSchema>;
export const AuditLog = model('AuditLog', auditLogSchema);
