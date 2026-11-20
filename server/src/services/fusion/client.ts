import { z } from 'zod';

/**
 * Client for the Python fusion service (PRD §10.4). Swappable for tests with
 * `setFusionClient` (service.ts), like the event sink and the LLM extractor.
 */

export type FusionMethod = 'model' | 'average';

export interface FusionImage {
  buffer: Buffer;
  mimeType: string;
  filename: string;
}

export interface FuseRequest {
  baseUrl: string;
  mri: FusionImage;
  pet: FusionImage;
  method: FusionMethod;
  signal: AbortSignal;
}

export const fusionMetricsSchema = z.object({
  entropy: z.number().finite(),
  ssim: z.number().finite(),
  mutualInformation: z.number().finite(),
  qabf: z.number().finite(),
});
export type FusionMetrics = z.infer<typeof fusionMetricsSchema>;

const fuseResponseSchema = z.object({
  fusedImageBase64: z.string().min(1),
  metrics: fusionMetricsSchema,
  method: z.enum(['model', 'average']),
  model: z.string().min(1),
  ms: z.number().nonnegative(),
});

export interface FuseResult {
  png: Buffer;
  metrics: FusionMetrics;
  method: FusionMethod;
  model: string;
  ms: number;
}

const healthSchema = z.object({
  ok: z.boolean(),
  model: z.string().nullable(),
  device: z.string(),
});
export type FusionHealth = z.infer<typeof healthSchema>;

export interface FusionClient {
  fuse(req: FuseRequest): Promise<FuseResult>;
  health(baseUrl: string, signal: AbortSignal): Promise<FusionHealth>;
}

export class FusionServiceError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'FusionServiceError';
  }
}

const join = (base: string, p: string) => `${base.replace(/\/+$/, '')}${p}`;

export const httpFusionClient: FusionClient = {
  async fuse({ baseUrl, mri, pet, method, signal }) {
    const form = new FormData();
    form.append(
      'mri',
      new Blob([new Uint8Array(mri.buffer)], { type: mri.mimeType }),
      mri.filename,
    );
    form.append(
      'pet',
      new Blob([new Uint8Array(pet.buffer)], { type: pet.mimeType }),
      pet.filename,
    );
    form.append('method', method);
    const res = await fetch(join(baseUrl, '/fuse'), { method: 'POST', body: form, signal });
    const body: unknown = await res.json().catch(() => null);
    if (!res.ok) {
      const msg = (body as { error?: { message?: string } } | null)?.error?.message;
      throw new FusionServiceError(`fusion service ${res.status}${msg ? `: ${msg}` : ''}`);
    }
    const parsed = fuseResponseSchema.safeParse(body);
    if (!parsed.success) throw new FusionServiceError('fusion service sent an invalid response');
    const { fusedImageBase64, ...rest } = parsed.data;
    return { png: Buffer.from(fusedImageBase64, 'base64'), ...rest };
  },

  async health(baseUrl, signal) {
    const res = await fetch(join(baseUrl, '/health'), { signal });
    if (!res.ok) throw new FusionServiceError(`fusion service ${res.status}`);
    const parsed = healthSchema.safeParse(await res.json());
    if (!parsed.success) throw new FusionServiceError('fusion service sent an invalid response');
    return parsed.data;
  },
};
