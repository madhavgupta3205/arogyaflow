// Shared e2e helpers: talk to the real API (:4000) the way the client does.
import {
  expect,
  type APIRequestContext,
  type Browser,
  type BrowserContext,
} from '@playwright/test';

export const API = 'http://localhost:4000/api';
export const PASSWORD = 'demo1234';
export const SHOTS = '.shots';

export async function apiLogin(request: APIRequestContext, email: string): Promise<string> {
  const r = await request.post(`${API}/auth/login`, { data: { email, password: PASSWORD } });
  expect(r.ok(), await r.text()).toBe(true);
  return ((await r.json()) as { token: string }).token;
}

export const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

export async function apiGet<T>(
  request: APIRequestContext,
  token: string,
  path: string,
): Promise<T> {
  const r = await request.get(`${API}${path}`, { headers: bearer(token) });
  expect(r.ok(), `${path}: ${await r.text()}`).toBe(true);
  return (await r.json()) as T;
}

export async function apiPost<T>(
  request: APIRequestContext,
  token: string,
  path: string,
  data: object = {},
): Promise<T> {
  const r = await request.post(`${API}${path}`, { headers: bearer(token), data });
  expect(r.ok(), `${path}: ${await r.text()}`).toBe(true);
  return (await r.json()) as T;
}

export type Reg = {
  name: string;
  age: number;
  gender: string;
  phone: string;
  chips: readonly string[];
  severity?: string;
  deptCode?: 'M' | 'O' | 'N';
};

export interface RegisteredVisit {
  visit: { _id: string; token: string; publicId: string };
}

/** Registers through the API exactly as the Staff Desk does (preview, then confirm). */
export async function register(
  request: APIRequestContext,
  staff: string,
  p: Reg,
): Promise<RegisteredVisit> {
  const triageInput = {
    age: p.age,
    chips: [...p.chips],
    duration: '1–3 days',
    severity: p.severity ?? 'Moderate',
  };
  const {
    previewToken,
    previewExpiresAt: _exp,
    ...triageResult
  } = await apiPost<{
    suggestedBand: string;
    previewToken: string;
    previewExpiresAt: string;
  }>(request, staff, '/triage/preview', triageInput);
  void _exp;
  return apiPost<RegisteredVisit>(request, staff, '/visits', {
    patient: { name: p.name, age: p.age, gender: p.gender, phone: p.phone },
    deptCode: p.deptCode ?? 'M',
    followUp: false,
    triageInput,
    triageResult,
    finalBand: triageResult.suggestedBand,
    previewToken,
  });
}

/** A browser context already signed in (JWT in localStorage, as the login page does). */
export async function signedIn(browser: Browser, token: string): Promise<BrowserContext> {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  await ctx.addInitScript((t) => window.localStorage.setItem('arogya.token', t), token);
  return ctx;
}
