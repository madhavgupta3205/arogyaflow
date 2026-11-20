import { afterEach, describe, expect, it, vi } from 'vitest';
import { FusionServiceError, httpFusionClient } from './client.js';

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const okBody = {
  fusedImageBase64: PNG.toString('base64'),
  metrics: { entropy: 6.1, ssim: 0.7, mutualInformation: 3.2, qabf: 0.6 },
  method: 'average',
  model: 'average',
  ms: 12,
};
const req = (signal = new AbortController().signal) => ({
  baseUrl: 'http://fusion.test:8001/',
  mri: { buffer: Buffer.from('mri-bytes'), mimeType: 'image/png', filename: 'm.png' },
  pet: { buffer: Buffer.from('pet-bytes'), mimeType: 'image/jpeg', filename: 'p.jpg' },
  method: 'average' as const,
  signal,
});

afterEach(() => vi.unstubAllGlobals());

function stubFetch(status: number, body: unknown) {
  const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(
    async () => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status }),
  );
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

describe('httpFusionClient.fuse', () => {
  it('posts multipart mri, pet and method to /fuse and decodes the PNG', async () => {
    const fetchMock = stubFetch(200, okBody);
    const r = await httpFusionClient.fuse(req());
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('http://fusion.test:8001/fuse');
    expect(init!.method).toBe('POST');
    const form = init!.body as FormData;
    expect(form.get('method')).toBe('average');
    const mri = form.get('mri') as File;
    expect(mri.name).toBe('m.png');
    expect(mri.type).toBe('image/png');
    expect(Buffer.from(await mri.arrayBuffer()).toString()).toBe('mri-bytes');
    expect((form.get('pet') as File).type).toBe('image/jpeg');
    expect(r.png.equals(PNG)).toBe(true);
    expect(r).toMatchObject({
      metrics: okBody.metrics,
      method: 'average',
      model: 'average',
      ms: 12,
    });
  });

  it('passes the abort signal', async () => {
    const fetchMock = stubFetch(200, okBody);
    const c = new AbortController();
    await httpFusionClient.fuse(req(c.signal));
    expect(fetchMock.mock.calls[0]![1]!.signal).toBe(c.signal);
  });

  it('a 400 carries the service message', async () => {
    stubFetch(400, {
      error: { code: 'UNREADABLE_IMAGE', message: 'pet: the image could not be read.' },
    });
    await expect(httpFusionClient.fuse(req())).rejects.toThrow(
      'fusion service 400: pet: the image could not be read.',
    );
  });

  it('an invalid or non-JSON answer is an error', async () => {
    stubFetch(200, { ...okBody, metrics: { entropy: 'x' } });
    await expect(httpFusionClient.fuse(req())).rejects.toBeInstanceOf(FusionServiceError);
    stubFetch(502, '<html>bad gateway</html>');
    await expect(httpFusionClient.fuse(req())).rejects.toThrow('fusion service 502');
  });
});

describe('httpFusionClient.health', () => {
  it('reads { ok, model, device }', async () => {
    stubFetch(200, { ok: true, model: 'swinfusion', device: 'mps' });
    await expect(
      httpFusionClient.health('http://fusion.test:8001', new AbortController().signal),
    ).resolves.toEqual({ ok: true, model: 'swinfusion', device: 'mps' });
  });
});
