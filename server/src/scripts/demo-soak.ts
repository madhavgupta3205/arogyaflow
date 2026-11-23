// `npm run demo:soak -w server -- --round full --minutes 10`
// `npm run demo:soak -w server -- --round medicine-free --minutes 5`
//
// A live demo session against a running `npm run dev` (real Ollama triage, real fusion),
// for rehearsals and the Prompt 13 report. It talks to the API like the browser does and
// reads Mongo only to measure (counts, triage and fusion times).
//
// full:           Preload morning + Start with the §19.2 defaults. Dr. Neha Mehta (N) is
//                 "human": a socket in her doctor room, calls/starts/completes through the
//                 API, and orders MRI + PET for her first two simulated patients, so the
//                 auto-technician uploads dataset pairs and real fusion runs.
// medicine-free:  Medicine at 0%. Dr. Anil Sharma (M) is human; staff register three real
//                 Medicine patients during the round. Checks that Anil only ever gets the
//                 real patients and that no simulated visit appears in Medicine.
//
// Every 15 s: memory (macOS footprint) of the server, fusion service and Ollama runner,
// swap, and API latencies. At the end:
// Stop, the demo's own errors, triage/fusion timings, Reset, and the seeded counts check.
import 'dotenv/config';
import { execSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { io, type Socket } from 'socket.io-client';
import { connectDb, disconnectDb } from '../config/db.js';
import { AuditLog } from '../models/AuditLog.js';
import { Patient } from '../models/Patient.js';
import { TestOrder } from '../models/TestOrder.js';
import { Visit } from '../models/Visit.js';

const arg = (name: string, def: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? (process.argv[i + 1] ?? def) : def;
};
const ROUND = arg('round', 'full') as 'full' | 'medicine-free';
const MINUTES = Number(arg('minutes', ROUND === 'full' ? '10' : '5'));
const OUT = arg('out', '');
const ORIGIN = process.env.SOAK_ORIGIN ?? 'http://localhost:4000';
const API = `${ORIGIN}/api`;
const PASSWORD = 'demo1234';
const SAMPLE_MS = 15_000;
const STEP_MS = 5_000;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const pct = (xs: number[], p: number) => {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)]!;
};
const summary = (xs: number[]) => ({
  n: xs.length,
  p50: pct(xs, 50),
  p95: pct(xs, 95),
  max: xs.length ? Math.max(...xs) : null,
});

