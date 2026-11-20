import { describe, expect, it } from 'vitest';
import { isFusionTest, pickFusionPair, type PairOrder } from './pair.js';

let n = 0;
function order(
  testKey: string,
  status: string,
  files: [string, string][] = [['a.png', 'image/png']],
  completedAt: Date | null = new Date('2026-11-16T05:00:00Z'),
): PairOrder {
  n += 1;
  return {
    _id: `o${n}`,
    testKey,
    status,
    completedAt,
    files: files.map(([path, mimeType]) => ({ path, mimeType })),
  };
}

describe('pickFusionPair (§9.5, E22)', () => {
  it('pairs a completed MRI and a completed PET', () => {
    const mri = order('MRI', 'COMPLETED', [['m.png', 'image/png']]);
    const pet = order('PET', 'COMPLETED', [['p.jpg', 'image/jpeg']]);
    expect(
      pickFusionPair([order('CBC', 'COMPLETED', [['c.pdf', 'application/pdf']]), mri, pet]),
    ).toEqual({
      mri: { orderId: mri._id, filename: 'm.png', mimeType: 'image/png' },
      pet: { orderId: pet._id, filename: 'p.jpg', mimeType: 'image/jpeg' },
    });
  });

  it('E22: only MRI or only PET → null', () => {
    expect(pickFusionPair([order('MRI', 'COMPLETED')])).toBeNull();
    expect(pickFusionPair([order('PET', 'COMPLETED')])).toBeNull();
    expect(pickFusionPair([])).toBeNull();
  });

  it('needs both COMPLETED (ordered or cancelled partner → null)', () => {
    expect(pickFusionPair([order('MRI', 'COMPLETED'), order('PET', 'ORDERED', [])])).toBeNull();
    expect(pickFusionPair([order('MRI', 'COMPLETED'), order('PET', 'CANCELLED', [])])).toBeNull();
  });

  it('needs an image file on each', () => {
    const pdfPet = order('PET', 'COMPLETED', [['p.pdf', 'application/pdf']]);
    expect(pickFusionPair([order('MRI', 'COMPLETED'), pdfPet])).toBeNull();
  });

  it('uses the first image of each order', () => {
    const mri = order('MRI', 'COMPLETED', [
      ['first.png', 'image/png'],
      ['second.jpg', 'image/jpeg'],
    ]);
    const pet = order('PET', 'COMPLETED', [
      ['note.pdf', 'application/pdf'],
      ['p1.jpg', 'image/jpeg'],
      ['p2.png', 'image/png'],
    ]);
    const p = pickFusionPair([mri, pet])!;
    expect(p.mri.filename).toBe('first.png');
    expect(p.pet.filename).toBe('p1.jpg');
  });

  it('E18: the most recently completed MRI/PET wins', () => {
    const old = order(
      'MRI',
      'COMPLETED',
      [['old.png', 'image/png']],
      new Date('2026-11-16T05:00:00Z'),
    );
    const fresh = order(
      'MRI',
      'COMPLETED',
      [['new.png', 'image/png']],
      new Date('2026-11-17T05:00:00Z'),
    );
    const pet = order('PET', 'COMPLETED');
    expect(pickFusionPair([fresh, old, pet])!.mri.filename).toBe('new.png');
    expect(pickFusionPair([old, fresh, pet])!.mri.filename).toBe('new.png');
  });

  it('isFusionTest', () => {
    expect(isFusionTest('MRI')).toBe(true);
    expect(isFusionTest('PET')).toBe(true);
    expect(isFusionTest('CT')).toBe(false);
  });
});
