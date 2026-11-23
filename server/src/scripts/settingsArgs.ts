// Parses `key=value` arguments for `npm run settings -w server` (pure, tested).
import { SETTINGS_DEFAULTS } from '../config/settingsDefaults.js';

const TIME_KEYS = new Set(['opdOpenTime', 'opdCloseTime', 'registrationCloseTime']);
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

export type SettingKey = keyof typeof SETTINGS_DEFAULTS;

/**
 * `opdCloseTime=23:59` → { opdCloseTime: '23:59' }. `key=default` restores the §18
 * default. Numbers and booleans follow the default's type; objects and arrays take JSON.
 * Throws with a readable message on an unknown key or a bad value.
 */
export function parseSettingArgs(args: string[]): Partial<Record<SettingKey, unknown>> {
  const out: Partial<Record<SettingKey, unknown>> = {};
  for (const arg of args) {
    const eq = arg.indexOf('=');
    if (eq <= 0) throw new Error(`Expected key=value, got "${arg}"`);
    const key = arg.slice(0, eq) as SettingKey;
    const raw = arg.slice(eq + 1);
    if (!(key in SETTINGS_DEFAULTS)) throw new Error(`Unknown setting "${key}"`);
    const def: unknown = SETTINGS_DEFAULTS[key];
    if (raw === 'default') {
      out[key] = def;
      continue;
    }
    if (TIME_KEYS.has(key)) {
      if (!HHMM.test(raw)) throw new Error(`${key} must be HH:MM (24 h), got "${raw}"`);
      out[key] = raw;
    } else if (typeof def === 'number') {
      const n = Number(raw);
      if (!Number.isFinite(n)) throw new Error(`${key} must be a number, got "${raw}"`);
      out[key] = n;
    } else if (typeof def === 'boolean') {
      if (raw !== 'true' && raw !== 'false') throw new Error(`${key} must be true or false`);
      out[key] = raw === 'true';
    } else if (typeof def === 'string') {
      out[key] = raw;
    } else {
      try {
        out[key] = JSON.parse(raw);
      } catch {
        throw new Error(`${key} must be JSON, got "${raw}"`);
      }
    }
  }
  return out;
}