interface Res<T> {
  status: number;
  ms: number;
  body: T;
}
async function call<T = unknown>(
  method: string,
  path: string,
  token?: string,
  body?: unknown,
): Promise<Res<T>> {
  const t0 = performance.now();
  const r = await fetch(`${API}${path}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const text = await r.text();
  return {
    status: r.status,
    ms: performance.now() - t0,
    body: (text ? JSON.parse(text) : null) as T,
  };
}

async function login(email: string) {
  const r = await call<{ token: string; user: { doctorId?: string; name: string } }>(
    'POST',
    '/auth/login',
    undefined,
    { email, password: PASSWORD },
  );
  if (r.status !== 200) throw new Error(`login ${email}: ${r.status}`);
  return r.body;
}

/** Joins the doctor's room like the Doctor View does: the bots then leave them alone. */
function humanSocket(token: string, doctorId: string): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const s = io(ORIGIN, { auth: { token }, transports: ['websocket'] });
    s.on('connect', () =>
      s.emit('join', [`doctor:${doctorId}`], (ack: { joined: string[] }) =>
        ack.joined.length ? resolve(s) : reject(new Error('join refused')),
      ),
    );
    s.on('connect_error', reject);
  });
}

function pidsOnPort(port: number): string[] {
  try {
    return execSync(`lsof -ti tcp:${port} -sTCP:LISTEN`, { encoding: 'utf8' })
      .trim()
      .split('\n')
      .filter(Boolean);
  } catch {
    return [];
  }
}
/** Ollama's server plus the model runner (llama-server holds the model). */
function ollamaPids(): string[] {
  try {
    return execSync('pgrep -x ollama || true; pgrep -f llama-server || true', { encoding: 'utf8' })
      .trim()
      .split('\n')
      .filter(Boolean);
  } catch {
    return [];
  }
}
/**
 * Memory in MB, summed over the pids. macOS `footprint` (resident + compressed: what the
 * process really costs on a Mac under memory pressure); `ps` RSS elsewhere.
 */
function memMb(pids: string[]): number | null {
  const unique = [...new Set(pids)];
  if (unique.length === 0) return null;
  let total = 0;
  for (const pid of unique) {
    try {
      const out = execSync(`footprint -p ${pid} 2>/dev/null || true`, { encoding: 'utf8' });
      const m = /Footprint: ([\d.]+) (KB|MB|GB)/.exec(out);
      if (m) {
        const n = Number(m[1]);
        total += m[2] === 'GB' ? n * 1024 : m[2] === 'KB' ? n / 1024 : n;
        continue;
      }
      total += Number(execSync(`ps -o rss= -p ${pid}`, { encoding: 'utf8' }).trim() || 0) / 1024;
    } catch {
      // process gone
    }
  }
  return Math.round(total);
}

async function dbCounts() {
  const c = async (m: typeof Visit) => ({
    all: await m.countDocuments(),
    simulated: await m.countDocuments({ isSimulated: true }),
  });
  return {
    visits: await c(Visit),
    patients: await c(Patient as unknown as typeof Visit),
    testOrders: await c(TestOrder as unknown as typeof Visit),
    auditLog: await c(AuditLog as unknown as typeof Visit),
  };
}

interface Row {
  id: string;
  status: string;
  currentVisitId: string | null;
  currentStatus: string | null;
  doctorName: string;
}

type Config = Record<string, unknown>;
const BASE_CONFIG: Config = {
  arrivalIntervalSec: 20,
  bandMix: { URGENT: 15, PRIORITY: 35, ROUTINE: 50 },
  redFlagPct: 3,
  deptMix: { M: 50, O: 25, N: 25 },
  realTriage: true,
  autoDoctors: true,
  autoTechnician: true,
  autoCheckIn: true,
};

async function main() {
  await connectDb();
  const staff = (await login('staff1@arogya.demo')).token;
  const humanEmail = ROUND === 'full' ? 'neha@arogya.demo' : 'anil@arogya.demo';
  const human = await login(humanEmail);
  const doctorId = human.user.doctorId!;
  const before = await dbCounts();
  if (before.visits.simulated > 0) throw new Error('Simulated data present: Reset first');

  const socket = await humanSocket(human.token, doctorId);
  const config: Config =
    ROUND === 'full' ? BASE_CONFIG : { ...BASE_CONFIG, deptMix: { M: 0, O: 50, N: 50 } };
  const samples: Record<string, unknown>[] = [];
  const latency: Record<string, number[]> = {};
  const record = (k: string, ms: number) => (latency[k] ??= []).push(Math.round(ms));
  const problems: string[] = [];
  const humanLog: { token: string; simulated: boolean; action: string; at: string }[] = [];
  const realTokens: string[] = [];
  let ordersPlaced = 0;

  // Preload, timed.
  const t0 = Date.now();
  const pre = await call('POST', '/demo/preload', staff, config);
  if (pre.status !== 202) throw new Error(`preload ${pre.status} ${JSON.stringify(pre.body)}`);
  for (;;) {
    const s = await call<{ preload: { done: number; total: number; running: boolean } }>(
      'GET',
      '/demo/status',
      staff,
    );
    if (s.body.preload && !s.body.preload.running) break;
    await sleep(1000);
  }
  const preloadSec = (Date.now() - t0) / 1000;
  const start = await call('POST', '/demo/start', staff, config);
  if (start.status !== 200) throw new Error(`start ${start.status}`);
  const startedAt = Date.now();
  const endAt = startedAt + MINUTES * 60_000;
  let nextSample = 0;
  let nextReal = 0;
  const calledAt = new Map<string, number>();
  const startedConsult = new Map<string, number>();

  while (Date.now() < endAt) {
    const now = Date.now();

    // Medicine-free round: staff register a real Medicine patient every 90 s (3 in all).
    if (ROUND === 'medicine-free' && realTokens.length < 3 && now >= nextReal) {
      nextReal = now + 90_000;
      const n = realTokens.length + 1;
      const triageInput = {
        age: 30 + n * 7,
        chips: ['FEVER'],
        freeText: ['bukhar 3 din se, body pain', 'fever and cough for two days', 'तीन दिन से बुखार'][
          n - 1
        ],
        duration: '1–3 days',
        severity: 'Moderate',
      };
      const p = await call<
        Record<string, unknown> & { previewToken: string; suggestedBand: string }
      >('POST', '/triage/preview', staff, triageInput);
      record('triagePreview(real)', p.ms);
      const { previewToken } = p.body;
      const triageResult = Object.fromEntries(
        Object.entries(p.body).filter(([k]) => k !== 'previewToken' && k !== 'previewExpiresAt'),
      );
      const v = await call<{ visit: { token: string } }>('POST', '/visits', staff, {
        patient: {
          name: `Live Patient ${n}`,
          age: triageInput.age,
          gender: 'F',
          phone: `98000000${10 + n}`,
        },
        deptCode: 'M',
        followUp: false,
        triageInput,
        triageResult,
        finalBand: p.body.suggestedBand,
        previewToken,
      });
      if (v.status !== 201)
        problems.push(`real registration ${v.status}: ${JSON.stringify(v.body)}`);
      else realTokens.push(v.body.visit.token);
    }

    // The human doctor.
    const roster = await call<{ roster: Row[] }>('GET', '/roster/today', human.token);
    const me = roster.body.roster.find((r) => r.doctorName === human.user.name);
    if (me && !me.currentVisitId && me.status === 'AVAILABLE') {
      const r = await call<{ visit?: { _id: string; token: string; isSimulated: boolean } }>(
        'POST',
        '/queues/next',
        human.token,
      );
      record('callNext(human)', r.ms);
      if (r.body.visit) {
        calledAt.set(r.body.visit._id, Date.now());
        humanLog.push({
          token: r.body.visit.token,
          simulated: r.body.visit.isSimulated,
          action: 'called',
          at: new Date().toISOString(),
        });
        if (ROUND === 'medicine-free' && r.body.visit.isSimulated) {
          problems.push(`Anil was given simulated ${r.body.visit.token}`);
        }
      }
    } else if (me?.currentVisitId) {
      const id = me.currentVisitId;
      const v = await Visit.findById(id, { lane: 1, isSimulated: 1, status: 1 }).lean();
      if (me.currentStatus === 'CALLED' && now - (calledAt.get(id) ?? 0) >= 5_000) {
        const r = await call('POST', `/visits/${id}/start`, human.token);
        if (r.status === 200) startedConsult.set(id, Date.now());
      } else if (
        me.currentStatus === 'IN_CONSULT' &&
        now - (startedConsult.get(id) ?? 0) >= 25_000
      ) {
        if (ROUND === 'full' && v?.lane === 'NEW' && v.isSimulated && ordersPlaced < 2) {
          const r = await call('POST', `/visits/${id}/order-tests`, human.token, {
            tests: [{ testKey: 'MRI' }, { testKey: 'PET' }],
            notes: 'Live session: MRI + PET for fusion.',
          });
          if (r.status === 200) ordersPlaced += 1;
          else problems.push(`order-tests ${r.status}`);
        } else {
          const r = await call('POST', `/visits/${id}/complete`, human.token, {
            notes: 'Seen in the live session.',
            advice: 'Review if not better.',
          });
          record('complete(human)', r.ms);
        }
      }
    }

    if (now >= nextSample) {
      nextSample = now + SAMPLE_MS;
      const lat: Record<string, number> = {};
      for (const [k, path] of [
        ['queuesM', '/queues/M'],
        ['queuesN', '/queues/N'],
        ['stats', '/stats/today'],
        ['audit', '/audit?limit=50'],
        ['demoStatus', '/demo/status'],
      ] as const) {
        const r = await call('GET', path, staff);
        if (r.status !== 200) problems.push(`${path} → ${r.status}`);
        lat[k] = Math.round(r.ms);
        record(k, r.ms);
      }
      const sample: Record<string, unknown> = {
        t: Math.round((now - startedAt) / 1000),
        memMb: {
          server: memMb(pidsOnPort(4000)),
          fusion: memMb(pidsOnPort(8001)),
          ollama: memMb(ollamaPids()),
        },
        swap: execSync('sysctl -n vm.swapusage || true', { encoding: 'utf8' }).trim(),
        latencyMs: lat,
        simulated: await Visit.countDocuments({ isSimulated: true }),
        waiting: await Visit.countDocuments({ status: 'WAITING' }),
      };
      if (ROUND === 'medicine-free') {
        const simInM = await Visit.countDocuments({ deptCode: 'M', isSimulated: true });
        const q = await call<{
          newLane: { token: string }[];
          reviewLane: { reviewToken?: string }[];
        }>('GET', '/queues/M', staff);
        const foreign = q.body.newLane.map((r) => r.token).filter((t) => !realTokens.includes(t));
        sample.medicine = {
          simulatedVisits: simInM,
          queue: q.body.newLane.map((r) => r.token),
          foreign,
        };
        if (simInM > 0 || foreign.length > 0)
          problems.push(
            `t=${sample.t}s Medicine: ${simInM} simulated, foreign ${foreign.join(',')}`,
          );
      }
      samples.push(sample);
      console.log(JSON.stringify(sample));
    }
    await sleep(STEP_MS);
  }

  // Stop, measure, reset.
  await call('POST', '/demo/stop', staff);
  const status = (await call<Record<string, unknown>>('GET', '/demo/status', staff)).body;
  const sim = await Visit.find(
    { isSimulated: true },
    { triage: 1, fusionStatus: 1, fusion: 1, status: 1, lane: 1, deptCode: 1 },
  ).lean();
  const triageMs = sim.map((v) => v.triage.ms);
  const llm = { OK: 0, FAILED: 0, SKIPPED: 0 } as Record<string, number>;
  for (const v of sim) llm[v.triage.llmStatus] = (llm[v.triage.llmStatus] ?? 0) + 1;
  const fusion = sim.filter((v) => v.fusionStatus !== 'NOT_APPLICABLE');
  const report = {
    round: ROUND,
    minutes: MINUTES,
    preloadSec,
    activity: status.activity,
    demoErrors: status.errors,
    simulatedVisits: sim.length,
    byStatus: status.simulated,
    triage: {
      llmStatus: llm,
      msOverall: summary(triageMs),
      msOk: summary(sim.filter((v) => v.triage.llmStatus === 'OK').map((v) => v.triage.ms)),
    },
    fusion: {
      visits: fusion.map((v) => ({
        status: v.fusionStatus,
        ms: v.fusion?.ms ?? null,
        model: v.fusion?.model ?? null,
        metrics: v.fusion?.metrics ?? null,
      })),
    },
    human: { doctor: humanEmail, ordersPlaced, log: humanLog },
    realTokens,
    apiLatencyMs: Object.fromEntries(Object.entries(latency).map(([k, xs]) => [k, summary(xs)])),
    memMb: {
      server: summary(samples.map((s) => (s.memMb as { server: number | null }).server ?? 0)),
      fusion: summary(samples.map((s) => (s.memMb as { fusion: number | null }).fusion ?? 0)),
      ollama: summary(samples.map((s) => (s.memMb as { ollama: number | null }).ollama ?? 0)),
      first: samples[0]?.memMb,
      last: samples.at(-1)?.memMb,
    },
    problems,
  };
  const reset = await call<{ deleted: unknown }>('POST', '/demo/reset', staff);
  socket.close();
  const after = await dbCounts();
  const realDelta = {
    visits: after.visits.all - before.visits.all,
    patients: after.patients.all - before.patients.all,
    testOrders: after.testOrders.all - before.testOrders.all,
    auditLog: after.auditLog.all - before.auditLog.all,
  };
  const out = { ...report, reset: reset.body.deleted, before, after, realDelta };
  console.log('=== REPORT ===');
  console.log(JSON.stringify(out, null, 2));
  if (OUT) writeFileSync(OUT, JSON.stringify({ samples, report: out }, null, 2));
  await disconnectDb();
}

main().catch(async (err: unknown) => {
  console.error(err);
  await disconnectDb();
  process.exit(1);
});
