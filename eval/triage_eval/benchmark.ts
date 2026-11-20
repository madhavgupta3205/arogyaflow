// Prompt 9 / PRD §8.7, §8.10, §25.3: benchmark the triage LLM step on this Mac.
//
//   npm run bench:triage                      # qwen2.5:3b, llama3.2:3b, phi3:mini, qwen2.5:7b (if installed)
//   npm run bench:triage -- --models a,b      # other Ollama models
//   npm run bench:triage -- --models a,b --variants vocab --merge --run "vocab re-run"
//       # re-run some configurations; --merge keeps the other rows of the existing results
//
// Runs the 30 sentences in cases.json (10 scenarios × en / Hinglish / Hindi) through the
// SAME extractor and prompt the server uses (server/src/services/triage/llm.ts), then
// through the full §8.4 pipeline (keywords + LLM + rules). No Mongo needed. Writes
// results/benchmark_cases.csv, results/benchmark_summary.csv and results/REPORT.md.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import { performance } from 'node:perf_hooks';
import {
  SERVER_PROMPT,
  createOllamaExtractor,
  warmUpLlm,
  type PromptOptions,
} from '../../server/src/services/triage/llm.js';
import { warmUpKeywords } from '../../server/src/services/triage/keywords.js';
import { llmExtractionSchema } from '../../server/src/services/triage/schema.js';
import { runTriage } from '../../server/src/services/triage/triageService.js';
import {
  CHIP_KEYS,
  RED_FLAG_KEYS,
  type ChipKey,
  type Duration,
  type LlmOutcome,
  type RedFlagKey,
  type Severity,
} from '../../server/src/services/triage/types.js';
import { isCallError, latencyStats, parseCsv, recommend, type Outcome } from './stats.js';

const DEFAULT_MODELS = ['qwen2.5:3b', 'llama3.2:3b', 'phi3:mini', 'qwen2.5:7b'];
const BASE_URL = process.env.OLLAMA_URL ?? 'http://localhost:11434';
/** Long, so true latency is measured; the server's own limit is Settings llmTimeoutMs (6 s). */
const CALL_TIMEOUT_MS = 30_000;
/** §8.7 / §8.10 limits a model must meet to be recommended. */
const MAX_MEDIAN_MS = 3000;
const MAX_P95_MS = 6000;
const KEYWORDS_ONLY = 'keywords only (no LLM)';
/** The summary guard this script measures (summaryGuard.ts, decision 2026-11-20). */
const GUARD = 'merged facts';
/** Prompt variants (llm.ts PromptOptions): plain keys, or keys + keyword vocabulary. */
const VARIANTS: { id: string; prompt: PromptOptions }[] = [
  { id: 'plain', prompt: { vocabulary: false } },
  { id: 'vocab', prompt: { vocabulary: true } },
];

interface Case {
  id: string;
  scenario: string;
  topic: string;
  lang: 'en' | 'hinglish' | 'hi';
  text: string;
  age: number;
  duration: Duration;
  severity: Severity;
  expectedSymptoms: ChipKey[];
  expectedRedFlags: RedFlagKey[];
  acceptableExtraRedFlags: RedFlagKey[];
}

interface Row {
  model: string;
  c: Case;
  outcome: Outcome;
  error: string;
  ms: number | null;
  llmSymptoms: ChipKey[];
  llmRedFlags: RedFlagKey[];
  summary: string;
  /** The pipeline dropped the LLM summary (summary guard, Prompt 9 review). */
  summaryDropped: boolean;
  symptomsExact: boolean;
  pipelineSymptoms: ChipKey[];
  pipelineExact: boolean;
  pipelineRedFlags: RedFlagKey[];
  band: string;
  confidence: string;
}

const here = (p: string) => new URL(p, import.meta.url);
const { cases } = JSON.parse(readFileSync(here('./cases.json'), 'utf8')) as { cases: Case[] };

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const scored = (keys: readonly string[]): ChipKey[] =>
  CHIP_KEYS.filter((k) => k !== 'OTHER' && keys.includes(k));
