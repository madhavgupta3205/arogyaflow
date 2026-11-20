# Triage LLM benchmark (Prompt 9)

2026-11-20 · Apple M2, 8 GB RAM, macOS 27.0.0 · Ollama 0.40.16 · `npm run bench:triage`

**Recommendation: `llama3.2:3b` with the `vocab` prompt.** Rule (decision 2026-11-20): among the runs with median ≤ 3 s and p95 ≤ 6 s on this Mac (§8.7, §8.10), the highest **red-flag recall of the LLM itself**, then pipeline symptom exact, then F1, then the lower p95. The LLM is the safety net for red flags the keywords miss, and a missed emergency is the costliest error, so red flags come before symptom accuracy. Set as Settings `llmModel` and `SERVER_PROMPT` in llm.ts.

Machine load (1-min load average) during the latest run (2026-11-20 vocab re-run): 2.8 at the start, 1.9 at the end. Latency on this 8 GB Mac depends on what else is running; the Run column says which run measured each row.

| Model | Symptom exact | Symptom F1 | Pipeline symptom exact | LLM red-flag recall | False red flags | Pipeline red-flag recall | Invalid JSON | Summary dropped | Errors | Median | p95 | > 3 s | > 6 s | §25.3 same band | Run |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| keywords only (no LLM) | 70% | 0.90 | 70% | 83.3% | 0 | 83.3% | — | — | — | 0 ms | 2 ms | — | — | 80% | 2026-11-20 vocab re-run |
| qwen2.5:3b · plain | 63.3% | 0.82 | 70% | 66.7% | 5 | 100% | 0% | 33.3% * | 0 | 1.82 s | 4.43 s | 6.7% | 6.7% | 90% | 2026-11-20 full run |
| qwen2.5:3b · vocab | 73.3% | 0.90 | 83.3% | 50% | 7 | 100% | 0% | 10% | 0 | 1.44 s | 1.99 s | 0% | 0% | 90% | 2026-11-20 vocab re-run |
| llama3.2:3b · plain | 60% | 0.79 | 63.3% | 100% | 10 | 100% | 0% | 43.3% * | 0 | 1.82 s | 2.48 s | 3.3% | 0% | 100% | 2026-11-20 full run |
| llama3.2:3b · vocab | 56.7% | 0.83 | 70% | 100% | 7 | 100% | 0% | 0% | 0 | 1.54 s | 1.98 s | 0% | 0% | 90% | 2026-11-20 vocab re-run |
| phi3:mini · plain | 46.7% | 0.67 | 63.3% | 41.7% | 3 | 100% | 0% | 53.3% * | 0 | 2.64 s | 3.26 s | 23.3% | 0% | 70% | 2026-11-20 full run |
| phi3:mini · vocab | 50% | 0.72 | 60% | 50% | 2 | 100% | 0% | 60% * | 0 | 2.88 s | 3.50 s | 36.7% | 0% | 90% | 2026-11-20 full run |

\* Summary dropped measured with an earlier guard (chips + keywords), not re-run with the current one (merged facts).

Per language (LLM symptom exact match): **keywords only (no LLM)** en 70% · hinglish 70% · hi 70%; **qwen2.5:3b · plain** en 80% · hinglish 50% · hi 60%; **qwen2.5:3b · vocab** en 80% · hinglish 80% · hi 60%; **llama3.2:3b · plain** en 80% · hinglish 40% · hi 60%; **llama3.2:3b · vocab** en 80% · hinglish 30% · hi 60%; **phi3:mini · plain** en 90% · hinglish 0% · hi 50%; **phi3:mini · vocab** en 90% · hinglish 20% · hi 40%.

Eligible (median ≤ 3 s, p95 ≤ 6 s): qwen2.5:3b · plain, qwen2.5:3b · vocab, llama3.2:3b · plain, llama3.2:3b · vocab, phi3:mini · plain, phi3:mini · vocab.

