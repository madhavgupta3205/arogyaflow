// PRD §19.2 auto-technician files: dataset MRI/PET pairs (so real fusion runs, §24
// "Fusion demo images"), and small generated files for the other tests.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { crc32, deflateSync } from 'node:zlib';
import type { UploadCandidate } from '../tests/files.js';
import { hashUnit } from './rng.js';

const DEFAULT_DIR = path.resolve(import.meta.dirname, '../../../../datasets/fusion');
let datasetDir = process.env.DEMO_DATASET_DIR ?? DEFAULT_DIR;
let pairsCache: string[] | null = null;

/** Tests only: point at another dataset folder (MRI/ and PET/ with the same names). */
export function setDatasetDir(dir: string): string {
  const prev = datasetDir;
  datasetDir = dir;
  pairsCache = null;
  return prev;
}

/** Image names present in both MRI/ and PET/ (AANLIB pairs, e.g. 25015.png). */
export function datasetPairs(): string[] {
  if (pairsCache) return pairsCache;
  const mri = path.join(datasetDir, 'MRI');
  const pet = path.join(datasetDir, 'PET');
  if (!existsSync(mri) || !existsSync(pet)) return (pairsCache = []);
  const petNames = new Set(readdirSync(pet));
  pairsCache = readdirSync(mri)
    .filter((f) => /\.(png|jpe?g)$/i.test(f) && petNames.has(f))
    .sort();
  return pairsCache;
}

/** One pair per visit, so its MRI and PET always match. */
export function pairFor(visitId: string): string | null {
  const pairs = datasetPairs();
  if (pairs.length === 0) return null;
  return pairs[Math.floor(hashUnit(`${visitId}:pair`) * pairs.length)]!;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

/** A plain grey 128×128 PNG standing in for an X-ray or CT image. */
export function placeholderPng(grey = 0x50, side = 128): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(side, 0);
  ihdr.writeUInt32BE(side, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 0; // greyscale
  const raw = Buffer.alloc(side * (side + 1), grey);
  for (let y = 0; y < side; y++) raw[y * (side + 1)] = 0; // filter byte per row
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', deflateSync(raw)),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

/** A one-page PDF with a single line of text (a simulated lab report). */
export function placeholderPdf(line: string): Buffer {
  const text = line.replace(/[()\\]/g, '');
  const stream = `BT /F1 14 Tf 72 720 Td (${text}) Tj ET`;
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let out = '%PDF-1.4\n';
  const offsets: number[] = [];
  objs.forEach((o, i) => {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) out += `${String(off).padStart(10, '0')} 00000 n \n`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

const asUpload = (buffer: Buffer, originalname: string): UploadCandidate => ({
  buffer,
  originalname,
  size: buffer.length,
});

/** The result file(s) the auto-technician uploads for one order. */
export function resultFilesFor(
  visitId: string,
  testKey: string,
  testName: string,
): UploadCandidate[] {
  if (testKey === 'MRI' || testKey === 'PET') {
    const pair = pairFor(visitId);
    if (pair) {
      const buf = readFileSync(path.join(datasetDir, testKey, pair));
      return [asUpload(buf, `simulated-${testKey.toLowerCase()}-${pair}`)];
    }
  }
  if (testKey === 'XRAY' || testKey === 'CT' || testKey === 'MRI' || testKey === 'PET') {
    return [asUpload(placeholderPng(), `simulated-${testKey.toLowerCase()}.png`)];
  }
  return [
    asUpload(
      placeholderPdf(`Simulated report: ${testName}. Values within normal limits.`),
      `simulated-${testKey.toLowerCase()}.pdf`,
    ),
  ];
}
