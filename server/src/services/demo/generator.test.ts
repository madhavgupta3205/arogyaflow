import { describe, expect, it } from 'vitest';
import { DEFAULT_DEMO_CONFIG } from './config.js';
import { generateArrival, randomAge, templatePool, type ReturningCandidate } from './generator.js';
import { seededRng } from './rng.js';

const N = 10_000;

function draw(config = DEFAULT_DEMO_CONFIG, seed = 7) {
  const rng = seededRng(seed);
  return Array.from({ length: N }, () => generateArrival(rng, config));
}
const share = (n: number) => (n / N) * 100;

describe('generateArrival (§19.2 mixes, §19.3 patients)', () => {
  it('dept mix 50/25/25 within ±2 points', () => {
    const a = draw();
    expect(share(a.filter((x) => x.deptCode === 'M').length)).toBeCloseTo(50, -0.7);
    for (const [d, want] of [
      ['M', 50],
      ['O', 25],
      ['N', 25],
    ] as const) {
      expect(Math.abs(share(a.filter((x) => x.deptCode === d).length) - want)).toBeLessThan(2);
    }
  });

  it('red flag 3% and band mix 15/35/50 of the rest within ±2 points', () => {
    const a = draw();
    const rf = a.filter((x) => x.template.redFlag);
    expect(Math.abs(share(rf.length) - 3)).toBeLessThan(1);
    const rest = a.filter((x) => !x.template.redFlag);
    for (const [band, want] of [
      ['URGENT', 15],
      ['PRIORITY', 35],
      ['ROUTINE', 50],
    ] as const) {
      const got = (rest.filter((x) => x.template.band === band).length / rest.length) * 100;
      expect(Math.abs(got - want)).toBeLessThan(2);
    }
  });

  it('a 0% department is never drawn (kept free for live patients)', () => {
    const a = draw({ ...DEFAULT_DEMO_CONFIG, deptMix: { M: 0, O: 60, N: 40 }, redFlagPct: 10 });
    expect(a.some((x) => x.deptCode === 'M')).toBe(false);
    expect(a.some((x) => x.template.dept === 'M' && x.template.redFlag === false)).toBe(false);
  });

  it('templates match the drawn dept and band; red-flag pool falls back across depts', () => {
    for (const x of draw().slice(0, 500)) {
      if (!x.template.redFlag) {
        expect(x.template.dept).toBe(x.deptCode);
      }
    }
    expect(templatePool('M', 'URGENT', true).every((t) => t.redFlag && t.dept === 'M')).toBe(true);
  });

  it('patients: North Indian names, phone 9XXXXXXXXX, age inside the template range', () => {
    for (const x of draw().slice(0, 2000)) {
      expect(x.patient.phone).toMatch(/^9\d{9}$/);
      expect(x.patient.name).toMatch(/^[A-Z][a-z]+ [A-Z][a-z]+( [A-Z][a-z]+)?$/);
      expect(x.patient.age).toBeGreaterThanOrEqual(x.template.ages[0]);
      expect(x.patient.age).toBeLessThanOrEqual(x.template.ages[1]);
      expect(x.triageInput).toMatchObject({
        age: x.patient.age,
        freeText: x.template.text,
        chips: x.template.chips,
      });
      if (x.patient.name.endsWith(' Kaur')) expect(x.patient.gender).toBe('F');
    }
  });

  it('ages follow the adult mix (most between 31 and 45)', () => {
    const rng = seededRng(3);
    const ages = Array.from({ length: N }, () => randomAge(rng, [18, 75]));
    const mid = ages.filter((a) => a >= 31 && a <= 45).length / N;
    expect(mid).toBeGreaterThan(0.3);
    expect(mid).toBeLessThan(0.4);
  });

  it('about 15% of arrivals are earlier simulated patients (follow-up in the same dept)', () => {
    const back: ReturningCandidate[] = [
      { name: 'Asha Verma', age: 40, gender: 'F', phone: '9123456789', depts: ['M'] },
    ];
    const rng = seededRng(11);
    const a = Array.from({ length: N }, () => generateArrival(rng, DEFAULT_DEMO_CONFIG, back));
    const returning = a.filter((x) => x.returning);
    expect(share(returning.length)).toBeGreaterThan(10);
    expect(share(returning.length)).toBeLessThan(16);
    for (const x of returning) {
      expect(x.patient.phone).toBe('9123456789');
      expect(x.followUp).toBe(x.deptCode === 'M');
    }
  });

  it('same seed → same arrivals', () => {
    expect(draw(DEFAULT_DEMO_CONFIG, 5).slice(0, 20)).toEqual(
      draw(DEFAULT_DEMO_CONFIG, 5).slice(0, 20),
    );
  });
});
