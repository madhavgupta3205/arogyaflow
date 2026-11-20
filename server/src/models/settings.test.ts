import { describe, expect, it } from 'vitest';
import { SETTINGS_DEFAULTS } from '../config/settingsDefaults.js';
import { useMemoryMongo } from '../test/memoryMongo.js';
import { Settings, getSettings } from './Settings.js';

useMemoryMongo();

describe('getSettings', () => {
  it('creates the global document with every §18 + §8A.12 default', async () => {
    const s = await getSettings();
    expect(s._id).toBe('global');
    for (const [key, value] of Object.entries(SETTINGS_DEFAULTS)) {
      expect(s[key as keyof typeof s], key).toEqual(value);
    }
    expect(s.llmModel).toBe('llama3.2:3b');
    expect(s.summaryTimeoutMs).toBe(25000);
  });

  it('is idempotent and keeps edited values', async () => {
    await getSettings();
    await Settings.updateOne({ _id: 'global' }, { $set: { maxWaitMinutes: 120 } });
    const s = await getSettings();
    expect(s.maxWaitMinutes).toBe(120);
    expect(await Settings.countDocuments()).toBe(1);
  });
});
