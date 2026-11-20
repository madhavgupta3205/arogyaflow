// Prompt 9: POST /triage/preview with the LLM (a fake extractor, never Ollama) and the
// signed preview token that POST /visits and /visits/emergency check (for every
// llmStatus since the Prompt 9 review).
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Visit } from '../models/Visit.js';
import { TRIAGE_PREVIEW_TTL_MS } from '../services/triage/previewToken.js';
import { setTriageExtractor } from '../services/triage/llm.js';
import type { LlmExtraction, LlmExtractor } from '../services/triage/types.js';
import {
  at,
  post,
  registrationBody,
  setupApiHospital,
  useApiClock,
  type ApiHospital,
} from '../test/apiFixtures.js';
import { useMemoryMongo } from '../test/memoryMongo.js';

useMemoryMongo();
const clock = useApiClock();

/** Fake §8.7 extractor: canned outputs by free text; unknown text → nothing found. */
const OUTPUTS: Record<string, Partial<LlmExtraction>> = {
  // LLM adds a symptom the keywords don't know ("sar bhaari", "ghoomta hai" → dizziness)
  'bukhar hai, sar bhaari aur ghoomta hai': {
    symptoms: ['FEVER', 'DIZZINESS'],
    summary_en: 'Fever, head feels heavy and spinning',
  },
  // LLM-only red flag: CHEST_PAIN + SWEATING → CARDIAC
  'dil ghabra raha, bheeg gaye': {
    symptoms: ['CHEST_PAIN', 'SWEATING'],
    red_flags: ['CARDIAC'],
    summary_en: 'Uneasy feeling in the heart, soaked through',
  },
  // LLM-only red flag the keywords miss ("a snake bit" ≠ "snake bite")
  'a snake bit me': {
    symptoms: ['ANIMAL_BITE'],
    red_flags: ['BITE'],
    summary_en: 'Bitten by a snake',
  },
  // The summary adds a symptom the patient never said (guard drops it)
  'bukhar hai': {
    symptoms: ['FEVER'],
    summary_en: 'Fever with rapid breathing',
  },
};
const fakeLlm: LlmExtractor = (text) =>
  Promise.resolve({
    status: 'OK',
    raw: { model: 'fake', output: OUTPUTS[text] ?? {}, ms: 5 },
    data: {
      symptoms: [],
      duration_days: null,
      severity: 'unknown',
      red_flags: [],
      language: 'hinglish',
      summary_en: '',
      ...OUTPUTS[text],
    },
  });

let restoreLlm: () => void;
beforeEach(() => {
  restoreLlm = setTriageExtractor(fakeLlm);
});
afterEach(() => restoreLlm());

let h: ApiHospital;
beforeEach(async () => {
  h = await setupApiHospital();
});

const dizzy = {
  chips: ['FEVER'],
  freeText: 'bukhar hai, sar bhaari aur ghoomta hai',
  severity: 'Mild',
};
const cardiac = { age: 52, chips: [], freeText: 'dil ghabra raha, bheeg gaye', severity: 'Mild' };

type Body = Awaited<ReturnType<typeof registrationBody>> & {
  triageResult: Record<string, unknown>;
};
const bodyFor = (o: object) => registrationBody(h.tokens.staff, o) as Promise<Body>;
/** The same body without `previewToken`. */
const withoutToken = (b: Body): Omit<Body, 'previewToken'> => {
  const copy: Partial<Body> = { ...b };
  delete copy.previewToken;
  return copy as Omit<Body, 'previewToken'>;
};

describe('POST /triage/preview with the LLM', () => {
  it('returns the §17.3 fields with llmStatus OK, plus previewToken and previewExpiresAt', async () => {
    const r = await post('/triage/preview', h.tokens.staff, {
      age: 40,
      duration: '1–3 days',
      ...dizzy,
    });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({
      llmStatus: 'OK',
      symptoms: ['FEVER', 'DIZZINESS'],
      reasons: ['Fever', 'Neurological symptom'],
      suggestedBand: 'PRIORITY',
      confidence: 'MEDIUM', // the LLM found a symptom the keywords didn't (§8.8)
      summaryEn: 'Fever, head feels heavy and spinning',
    });
    expect(r.body.previewToken).toMatch(/^[\w-]+\.[\w-]+$/);
    expect(new Date(r.body.previewExpiresAt).getTime()).toBe(
      clock.get().getTime() + TRIAGE_PREVIEW_TTL_MS,
    );
  });
});

