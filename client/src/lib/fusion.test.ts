import { describe, expect, it } from 'vitest';
import en from '@/i18n/en.json';
import {
  METRIC_KEYS,
  blendShares,
  clampBlend,
  clampPan,
  clampZoom,
  formatFusionTime,
  formatMetric,
  fusedImagePath,
  fusionRows,
  fusionView,
  imageTransform,
  petOpacity,
  sourcePaths,
  zoomIn,
  zoomOut,
  type FusionRowSource,
} from './fusion';

describe('fusionView', () => {
  it('maps §10.4 statuses; NOT_APPLICABLE → none (E22)', () => {
    expect(fusionView('NOT_APPLICABLE')).toBe('none');
    expect(fusionView(undefined)).toBe('none');
    expect(fusionView('PENDING')).toBe('pending');
    expect(fusionView('READY')).toBe('ready');
    expect(fusionView('FAILED')).toBe('failed');
  });
});

describe('synced zoom and pan (§10.6)', () => {
  it('zoom steps by 0.5 between 1× and 4×', () => {
    expect(zoomIn(1)).toBe(1.5);
    expect(zoomIn(4)).toBe(4);
    expect(zoomOut(1)).toBe(1);
    expect(zoomOut(2)).toBe(1.5);
    expect(clampZoom(9)).toBe(4);
    expect(clampZoom(0.2)).toBe(1);
  });

  it('no pan at 1×; at 2× the image may move half a panel each way', () => {
    expect(clampPan({ x: 0.3, y: -0.3 }, 1)).toEqual({ x: 0, y: 0 });
    expect(clampPan({ x: 0.9, y: -0.9 }, 2)).toEqual({ x: 0.5, y: -0.5 });
    expect(clampPan({ x: 0.2, y: 0.1 }, 2)).toEqual({ x: 0.2, y: 0.1 });
  });

  it('one transform string for every panel', () => {
    expect(imageTransform(1, { x: 0, y: 0 })).toBe('translate(0.00%, 0.00%) scale(1)');
    expect(imageTransform(2.5, { x: 0.25, y: -0.1 })).toBe('translate(25.00%, -10.00%) scale(2.5)');
  });
});

describe('blend slider: 0 = MRI only, 100 = PET only', () => {
  it('PET opacity follows the slider', () => {
    expect(petOpacity(0)).toBe(0);
    expect(petOpacity(100)).toBe(1);
    expect(petOpacity(30)).toBe(0.3);
  });
  it('clamps and rounds; NaN → the default', () => {
    expect(clampBlend(-5)).toBe(0);
    expect(clampBlend(140)).toBe(100);
    expect(clampBlend(33.6)).toBe(34);
    expect(clampBlend(Number.NaN)).toBe(50);
  });
  it('shares add up to 100', () => {
    expect(blendShares(0)).toEqual({ mri: 100, pet: 0 });
    expect(blendShares(70)).toEqual({ mri: 30, pet: 70 });
  });
});

describe('§10.5 metrics in plain words', () => {
  it('has a name, meaning and direction for all four metrics', () => {
    expect(METRIC_KEYS).toEqual(['entropy', 'ssim', 'mutualInformation', 'qabf']);
    for (const k of METRIC_KEYS) {
      const m = en.doctor.fusion.metrics[k];
      expect(m.name).toBeTruthy();
      expect(m.meaning).toBeTruthy();
      expect(m.better).toMatch(/^Higher/);
    }
  });
  it('formats bits and 0–1 scores', () => {
    expect(formatMetric('entropy', 6.1234)).toBe('6.12 bits');
    expect(formatMetric('mutualInformation', 3.4)).toBe('3.40 bits');
    expect(formatMetric('ssim', 0.7071)).toBe('0.71');
    expect(formatMetric('qabf', 0.6)).toBe('0.60');
    expect(formatMetric('qabf', undefined)).toBe('—');
  });
  it('fusion time', () => {
    expect(formatFusionTime(820)).toBe('820 ms');
    expect(formatFusionTime(1734)).toBe('1.7 s');
    expect(formatFusionTime(12_400)).toBe('12 s');
    expect(formatFusionTime(null)).toBe('—');
  });
});

describe('image paths (never a token in the URL)', () => {
  it('originals use the §9.5 file route; fused uses §17.8', () => {
    const p = sourcePaths('v1', {
      mri: { orderId: 'o1', filename: 'a.png', mimeType: 'image/png' },
      pet: { orderId: 'o2', filename: 'b.jpg', mimeType: 'image/jpeg' },
    });
    expect(p).toEqual({ mri: '/files/v1/o1/a.png', pet: '/files/v1/o2/b.jpg' });
    expect(sourcePaths('v1', null)).toEqual({ mri: null, pet: null });
    expect(fusedImagePath('v1')).toBe('/fusion/v1/image');
  });
});

describe('fusionRows (§11.4 Fusion today)', () => {
  const item = (o: Partial<FusionRowSource>): FusionRowSource => ({
    visitId: 'v1',
    token: 'N-001',
    testKey: 'MRI',
    patient: { name: 'Gurpreet Singh', age: 45 },
    completedAt: '2026-11-20T05:00:00.000Z',
    fusionStatus: 'READY',
    ...o,
  });

  it('one row per visit, newest first; skips NOT_APPLICABLE and other tests', () => {
    const rows = fusionRows([
      item({ testKey: 'PET', completedAt: '2026-11-20T05:10:00.000Z' }),
      item({}),
      item({
        visitId: 'v2',
        token: 'M-004',
        testKey: 'PET',
        fusionStatus: 'FAILED',
        completedAt: '2026-11-20T06:00:00.000Z',
      }),
      item({ visitId: 'v3', testKey: 'MRI', fusionStatus: 'NOT_APPLICABLE' }),
      item({ visitId: 'v4', testKey: 'CT', fusionStatus: 'READY' }),
    ]);
    expect(rows.map((r) => [r.token, r.status])).toEqual([
      ['M-004', 'FAILED'],
      ['N-001', 'READY'],
    ]);
    expect(rows[1]).toMatchObject({
      patientName: 'Gurpreet Singh',
      at: '2026-11-20T05:10:00.000Z',
    });
  });
});
