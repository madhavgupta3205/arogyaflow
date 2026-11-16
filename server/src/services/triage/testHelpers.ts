// Test helpers for triage (not imported by production code).
import { runTriage } from './triageService.js';
import type { ChipKey, RedFlagKey, SignalKey, TriageFacts, TriageInput } from './types.js';

export function input(p: Partial<TriageInput> = {}): TriageInput {
  return { age: 30, chips: [], duration: '1–3 days', severity: 'Mild', ...p };
}

export const triage = (p: Partial<TriageInput> = {}) => runTriage(input(p));

export function facts(
  p: Partial<Omit<TriageFacts, 'symptoms' | 'signals' | 'directRedFlags'>> & {
    symptoms?: ChipKey[];
    signals?: SignalKey[];
    directRedFlags?: RedFlagKey[];
  } = {},
): TriageFacts {
  return {
    age: p.age ?? 30,
    duration: p.duration ?? '1–3 days',
    severity: p.severity ?? 'Mild',
    symptoms: new Set(p.symptoms ?? []),
    signals: new Set(p.signals ?? []),
    directRedFlags: new Set(p.directRedFlags ?? []),
  };
}
