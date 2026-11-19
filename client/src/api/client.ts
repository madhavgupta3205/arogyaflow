// §17: base /api, Bearer JWT, errors as { error: { code, message, details? } }.
import i18n from '@/i18n';
import { getToken, setToken } from '@/lib/auth';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

type Listener = () => void;
const unauthorizedListeners = new Set<Listener>();

/** Called on any 401 from an authenticated request (session over). */
export function onUnauthorized(l: Listener): () => void {
  unauthorizedListeners.add(l);
  return () => unauthorizedListeners.delete(l);
}

export async function apiFetch<T>(
  path: string,
  init: {
    method?: string;
    body?: unknown;
    signal?: AbortSignal;
    auth?: boolean;
    /** Sees the raw response (e.g. its Date header) before the body is read. */
    onResponse?: (res: Response) => void;
  } = {},
): Promise<T> {
  const token = init.auth === false ? null : getToken();
  const isForm = typeof FormData !== 'undefined' && init.body instanceof FormData;
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method: init.method ?? 'GET',
      headers: {
        ...(init.body !== undefined && !isForm ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      // FormData (multipart uploads, §17.7) goes as-is; the browser sets the boundary.
      ...(init.body !== undefined
        ? { body: isForm ? (init.body as FormData) : JSON.stringify(init.body) }
        : {}),
      ...(init.signal ? { signal: init.signal } : {}),
    });
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err;
    throw new ApiError(0, 'NETWORK', i18n.t('errors.network', { lng: 'en' }));
  }
  init.onResponse?.(res);
  const text = await res.text();
  let data: unknown;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!res.ok) {
    const e = (data as { error?: { code?: string; message?: string; details?: unknown } } | null)
      ?.error;
    if (res.status === 401 && token) {
      setToken(null);
      for (const l of unauthorizedListeners) l();
    }
    throw new ApiError(
      res.status,
      e?.code ?? 'HTTP_ERROR',
      e?.message ?? i18n.t('errors.unknown', { lng: 'en', status: res.status }),
      (e?.details as Record<string, unknown> | undefined) ?? undefined,
    );
  }
  return data as T;
}

export function errorMessage(err: unknown): string {
  if (err instanceof ApiError) return err.message;
  return i18n.t('errors.network', { lng: 'en' });
}

/** GET a binary (e.g. a §9.5 result file) with the Bearer token; never puts the token in a URL. */
export async function apiBlob(path: string, signal?: AbortSignal): Promise<Blob> {
  const token = getToken();
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      ...(signal ? { signal } : {}),
    });
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err;
    throw new ApiError(0, 'NETWORK', i18n.t('errors.network', { lng: 'en' }));
  }
  if (!res.ok) {
    if (res.status === 401 && token) {
      setToken(null);
      for (const l of unauthorizedListeners) l();
    }
    throw new ApiError(
      res.status,
      'HTTP_ERROR',
      i18n.t('errors.unknown', { lng: 'en', status: res.status }),
    );
  }
  return res.blob();
}
