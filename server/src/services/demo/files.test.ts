import { describe, expect, it } from 'vitest';
import { detectFileType, imageDimensions, validateUploads } from '../tests/files.js';
import { datasetPairs, pairFor, placeholderPdf, placeholderPng, resultFilesFor } from './files.js';

describe('auto-technician files (§19.2, §24)', () => {
  it('generated PDF and PNG pass the §9.5 upload checks', () => {
    const pdf = placeholderPdf('Simulated report: CBC');
    const png = placeholderPng();
    expect(detectFileType(pdf)).toBe('pdf');
    expect(detectFileType(png)).toBe('png');
    expect(imageDimensions(png, 'png')).toEqual({ width: 128, height: 128 });
    const lab = validateUploads([{ originalname: 'r.pdf', size: pdf.length, buffer: pdf }], 'LAB');
    const rad = validateUploads(
      [{ originalname: 'x.png', size: png.length, buffer: png }],
      'RADIOLOGY',
    );
    expect(lab.ok && rad.ok).toBe(true);
  });

  it('lab tests get a PDF, X-ray/CT a PNG', () => {
    expect(detectFileType(resultFilesFor('v1', 'CBC', 'Complete Blood Count')[0]!.buffer)).toBe(
      'pdf',
    );
    expect(detectFileType(resultFilesFor('v1', 'XRAY', 'X-ray')[0]!.buffer)).toBe('png');
  });

  // The AANLIB pairs live in datasets/ (gitignored, §10.3); skip where they aren't present.
  it.skipIf(datasetPairs().length === 0)(
    'MRI and PET of one visit come from the same dataset pair',
    () => {
      expect(datasetPairs().length).toBeGreaterThanOrEqual(5);
      const mri = resultFilesFor('visitA', 'MRI', 'MRI (brain)')[0]!;
      const pet = resultFilesFor('visitA', 'PET', 'PET (brain)')[0]!;
      expect(mri.originalname).toBe(`simulated-mri-${pairFor('visitA')}`);
      expect(pet.originalname).toBe(`simulated-pet-${pairFor('visitA')}`);
      const check = validateUploads([mri], 'RADIOLOGY');
      expect(check.ok).toBe(true);
    },
  );
});