describe('POST /visits with llmStatus OK: the signed result is what is stored', () => {
  it('stores the LLM symptoms, reasons, confidence, summary and raw JSON from the signed preview', async () => {
    const body = await bodyFor({ ...dizzy, phone: '9811100101' });
    const r = await post('/visits', h.tokens.staff, body);
    expect(r.status).toBe(201);
    const stored = (await Visit.findById(r.body.visit._id).lean())!;
    expect(stored.triage).toMatchObject({
      llmStatus: 'OK',
      symptoms: ['FEVER', 'DIZZINESS'],
      // Before Prompt 9 only the rules-only reasons (['Fever']) were stored.
      reasons: ['Fever', 'Neurological symptom'],
      confidence: 'MEDIUM',
      suggestedBand: 'PRIORITY',
      summaryEn: 'Fever, head feels heavy and spinning',
      llmRaw: { model: 'fake' },
      changedByStaff: false,
    });
    expect(stored.tags).not.toContain('NURSE_CHECK');
  });

  it.each<[string, (t: Record<string, unknown>) => Record<string, unknown>]>([
    ['confidence raised', (t) => ({ ...t, confidence: 'HIGH' })],
    ['LLM symptom dropped', (t) => ({ ...t, symptoms: ['FEVER'] })],
    ['symptom added', (t) => ({ ...t, symptoms: ['FEVER', 'DIZZINESS', 'HEADACHE'] })],
    ['red flag added', (t) => ({ ...t, redFlags: ['STROKE'] })],
    ['reasons edited', (t) => ({ ...t, reasons: ['Fever', 'VIP'] })],
    ['summary edited', (t) => ({ ...t, summaryEn: 'Routine check-up only' })],
    ['suggested band changed', (t) => ({ ...t, suggestedBand: 'URGENT' })],
    ['raw LLM JSON edited', (t) => ({ ...t, llmRaw: { model: 'other' } })],
  ])('changed result (%s) → 400 TRIAGE_MISMATCH, nothing created', async (_n, tamper) => {
    const body = await bodyFor({ ...dizzy, phone: '9811100102' });
    const r = await post('/visits', h.tokens.staff, {
      ...body,
      triageResult: tamper(body.triageResult),
      finalBand: 'PRIORITY',
      changeReason: 'x',
    });
    expect(r.status).toBe(400);
    expect(r.body.error.code).toBe('TRIAGE_MISMATCH');
    expect(await Visit.countDocuments()).toBe(0);
  });

  it('changed input (result echo changed too, so only the token can tell) → 400', async () => {
    const body = await bodyFor({ ...dizzy, phone: '9811100103' });
    const r = await post('/visits', h.tokens.staff, {
      ...body,
      triageInput: { ...body.triageInput, duration: '4–7 days' },
      triageResult: { ...body.triageResult, duration: '4–7 days' },
    });
    expect(r.status).toBe(400);
    expect(r.body.error.code).toBe('TRIAGE_MISMATCH');
    const older = await post('/visits', h.tokens.staff, {
      ...body,
      patient: { ...body.patient, age: 41 },
      triageInput: { ...body.triageInput, age: 41 },
    });
    expect(older.status).toBe(400);
    expect(await Visit.countDocuments()).toBe(0);
  });

  it('expired token → 400 TRIAGE_EXPIRED; at the expiry it still works', async () => {
    const body = await bodyFor({ ...dizzy, phone: '9811100104' });
    const t0 = clock.get().getTime();
    clock.set(new Date(t0 + TRIAGE_PREVIEW_TTL_MS + 1000));
    const late = await post('/visits', h.tokens.staff, body);
    expect(late.status).toBe(400);
    expect(late.body.error.code).toBe('TRIAGE_EXPIRED');
    clock.set(new Date(t0 + TRIAGE_PREVIEW_TTL_MS));
    expect((await post('/visits', h.tokens.staff, body)).status).toBe(201);
  });

  it('missing token when OK → 400 TRIAGE_TOKEN_REQUIRED', async () => {
    const body = withoutToken(await bodyFor({ ...dizzy, phone: '9811100105' }));
    const r = await post('/visits', h.tokens.staff, body);
    expect(r.status).toBe(400);
    expect(r.body.error.code).toBe('TRIAGE_TOKEN_REQUIRED');
    expect(await Visit.countDocuments()).toBe(0);
  });

  it("another preview's token or a garbled token → 400 TRIAGE_MISMATCH", async () => {
    const body = await bodyFor({ ...dizzy, phone: '9811100106' });
    const other = await bodyFor({ ...cardiac, phone: '9811100107' });
    for (const previewToken of [other.previewToken, 'x.y', `${body.previewToken}x`]) {
      const r = await post('/visits', h.tokens.staff, { ...body, previewToken });
      expect(r.status).toBe(400);
      expect(r.body.error.code).toBe('TRIAGE_MISMATCH');
    }
  });

  it('LOW from the signed preview (LLM found nothing) → NURSE_CHECK; claiming HIGH → 400', async () => {
    const body = await bodyFor({ chips: [], freeText: 'kuch theek nahi', phone: '9811100108' });
    expect(body.triageResult).toMatchObject({ llmStatus: 'OK', confidence: 'LOW' });
    const forged = await post('/visits', h.tokens.staff, {
      ...body,
      triageResult: { ...body.triageResult, confidence: 'HIGH' },
    });
    expect(forged.status).toBe(400);
    const r = await post('/visits', h.tokens.staff, body);
    expect(r.status).toBe(201);
    expect(r.body.visit.tags).toEqual(['NURSE_CHECK']);
  });

  it('staff still change the band through finalBand + changeReason', async () => {
    const body = await bodyFor({ ...dizzy, phone: '9811100109' });
    const r = await post('/visits', h.tokens.staff, {
      ...body,
      finalBand: 'URGENT',
      changeReason: 'Observed condition',
    });
    expect(r.status).toBe(201);
    expect(r.body.visit).toMatchObject({
      band: 'URGENT',
      triage: { suggestedBand: 'PRIORITY', changedByStaff: true },
    });
  });
});