const flags = (keys: readonly string[]): RedFlagKey[] =>
  RED_FLAG_KEYS.filter((k) => keys.includes(k));
const sameSet = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((x) => b.includes(x));

async function installedModels(): Promise<string[]> {
  const res = await fetch(`${BASE_URL}/api/tags`);
  if (!res.ok) throw new Error(`Ollama /api/tags HTTP ${res.status}`);
  const body = (await res.json()) as { models: { name: string }[] };
  return body.models.map((m) => m.name);
}

/** Unload a model (keep_alive 0) so the next one runs alone, as in production. */
async function unload(model: string): Promise<void> {
  await fetch(`${BASE_URL}/api/generate`, {
    method: 'POST',
    body: JSON.stringify({ model, keep_alive: 0 }),
  }).catch(() => undefined);
}

async function ollamaVersion(): Promise<string> {
  try {
    const res = await fetch(`${BASE_URL}/api/version`);
    return ((await res.json()) as { version: string }).version;
  } catch {
    return 'unknown';
  }
}

/** One extraction, classified. */
async function extract(model: string, prompt: PromptOptions, text: string) {
  const llm = createOllamaExtractor({ baseUrl: BASE_URL, model, prompt });
  const t0 = performance.now();
  let out: LlmOutcome;
  try {
    out = await llm(text, { signal: AbortSignal.timeout(CALL_TIMEOUT_MS) });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const timeout = err instanceof Error && (err.name === 'TimeoutError' || /abort/i.test(msg));
    return {
      outcome: (timeout ? 'timeout' : 'http_error') as Outcome,
      error: msg,
      ms: null,
      out: null,
    };
  }
  const ms = Math.round(performance.now() - t0);
  if (out.status !== 'OK')
    return { outcome: 'invalid_json' as Outcome, error: 'not JSON', ms, out };
  const parsed = llmExtractionSchema.safeParse(out.data);
  if (!parsed.success) {
    return {
      outcome: 'schema_invalid' as Outcome,
      error: parsed.error.issues[0]?.message ?? '',
      ms,
      out,
    };
  }
  return { outcome: 'ok' as Outcome, error: '', ms, out: { ...out, data: parsed.data } };
}

async function runCase(
  model: string,
  llmModel: string | null,
  prompt: PromptOptions,
  c: Case,
): Promise<Row> {
  const input = {
    age: c.age,
    chips: [] as ChipKey[],
    freeText: c.text,
    duration: c.duration,
    severity: c.severity,
  };
  let e: Awaited<ReturnType<typeof extract>> | null = null;
  if (llmModel) e = await extract(llmModel, prompt, c.text);
  // Full §8.4 pipeline with that one LLM answer (the LLM is not called twice).
  const replay: LlmOutcome = e?.out ?? { status: 'FAILED', raw: { error: e?.error ?? 'no LLM' } };
  const p = await runTriage(input, {
    llmExtract: model === KEYWORDS_ONLY ? undefined : () => Promise.resolve(replay),
    llmTimeoutMs: CALL_TIMEOUT_MS,
  });
  const llmSymptoms =
    e?.out?.status === 'OK' && e.outcome === 'ok' ? scored(e.out.data.symptoms) : [];
  const llmRedFlags =
    e?.out?.status === 'OK' && e.outcome === 'ok' ? flags(e.out.data.red_flags) : [];
  // Keywords-only baseline: score the keyword symptoms / flags in the same columns.
  const predSymptoms = model === KEYWORDS_ONLY ? scored(p.symptoms) : llmSymptoms;
  return {
    model,
    c,
    outcome: e?.outcome ?? 'ok',
    error: e?.error ?? '',
    // An LLM call that errored has no time (null); stats count it as CALL_TIMEOUT_MS.
    ms: e ? e.ms : p.ms,
    llmSymptoms: predSymptoms,
    llmRedFlags: model === KEYWORDS_ONLY ? flags(p.redFlags) : llmRedFlags,
    summary: e?.out?.status === 'OK' && e.outcome === 'ok' ? e.out.data.summary_en : '',
    summaryDropped:
      e?.out?.status === 'OK' && e.outcome === 'ok' && !!e.out.data.summary_en.trim()
        ? !p.summaryEn
        : false,
    symptomsExact: sameSet(predSymptoms, c.expectedSymptoms),
    pipelineSymptoms: scored(p.symptoms),
    pipelineExact: sameSet(scored(p.symptoms), c.expectedSymptoms),
    pipelineRedFlags: flags(p.redFlags),
    band: p.redFlags.length > 0 ? `URGENT (red flag)` : p.suggestedBand,
    confidence: p.confidence,
  };
}