## Method
- 30 sentences: 10 scenarios × English, Hinglish and Hindi (`cases.json`); 4 scenarios (12 sentences) carry red flags (RESPIRATORY, BITE, ACTIVE_SEIZURE, PREGNANCY_DANGER). **The set is still author-written**: not doctor-labelled, doctor validation pending (§25.2). No scenario shares a red flag or two symptoms with a few-shot example in llm.ts (checked by `cases.test.ts`).
- Each model runs alone (every other model unloaded first) through the server's own extractor (`server/src/services/triage/llm.ts`: same system prompt, 6 few-shot examples, JSON-schema `format`, temperature 0, keep_alive 30m). One warm-up request first, then each sentence once. Per-call timeout 30 s so the true latency is measured (the server gives up at Settings `llmTimeoutMs`, 6 s, and falls back to rules).
- Two prompt variants per model (`PromptOptions` in llm.ts): **plain** lists each key with its English and Hindi label; **vocab** also lists up to 4 romanised phrases per key from the keyword config (`keywords.ts`, written before this benchmark).
- **Symptom exact**: the LLM's §8.3 chip keys equal the expected set (OTHER and §8.5 signal keys such as SWEATING are not scored). **F1**: micro over all sentences. **Pipeline symptom exact**: the same check on the merged symptoms (keywords ∪ LLM) the rules actually see.
- **LLM red-flag recall**: expected red flags the LLM itself returned. **False red flags**: returned flags that are neither expected nor clinically acceptable for that sentence. **Pipeline red-flag recall**: red flags after the full §8.4 pipeline (keywords ∪ LLM, then the §8.5 rules) — what the Staff Desk would show.
- **Invalid JSON**: replies that are not JSON or fail the §8.7 zod schema. **Errors**: HTTP errors or timeouts; a model with any is marked ⚠, and each such call counts as the full 30 s call timeout in Median, p95, > 3 s and > 6 s (`stats.ts`).
- **Summary dropped**: % of the valid LLM summaries the pipeline's summary guard (`summaryGuard.ts`) dropped because they name a symptom, signal or red flag that is not in the merged triage facts (chips ∪ keyword hits ∪ LLM-extracted, red flags after the rules) or the check-only vocabulary hits on the free text; the Doctor View then uses its deterministic prefill.
- **Run**: rows are kept across partial re-runs (`--merge`); each row says which run measured it.
- **§25.3 same band**: % of the 10 scenarios whose pipeline band is identical across the three phrasings (red flag counts as one band).
- "keywords only (no LLM)" is the pipeline with the LLM SKIPPED, the baseline the LLM must improve on.

## Not run
- `qwen2.5:7b`: not installed and deliberately not pulled (decision 2026-11-19). It is a ~4.7 GB download, and on this 8 GB M2 it would share memory with MongoDB, the dev servers, the browser and the fusion service, so it is unlikely to meet the 3 s median.

Files: `benchmark_cases.csv` (one row per run × sentence, with outputs), `benchmark_summary.csv`.

## Findings (hand-written, 2026-11-20; kept across regenerations, not written by the script)
- **Choice: `llama3.2:3b` + `vocab` prompt**, by the new rule (decision 2026-11-20): LLM red-flag recall first, then pipeline symptom exact, F1, p95, within median ≤ 3 s and p95 ≤ 6 s. **Why red flags first:** the LLM is the safety net for red flags the keywords miss ("a snake *bit*", "fits *right now*", "seene mein *bahut tez* dard"), and a missed emergency is the costliest error. A wrong symptom costs a few minutes of a doctor's correction; a missed emergency can cost a life. llama3.2:3b returned all 12 expected red flags itself (qwen2.5:3b: 6). llama · plain also has 100% recall but loses on pipeline symptom exact (63.3% vs 70%); on LLM symptom exact it is one sentence ahead (60% vs 56.7%), which is noise on 30 sentences. Settings `llmModel` is back to `llama3.2:3b`; `SERVER_PROMPT` stays `vocab`.
- **The price:** qwen2.5:3b · vocab is better on symptoms (73.3% LLM, 83.3% pipeline, Hinglish 80% vs llama's 30%). llama's own Hinglish symptom extraction is weak; the keywords fill much of it (pipeline 70%). llama still raises false red flags (7 in 30, e.g. POISONING / SELF_HARM / HEAD_INJURY_SEVERE on the Hindi snake bite). They only raise urgency, and staff confirm every red flag (§8.9).
- **Vocab re-run (2026-11-20, after the guard change):** only the two vocab configurations were re-run (`--merge` keeps the other rows; the Run column says which run measured each row). Temperature 0 gave the same extractions, so every accuracy figure is unchanged; latency was lower (load 2.8 → 1.9: llama median 1.54 s, p95 1.98 s). Rows marked * still show summary-dropped under the earlier guard.
- **Summary guard against the merged facts: llama 0/30 dropped, qwen 3/30 (10%)** (was 30% / 33.3% against chips + keywords). The faithful summaries the old guard dropped ("knee pain" for "knees hurting", "snake bite" for "a snake bit") are now kept. qwen's 3 drops are real mismatches: "knee pain" when it extracted STOMACH_PAIN, "swelling" for the Hindi snake bite without SWELLING extracted, and "ongoing" for the seizure without the ONGOING signal.
- **What the guard no longer catches:** a summary that repeats an invention the LLM also put into its extraction. Examples: qwen's "chest pain" for *sir dard* (it extracted CHEST_PAIN), llama's "possible poisoning" on the snake bite (it extracted POISONING). It also accepts a summary that echoes a rule result: llama's "heavy bleeding" where the patient only said "khoon aa raha" passes because the rules raise SEVERE_BLEEDING from BLEEDING + severity Severe. The guard now checks that the summary agrees with the triage facts, not that every fact was said. Such inventions are visible in the triage card's symptoms and red flags, which staff confirm.
- **Invented durations are not caught** by any guard: "for 35 days" for "saat mahine ki pregnant", "for 1 day" for "subah se".
- **The set is still author-written** (30 sentences, not doctor-labelled; §25.2 doctor validation pending). Models and prompt variants were compared on this same set, so the numbers may be optimistic; one sentence = 3.3%.
