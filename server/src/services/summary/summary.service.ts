// PRD §8A: the case history card. Prompt 12 (phase 1) builds only the structured part
// from the records (§8A.4 input → §8A.5 facts), computed on every request so it is never
// out of date. The AI layer (§8A.6–§8A.9: LLM, validation, CaseSummary cache, prefetch,
// queue, summary:changed) is Phase 2: it will fill `summary` and `stale` in this response
// and reuse `buildSummaryInput` / `buildFacts` unchanged.
import { getSettings } from '../../models/Settings.js';
import { buildSummaryInput, loadSummarySource } from './buildInput.js';
import { buildFacts } from './facts.js';
import type { Facts } from './types.js';

/** §17 GET /visits/:id/summary (shape of §8A.12, plus the code-built `facts`). */
export interface CaseHistoryResponse {
  /** No includable previous visit: "First visit — no previous records." (E30). */
  firstVisit: boolean;
  facts: Facts | null;
  /** Phase 2 (LLM summary). Always null for now. */
  summary: null;
  /** Phase 2 ("Out of date"). Always false: facts are rebuilt on every request. */
  stale: false;
}

export async function getCaseHistory(visitId: string, now: Date): Promise<CaseHistoryResponse> {
  const [src, settings] = await Promise.all([loadSummarySource(visitId), getSettings()]);
  const built = buildSummaryInput(src, settings, now);
  return {
    firstVisit: built.firstVisit,
    facts: built.firstVisit ? null : buildFacts(built),
    summary: null,
    stale: false,
  };
}
