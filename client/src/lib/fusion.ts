// PRD §10.5 / §10.6 fusion viewer logic (Prompt 10). Pure.
import type { FusionMetrics, FusionSource } from '@/api/types';
import { resultFilePath } from '@/lib/doctor';
import type { FusionStatus } from '@/lib/domain';

export type FusionView = 'none' | 'pending' | 'ready' | 'failed';

/** NOT_APPLICABLE → no fusion section at all (E22: the images stay in the test list). */
export function fusionView(status: FusionStatus | undefined): FusionView {
  switch (status) {
    case 'PENDING':
      return 'pending';
    case 'READY':
      return 'ready';
    case 'FAILED':
      return 'failed';
    default:
      return 'none';
  }
}

// ---- Synced zoom and pan: one state drives all panels ----

export const ZOOM_MIN = 1;
export const ZOOM_MAX = 4;
export const ZOOM_STEP = 0.5;

export function clampZoom(z: number): number {
  return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round(z * 2) / 2));
}
export const zoomIn = (z: number) => clampZoom(z + ZOOM_STEP);
export const zoomOut = (z: number) => clampZoom(z - ZOOM_STEP);

export interface Pan {
  x: number;
  y: number;
}
export const NO_PAN: Pan = { x: 0, y: 0 };

/**
 * Pan as a fraction of the panel size, so panels of any pixel size stay in step. With
 * `translate(x, y) scale(z)` around the centre, the edge of the image reaches the panel
 * edge at ±(z − 1) / 2 of the panel.
 */
export function clampPan(p: Pan, zoom: number): Pan {
  const max = (zoom - 1) / 2;
  const c = (v: number) => Math.min(max, Math.max(-max, v)) + 0;
  return { x: c(p.x), y: c(p.y) };
}

/** CSS transform of every image in the viewer. */
export function imageTransform(zoom: number, pan: Pan): string {
  return `translate(${(pan.x * 100).toFixed(2)}%, ${(pan.y * 100).toFixed(2)}%) scale(${zoom})`;
}

// ---- Blend slider: 0 = MRI only, 100 = PET only ----

export const BLEND_DEFAULT = 50;

export function clampBlend(v: number): number {
  if (!Number.isFinite(v)) return BLEND_DEFAULT;
  return Math.min(100, Math.max(0, Math.round(v)));
}

/** Opacity of the PET image laid over the MRI. */
export function petOpacity(v: number): number {
  return clampBlend(v) / 100;
}

export function blendShares(v: number): { mri: number; pet: number } {
  const pet = clampBlend(v);
  return { mri: 100 - pet, pet };
}

// ---- §10.5 metrics in plain words ----

export type MetricKey = keyof FusionMetrics;
export const METRIC_KEYS: readonly MetricKey[] = ['entropy', 'ssim', 'mutualInformation', 'qabf'];

/** Entropy and MI are in bits; SSIM and Qabf are 0–1 scores. */
export function formatMetric(key: MetricKey, value: number | undefined | null): string {
  if (value === undefined || value === null || !Number.isFinite(value)) return '—';
  const n = value.toFixed(2);
  return key === 'entropy' || key === 'mutualInformation' ? `${n} bits` : n;
}

/** "820 ms", "1.7 s", "12 s". */
export function formatFusionTime(ms: number | undefined | null): string {
  if (ms === undefined || ms === null || !Number.isFinite(ms)) return '—';
  if (ms < 1000) return `${Math.round(ms)} ms`;
  const s = ms / 1000;
  return s < 10 ? `${s.toFixed(1)} s` : `${Math.round(s)} s`;
}

/** Authenticated paths of the two originals (the §9.5 result-file route). */
export function sourcePaths(
  visitId: string,
  sources: { mri: FusionSource; pet: FusionSource } | null,
): { mri: string | null; pet: string | null } {
  return {
    mri: sources ? resultFilePath(visitId, sources.mri.orderId, sources.mri.filename) : null,
    pet: sources ? resultFilePath(visitId, sources.pet.orderId, sources.pet.filename) : null,
  };
}

/**
 * §17.8 fused PNG route (DOCTOR). With the run id the server answers only for that run, so
 * the image cached under a run's key is always that run's image.
 */
export function fusedImagePath(visitId: string, runId?: string | null): string {
  const base = `/fusion/${encodeURIComponent(visitId)}/image`;
  return runId ? `${base}?run=${encodeURIComponent(runId)}` : base;
}

// ---- Diagnostics Desk "Fusion today" (§11.4) ----

export interface FusionRowSource {
  visitId: string;
  token: string;
  testKey: string;
  patient: { name: string; age: number } | null;
  completedAt: string;
  fusionStatus: FusionStatus;
}

export interface FusionRow {
  visitId: string;
  token: string;
  patientName: string | null;
  status: Exclude<FusionStatus, 'NOT_APPLICABLE'>;
  at: string;
}

/**
 * One row per visit with an MRI or PET in today's completed list whose fusion has started
 * (status ≠ NOT_APPLICABLE, so the visit has a complete pair even if the other scan was
 * done on an earlier day). Newest completion first.
 */
export function fusionRows(items: readonly FusionRowSource[]): FusionRow[] {
  const byVisit = new Map<string, FusionRowSource[]>();
  for (const i of items) {
    if (i.testKey !== 'MRI' && i.testKey !== 'PET') continue;
    byVisit.set(i.visitId, [...(byVisit.get(i.visitId) ?? []), i]);
  }
  const rows: FusionRow[] = [];
  for (const [visitId, list] of byVisit) {
    const latest = [...list].sort((a, b) => b.completedAt.localeCompare(a.completedAt))[0]!;
    if (latest.fusionStatus === 'NOT_APPLICABLE') continue;
    rows.push({
      visitId,
      token: latest.token,
      patientName: latest.patient?.name ?? null,
      status: latest.fusionStatus,
      at: latest.completedAt,
    });
  }
  return rows.sort((a, b) => b.at.localeCompare(a.at));
}