describe('LLM-only red flag (CARDIAC) and /visits/emergency', () => {
  it('the red flag can only be dropped by forging the result, which fails', async () => {
    const body = await bodyFor({ ...cardiac, phone: '9811100110' });
    expect(body.triageResult).toMatchObject({
      llmStatus: 'OK',
      redFlags: ['CARDIAC'],
      suggestedBand: 'URGENT',
    });
    const forged = await post('/visits', h.tokens.staff, {
      ...body,
      triageResult: { ...body.triageResult, redFlags: [], reasons: ['Chest pain, age ≥ 40'] },
    });
    expect(forged.status).toBe(400);
    const kept = await post('/visits', h.tokens.staff, {
      ...body,
      redFlagOverrideReason: 'Anxiety, ECG normal today',
    });
    expect(kept.status).toBe(201);
    expect(kept.body.visit.triage.redFlags).toEqual(['CARDIAC']);
  });

  it('emergency needs the token too and stores the signed result', async () => {
    const body = await bodyFor({ ...cardiac, phone: '9811100111' });
    const emergency = (b: Partial<Body>) =>
      post('/visits/emergency', h.tokens.staff, {
        patient: body.patient,
        deptCode: 'M',
        triageInput: body.triageInput,
        triageResult: body.triageResult,
        ...b,
      });
    const missing = await emergency({});
    expect(missing.status).toBe(400);
    expect(missing.body.error.code).toBe('TRIAGE_TOKEN_REQUIRED');
    const forged = await emergency({
      previewToken: body.previewToken,
      triageResult: { ...body.triageResult, summaryEn: 'edited' },
    });
    expect(forged.status).toBe(400);
    const ok = await emergency({ previewToken: body.previewToken });
    expect(ok.status).toBe(201);
    expect(ok.body.visit).toMatchObject({
      outcome: 'EMERGENCY',
      triage: { redFlags: ['CARDIAC'], summaryEn: 'Uneasy feeling in the heart, soaked through' },
    });
  });
});