interface Summary {
  model: string;
  ollamaModel: string;
  variant: string;
  n: number;
  symptomExactPct: number;
  pipelineSymptomExactPct: number;
  symptomPrecision: number;
  symptomRecall: number;
  symptomF1: number;
  llmRedFlagRecallPct: number;
  falseRedFlags: number;
  pipelineRedFlagRecallPct: number;
  invalidJsonPct: number;
  /** % of the valid LLM summaries the summary guard dropped. */
  summaryDroppedPct: number;
  errors: number;
  medianMs: number;
  p95Ms: number;
  over3sPct: number;
  over6sPct: number;
  bandConsistencyPct: number;
  warmUpMs: number | null;
  /** LLM symptom exact per language. */
  enPct: number;
  hinglishPct: number;
  hiPct: number;
  /** Which run measured this row (date + label), and with which summary guard. */
  run: string;
  guard: string;
}

function summarise(model: string, rows: Row[], warmUpMs: number | null, run: string): Summary {
  let tp = 0,
    fp = 0,
    fn = 0,
    rfHit = 0,
    rfAll = 0,
    rfFalse = 0,
    pipeHit = 0;
  for (const r of rows) {
    const exp = r.c.expectedSymptoms;
    tp += r.llmSymptoms.filter((s) => exp.includes(s)).length;
    fp += r.llmSymptoms.filter((s) => !exp.includes(s)).length;
    fn += exp.filter((s) => !r.llmSymptoms.includes(s)).length;
    rfAll += r.c.expectedRedFlags.length;
    rfHit += r.c.expectedRedFlags.filter((f) => r.llmRedFlags.includes(f)).length;
    pipeHit += r.c.expectedRedFlags.filter((f) => r.pipelineRedFlags.includes(f)).length;
    const allowed = [...r.c.expectedRedFlags, ...r.c.acceptableExtraRedFlags];
    rfFalse += r.llmRedFlags.filter((f) => !allowed.includes(f)).length;
  }
  const precision = tp + fp === 0 ? 0 : tp / (tp + fp);
  const recall = tp + fn === 0 ? 0 : tp / (tp + fn);
  const byScenario = new Map<string, Set<string>>();
  for (const r of rows) {
    const set = byScenario.get(r.c.scenario) ?? new Set<string>();
    set.add(r.band);
    byScenario.set(r.c.scenario, set);
  }
  const pct = (a: number, b: number) => (b === 0 ? 0 : Math.round((1000 * a) / b) / 10);
  return {
    model,
    ollamaModel: model,
    variant: '',
    n: rows.length,
    symptomExactPct: pct(rows.filter((r) => r.symptomsExact).length, rows.length),
    pipelineSymptomExactPct: pct(rows.filter((r) => r.pipelineExact).length, rows.length),
    symptomPrecision: Math.round(precision * 100) / 100,
    symptomRecall: Math.round(recall * 100) / 100,
    symptomF1:
      precision + recall === 0
        ? 0
        : Math.round((200 * precision * recall) / (precision + recall)) / 100,
    llmRedFlagRecallPct: pct(rfHit, rfAll),
    falseRedFlags: rfFalse,
    pipelineRedFlagRecallPct: pct(pipeHit, rfAll),
    invalidJsonPct: pct(
      rows.filter((r) => r.outcome === 'invalid_json' || r.outcome === 'schema_invalid').length,
      rows.length,
    ),
    summaryDroppedPct: pct(
      rows.filter((r) => r.summaryDropped).length,
      rows.filter((r) => r.summary.trim()).length,
    ),
    ...latencyStats(rows, CALL_TIMEOUT_MS),
    bandConsistencyPct: pct(
      [...byScenario.values()].filter((s) => s.size === 1).length,
      byScenario.size,
    ),
    warmUpMs,
    ...langPcts(rows),
    run,
    guard: GUARD,
  };
}

