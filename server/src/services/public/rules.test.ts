import { describe, expect, it } from 'vitest';
import { SETTINGS_DEFAULTS } from '../../config/settingsDefaults.js';
import { buildRules } from './rules.js';

describe('buildRules (§13 F6, pure)', () => {
  const rules = buildRules(SETTINGS_DEFAULTS);

  it('every rule has English and Hindi title + body', () => {
    expect(rules.length).toBe(10);
    for (const r of rules) {
      for (const t of [r.en.title, r.en.body, r.hi.title, r.hi.body]) expect(t.trim()).not.toBe('');
      expect(r.hi.title + r.hi.body).toMatch(/[ऀ-ॿ]/); // Devanagari
    }
    expect(new Set(rules.map((r) => r.key)).size).toBe(rules.length);
  });

  it('Hindi names the registration counter "पंजीकरण (पर्ची) काउंटर" (approved wording)', () => {
    const hiText = rules.map((r) => `${r.hi.title} ${r.hi.body}`).join('\n');
    expect(hiText).toContain('पंजीकरण (पर्ची) काउंटर');
    expect(hiText).not.toMatch(/पंजीकरण काउंटर/);
  });

  it('states F1–F5, F7, F8 (F6 is the page itself)', () => {
    expect(rules.map((r) => r.mechanism).filter(Boolean)).toEqual([
      'F1',
      'F2',
      'F3',
      'F5',
      'F4',
      'F7',
      'F8',
    ]);
  });

  it('numbers come from Settings', () => {
    const custom = buildRules({
      maxWaitMinutes: 75,
      reviewInterleave: 4,
      missedRejoinMinutes: 20,
      maxRejoins: 2,
      reviewValidityDays: 5,
    });
    const text = (key: string) => {
      const r = custom.find((x) => x.key === key)!;
      return `${r.en.title} ${r.en.body} | ${r.hi.title} ${r.hi.body}`;
    };
    expect(text('MAX_WAIT')).toMatch(/After 75 minutes.*After 75 minutes.*\| 75 मिनट.*75 मिनट/);
    expect(text('REVIEW_INTERLEAVE')).toMatch(/every 4 new.*\| हर 4 नए/);
    expect(text('MISSED')).toMatch(/within 20 minutes.*2 times.*\| .*20 मिनट.*2 बार/);
    expect(text('REVIEW_VALIDITY')).toMatch(/valid for 5 days.*5 दिन/);
    expect(JSON.stringify(rules)).toContain('After 90 minutes');
    expect(JSON.stringify(rules)).toContain('You can do this once.');
  });
});