describe('Prompt 9 review: the token is required whatever the llmStatus', () => {
  const snake = { age: 30, chips: [], freeText: 'a snake bit me', severity: 'Moderate' };

  it('an OK preview with an LLM-only red flag, resubmitted as FAILED rules-only without the token → 400', async () => {
    const body = await bodyFor({ ...snake, phone: '9811100114' });
    expect(body.triageResult).toMatchObject({
      llmStatus: 'OK',
      symptoms: ['ANIMAL_BITE'],
      redFlags: ['BITE'],
      suggestedBand: 'URGENT',
    });
    // The rules-only result for the same input (what an LLM-off preview returns).
    restoreLlm();
    restoreLlm = setTriageExtractor(null);
    const rulesOnly = (await bodyFor({ ...snake, phone: '9811100114' })).triageResult;
    expect(rulesOnly).toMatchObject({ llmStatus: 'SKIPPED', redFlags: [] });
    const relabelled = { ...rulesOnly, llmStatus: 'FAILED', llmRaw: { error: 'timeout' } };

    const noToken = await post('/visits', h.tokens.staff, {
      ...withoutToken(body),
      triageResult: relabelled,
      finalBand: rulesOnly.suggestedBand,
    });
    expect(noToken.status).toBe(400);
    expect(noToken.body.error.code).toBe('TRIAGE_TOKEN_REQUIRED');
    // Nor with the OK preview's token: the result isn't the signed one.
    const withToken = await post('/visits', h.tokens.staff, {
      ...body,
      triageResult: relabelled,
      finalBand: rulesOnly.suggestedBand,
    });
    expect(withToken.status).toBe(400);
    expect(withToken.body.error.code).toBe('TRIAGE_MISMATCH');
    // Same for /visits/emergency.
    const emergency = await post('/visits/emergency', h.tokens.staff, {
      patient: body.patient,
      deptCode: 'M',
      triageInput: body.triageInput,
      triageResult: relabelled,
    });
    expect(emergency.body.error.code).toBe('TRIAGE_TOKEN_REQUIRED');
    expect(await Visit.countDocuments()).toBe(0);

    const genuine = await post('/visits', h.tokens.staff, {
      ...body,
      redFlagOverrideReason: 'Non-venomous, seen by nurse',
    });
    expect(genuine.status).toBe(201);
    const stored = (await Visit.findById(genuine.body.visit._id).lean())!;
    expect(stored.band).toBe('URGENT');
    expect(stored.triage).toMatchObject({ llmStatus: 'OK', redFlags: ['BITE'] });
  });

  it('FAILED: needs the token, stores the signed result; a FAILED token cannot be relabelled OK', async () => {
    restoreLlm();
    restoreLlm = setTriageExtractor(() => Promise.reject(new Error('ollama down')));
    const body = await bodyFor({ ...dizzy, phone: '9811100112' });
    expect(body.triageResult).toMatchObject({
      llmStatus: 'FAILED',
      symptoms: ['FEVER'],
      confidence: 'MEDIUM',
    });
    expect(body.triageResult.summaryEn).toBeUndefined();
    const relabelled = await post('/visits', h.tokens.staff, {
      ...body,
      triageResult: { ...body.triageResult, llmStatus: 'OK', symptoms: ['FEVER', 'DIZZINESS'] },
    });
    expect(relabelled.status).toBe(400);
    const missing = await post('/visits', h.tokens.staff, withoutToken(body));
    expect(missing.body.error.code).toBe('TRIAGE_TOKEN_REQUIRED');
    const made = await post('/visits', h.tokens.staff, {
      ...body,
      triageResult: { ...body.triageResult, summaryEn: 'Made up summary' },
    });
    expect(made.body.error.code).toBe('TRIAGE_MISMATCH');
    const r = await post('/visits', h.tokens.staff, body);
    expect(r.status).toBe(201);
    const stored = (await Visit.findById(r.body.visit._id).lean())!;
    expect(stored.triage).toMatchObject({ llmStatus: 'FAILED', llmRaw: { error: 'ollama down' } });
    expect(stored.triage!.summaryEn).toBeUndefined();
  });

  it('SKIPPED (LLM off): needs the token too; no llmRaw or summary stored', async () => {
    restoreLlm();
    restoreLlm = setTriageExtractor(null);
    const body = await bodyFor({ ...dizzy, phone: '9811100113' });
    expect(body.triageResult).toMatchObject({ llmStatus: 'SKIPPED' });
    const missing = await post('/visits', h.tokens.staff, withoutToken(body));
    expect(missing.body.error.code).toBe('TRIAGE_TOKEN_REQUIRED');
    const sneaked = await post('/visits', h.tokens.staff, {
      ...body,
      triageResult: { ...body.triageResult, llmRaw: { x: 1 }, summaryEn: 'x' },
    });
    expect(sneaked.status).toBe(400);
    const r = await post('/visits', h.tokens.staff, body);
    expect(r.status).toBe(201);
    const stored = (await Visit.findById(r.body.visit._id).lean())!;
    expect(stored.triage!.llmRaw).toBeUndefined();
    expect(stored.triage!.summaryEn).toBeUndefined();
  });
});

describe('Prompt 9 review: made-up summaries are dropped before signing', () => {
  it('a summary naming a symptom the patient never said is not returned or stored', async () => {
    const body = await bodyFor({ chips: [], freeText: 'bukhar hai', phone: '9811100115' });
    expect(body.triageResult).toMatchObject({
      llmStatus: 'OK',
      symptoms: ['FEVER'],
      llmRaw: { summaryDropped: ['BREATHLESSNESS'] },
    });
    expect(body.triageResult.summaryEn).toBeUndefined();
    const r = await post('/visits', h.tokens.staff, body);
    expect(r.status).toBe(201);
    expect((await Visit.findById(r.body.visit._id).lean())!.triage!.summaryEn).toBeUndefined();
  });
});

it('fixture sanity: the pinned clock is 10:00 IST', () => {
  expect(clock.get()).toEqual(at('10:00'));
});