function langPcts(rows: Row[]): Pick<Summary, 'enPct' | 'hinglishPct' | 'hiPct'> {
  const of = (l: Case['lang']) => {
    const rs = rows.filter((r) => r.c.lang === l);
    return rs.length ? Math.round((100 * rs.filter((r) => r.symptomsExact).length) / rs.length) : 0;
  };
  return { enPct: of('en'), hinglishPct: of('hinglish'), hiPct: of('hi') };
}

const TEXT_FIELDS = new Set<keyof Summary>(['model', 'ollamaModel', 'variant', 'run', 'guard']);

/** Reads benchmark_summary.csv back (for --merge). */
function readSummaries(file: URL): Summary[] {
  if (!existsSync(file)) return [];
  const [header, ...rows] = parseCsv(readFileSync(file, 'utf8'));
  return rows.map((r) => {
    const o: Record<string, unknown> = {};
    header!.forEach((k, i) => {
      const v = r[i] ?? '';
      o[k] = TEXT_FIELDS.has(k as keyof Summary) ? v : v === '' ? null : Number(v);
    });
    return o as unknown as Summary;
  });
}

/** Table order: keywords only, then DEFAULT_MODELS order, then the VARIANTS order. */
function order(label: string): number {
  if (label === KEYWORDS_ONLY) return -1;
  const [model = '', variant = ''] = label.split(' · ');
  const m = DEFAULT_MODELS.indexOf(model);
  const v = VARIANTS.findIndex((x) => x.id === variant);
  return (m < 0 ? 99 : m) * 10 + (v < 0 ? 9 : v);
}

const csvCell = (v: unknown) => {
  const s = Array.isArray(v) ? v.join(' ') : v === null || v === undefined ? '' : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const csv = (header: string[], rows: unknown[][]) =>
  [header, ...rows].map((r) => r.map(csvCell).join(',')).join('\n') + '\n';

function table(summaries: Summary[]): string {
  const h = [
    'Model',
    'Symptom exact',
    'Symptom F1',
    'Pipeline symptom exact',
    'LLM red-flag recall',
    'False red flags',
    'Pipeline red-flag recall',
    'Invalid JSON',
    'Summary dropped',
    'Errors',
    'Median',
    'p95',
    '> 3 s',
    '> 6 s',
    '§25.3 same band',
    'Run',
  ];
  const lines = [`| ${h.join(' | ')} |`, `|${h.map(() => '---').join('|')}|`];
  for (const s of summaries) {
    const llm = s.model !== KEYWORDS_ONLY;
    lines.push(
      `| ${[
        s.errors > 0 ? `⚠ ${s.model}` : s.model,
        `${s.symptomExactPct}%`,
        s.symptomF1.toFixed(2),
        `${s.pipelineSymptomExactPct}%`,
        `${s.llmRedFlagRecallPct}%`,
        s.falseRedFlags,
        `${s.pipelineRedFlagRecallPct}%`,
        llm ? `${s.invalidJsonPct}%` : '—',
        llm ? `${s.summaryDroppedPct}%${s.guard === GUARD ? '' : ' *'}` : '—',
        llm ? s.errors : '—',
        llm ? `${(s.medianMs / 1000).toFixed(2)} s` : `${s.medianMs} ms`,
        llm ? `${(s.p95Ms / 1000).toFixed(2)} s` : `${s.p95Ms} ms`,
        llm ? `${s.over3sPct}%` : '—',
        llm ? `${s.over6sPct}%` : '—',
        `${s.bandConsistencyPct}%`,
        s.run,
      ].join(' | ')} |`,
    );
  }
  if (summaries.some((s) => s.model !== KEYWORDS_ONLY && s.guard !== GUARD)) {
    lines.push(
      '',
      `\\* Summary dropped measured with an earlier guard (${[...new Set(summaries.filter((s) => s.guard !== GUARD).map((s) => s.guard))].join(', ')}), not re-run with the current one (${GUARD}).`,
    );
  }
  const failing = summaries.filter((s) => s.errors > 0);
  if (failing.length) {
    lines.push(
      '',
      `⚠ Calls that timed out or failed (each counted as ${CALL_TIMEOUT_MS / 1000} s in the latency columns): ${failing
        .map((s) => `${s.model} ${s.errors}/${s.n}`)
        .join(', ')}.`,
    );
  }
  return lines.join('\n');
}

async function main() {
  const wanted = (arg('models') ?? DEFAULT_MODELS.join(','))
    .split(',')
    .map((m) => m.trim())
    .filter(Boolean);
  const installed = await installedModels();
  const models = wanted.filter((m) => installed.includes(m));
  // Default candidates that aren't installed are reported too (e.g. qwen2.5:7b, §8.7).
  const skipped = [...new Set([...wanted, ...DEFAULT_MODELS])].filter(
    (m) => !installed.includes(m),
  );
  const version = await ollamaVersion();
  console.log(
    `Ollama ${version} at ${BASE_URL}; models: ${models.join(', ')}; skipped (not installed): ${skipped.join(', ') || 'none'}`,
  );

  const allRows: Row[] = [];
  let summaries: Summary[] = [];
  const run = `${new Date().toISOString().slice(0, 10)} ${arg('run') ?? 'full run'}`;
  const merge = process.argv.includes('--merge');
  for (const m of installed) await unload(m); // start with nothing loaded
  const load0 = os.loadavg()[0];
  const variants = (arg('variants') ?? VARIANTS.map((v) => v.id).join(','))
    .split(',')
    .map((id) => VARIANTS.find((v) => v.id === id.trim()))
    .filter((v): v is (typeof VARIANTS)[number] => v !== undefined);
  // Baseline: keywords + rules only. Warm the regexes first (untimed), as the server does
  // at start; the first-ever Devanagari check otherwise costs ~0.5 s.
  warmUpKeywords();
  {
    const rows: Row[] = [];
    for (const c of cases) rows.push(await runCase(KEYWORDS_ONLY, null, SERVER_PROMPT, c));
    allRows.push(...rows);
    summaries.push(summarise(KEYWORDS_ONLY, rows, null, run));
  }
  for (const model of models) {
    for (const v of variants) {
      const label = `${model} · ${v.id}`;
      const w = await warmUpLlm({ baseUrl: BASE_URL, model, prompt: v.prompt });
      if (!w.ok) {
        console.log(`  ${label}: warm-up failed (${w.error}); skipped`);
        if (!skipped.includes(model)) skipped.push(model);
        continue;
      }
      console.log(`${label}: warm-up ${(w.ms / 1000).toFixed(1)} s`);
      const rows: Row[] = [];
      for (const c of cases) {
        const r = await runCase(label, model, v.prompt, c);
        rows.push(r);
        console.log(
          `  ${c.id.padEnd(12)} ${String(r.ms ?? '—').padStart(6)} ms  ${r.outcome.padEnd(8)} ` +
            `sym=${r.llmSymptoms.join('+') || '∅'}${r.symptomsExact ? ' ✓' : ' ✗'}  rf=${r.llmRedFlags.join('+') || '∅'}`,
        );
      }
      allRows.push(...rows);
      summaries.push({
        ...summarise(label, rows, w.ms, run),
        ollamaModel: model,
        variant: v.id,
      });
    }
    await unload(model);
  }
  const load1 = os.loadavg()[0];

  const out = here('./results/');
  mkdirSync(out, { recursive: true });
  const header = [
    'model',
    'case',
    'scenario',
    'lang',
    'text',
    'outcome',
    'error',
    'ms',
    'expected_symptoms',
    'llm_symptoms',
    'symptoms_exact',
    'expected_red_flags',
    'llm_red_flags',
    'pipeline_symptoms',
    'pipeline_red_flags',
    'pipeline_band',
    'confidence',
    'summary_en',
    'summary_dropped',
  ];
  let caseRows: unknown[][] = allRows.map((r) => [
    r.model,
    r.c.id,
    r.c.scenario,
    r.c.lang,
    r.c.text,
    r.outcome,
    r.error,
    r.ms,
    r.c.expectedSymptoms,
    r.llmSymptoms,
    r.symptomsExact,
    r.c.expectedRedFlags,
    r.llmRedFlags,
    r.pipelineSymptoms,
    r.pipelineRedFlags,
    r.band,
    r.confidence,
    r.summary,
    r.summaryDropped,
  ]);
  if (merge) {
    // Keep the configurations this run didn't measure, with their own run label.
    const fresh = new Set(summaries.map((s) => s.model));
    const old = readSummaries(new URL('benchmark_summary.csv', out));
    summaries = [...old.filter((s) => !fresh.has(s.model)), ...summaries];
    const casesFile = new URL('benchmark_cases.csv', out);
    if (existsSync(casesFile)) {
      const [, ...oldRows] = parseCsv(readFileSync(casesFile, 'utf8'));
      caseRows = [...oldRows.filter((r) => !fresh.has(r[0] ?? '')), ...caseRows];
    }
  }
  summaries.sort((a, b) => order(a.model) - order(b.model));
  caseRows.sort((a, b) => order(String(a[0])) - order(String(b[0])));
  const { pick, eligible } = recommend(summaries, {
    maxMedianMs: MAX_MEDIAN_MS,
    maxP95Ms: MAX_P95_MS,
    exclude: [KEYWORDS_ONLY],
  });

  writeFileSync(new URL('benchmark_cases.csv', out), csv(header, caseRows));
  const keys = Object.keys(summarise(KEYWORDS_ONLY, [], null, run)) as (keyof Summary)[];
  writeFileSync(
    new URL('benchmark_summary.csv', out),
    csv(
      keys,
      summaries.map((s) => keys.map((k) => s[k])),
    ),
  );

  const langLine = (s: Summary) => `en ${s.enPct}% · hinglish ${s.hinglishPct}% · hi ${s.hiPct}%`;
  // The hand-written findings survive a regeneration.
  const reportFile = new URL('REPORT.md', out);
  const previous = existsSync(reportFile) ? readFileSync(reportFile, 'utf8') : '';
  const findingsAt = previous.indexOf('\n## Findings');
  const findings = findingsAt >= 0 ? previous.slice(findingsAt) : '';

  const date = new Date().toISOString().slice(0, 10);
  const machine = `${os.cpus()[0]?.model ?? 'unknown CPU'}, ${Math.round(os.totalmem() / 2 ** 30)} GB RAM, macOS ${os.release()}`;
  const flagged = [...new Set(cases.flatMap((c) => c.expectedRedFlags))];
  const flaggedScenarios = new Set(
    cases.filter((c) => c.expectedRedFlags.length > 0).map((c) => c.scenario),
  );
  const scenarioCount = new Set(cases.map((c) => c.scenario)).size;
  const report = `# Triage LLM benchmark (Prompt 9)

${date} · ${machine} · Ollama ${version} · \`npm run bench:triage\`

**Recommendation: ${pick ? `\`${pick.ollamaModel}\` with the \`${pick.variant}\` prompt` : 'none (no model met the latency limits)'}.**${
    pick
      ? ` Rule (decision 2026-11-20): among the runs with median ≤ ${MAX_MEDIAN_MS / 1000} s and p95 ≤ ${MAX_P95_MS / 1000} s on this Mac (§8.7, §8.10), the highest **red-flag recall of the LLM itself**, then pipeline symptom exact, then F1, then the lower p95. The LLM is the safety net for red flags the keywords miss, and a missed emergency is the costliest error, so red flags come before symptom accuracy. Set as Settings \`llmModel\` and \`SERVER_PROMPT\` in llm.ts.`
      : ''
  }

Machine load (1-min load average) during the latest run (${run}): ${load0?.toFixed(1)} at the start, ${load1?.toFixed(1)} at the end. Latency on this 8 GB Mac depends on what else is running; the Run column says which run measured each row.

${table(summaries)}

Per language (LLM symptom exact match): ${summaries.map((s) => `**${s.model}** ${langLine(s)}`).join('; ')}.

Eligible (median ≤ ${MAX_MEDIAN_MS / 1000} s, p95 ≤ ${MAX_P95_MS / 1000} s): ${eligible.map((s) => s.model).join(', ') || 'none'}.

## Method
- ${cases.length} sentences: ${scenarioCount} scenarios × English, Hinglish and Hindi (\`cases.json\`); ${flaggedScenarios.size} scenarios (${cases.filter((c) => c.expectedRedFlags.length > 0).length} sentences) carry red flags (${flagged.join(', ')}). **The set is still author-written**: not doctor-labelled, doctor validation pending (§25.2). No scenario shares a red flag or two symptoms with a few-shot example in llm.ts (checked by \`cases.test.ts\`).
- Each model runs alone (every other model unloaded first) through the server's own extractor (\`server/src/services/triage/llm.ts\`: same system prompt, 6 few-shot examples, JSON-schema \`format\`, temperature 0, keep_alive 30m). One warm-up request first, then each sentence once. Per-call timeout ${CALL_TIMEOUT_MS / 1000} s so the true latency is measured (the server gives up at Settings \`llmTimeoutMs\`, 6 s, and falls back to rules).
- Two prompt variants per model (\`PromptOptions\` in llm.ts): **plain** lists each key with its English and Hindi label; **vocab** also lists up to 4 romanised phrases per key from the keyword config (\`keywords.ts\`, written before this benchmark).
- **Symptom exact**: the LLM's §8.3 chip keys equal the expected set (OTHER and §8.5 signal keys such as SWEATING are not scored). **F1**: micro over all sentences. **Pipeline symptom exact**: the same check on the merged symptoms (keywords ∪ LLM) the rules actually see.
- **LLM red-flag recall**: expected red flags the LLM itself returned. **False red flags**: returned flags that are neither expected nor clinically acceptable for that sentence. **Pipeline red-flag recall**: red flags after the full §8.4 pipeline (keywords ∪ LLM, then the §8.5 rules) — what the Staff Desk would show.
- **Invalid JSON**: replies that are not JSON or fail the §8.7 zod schema. **Errors**: HTTP errors or timeouts; a model with any is marked ⚠, and each such call counts as the full ${CALL_TIMEOUT_MS / 1000} s call timeout in Median, p95, > 3 s and > 6 s (\`stats.ts\`).
- **Summary dropped**: % of the valid LLM summaries the pipeline's summary guard (\`summaryGuard.ts\`) dropped because they name a symptom, signal or red flag that is not in the merged triage facts (chips ∪ keyword hits ∪ LLM-extracted, red flags after the rules) or the check-only vocabulary hits on the free text; the Doctor View then uses its deterministic prefill.
- **Run**: rows are kept across partial re-runs (\`--merge\`); each row says which run measured it.
- **§25.3 same band**: % of the 10 scenarios whose pipeline band is identical across the three phrasings (red flag counts as one band).
- "${KEYWORDS_ONLY}" is the pipeline with the LLM SKIPPED, the baseline the LLM must improve on.

## Not run
${skipped.length ? skipped.map((m) => `- \`${m}\`: ${m === 'qwen2.5:7b' ? 'not installed and deliberately not pulled (decision 2026-11-19). It is a ~4.7 GB download, and on this 8 GB M2 it would share memory with MongoDB, the dev servers, the browser and the fusion service, so it is unlikely to meet the 3 s median.' : 'not installed or failed to load.'}`).join('\n') : '- none'}

Files: \`benchmark_cases.csv\` (one row per run × sentence, with outputs), \`benchmark_summary.csv\`.
${findings}`;
  writeFileSync(reportFile, report);
  console.log(`\n${table(summaries)}\n`);
  console.log(`Recommendation: ${pick?.model ?? 'none'}`);
  console.log(
    `Wrote eval/triage_eval/results/{benchmark_cases.csv,benchmark_summary.csv,REPORT.md}`,
  );
}

await main();
