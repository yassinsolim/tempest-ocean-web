import { describe, expect, test } from 'vitest';
import { Cascade, CASCADES, jacobian, patchLength, upperQuantile } from '../ocean/field';
import { dispersion, G, jonswap, peakPeriod, significantHeight, spectrum1d, spectrum2d, spreading } from '../ocean/spectrum';
import { Surface } from '../ocean/surface';
import { beaufortToKnots, KNOT, knotsToBeaufort } from '../weather/weather';

const windAt = (beaufort: number): number => beaufortToKnots(beaufort) * KNOT;
const sea = (beaufort: number) => ({ wind: windAt(beaufort), dirX: 0.6, dirZ: 0.8 });

function run(cascade: Cascade, steps: number, chop = 1.1, dt = 1 / 30) {
  const displacement = new Float32Array(4 * cascade.size ** 2);
  const surface = new Float32Array(4 * cascade.size ** 2);
  for (let i = 1; i <= steps; i++) cascade.step(i * dt, dt, chop, displacement, surface);
  return { displacement, surface };
}

describe('wave spectrum', () => {
  test('deep-water dispersion ω = √(g·k)', () => {
    for (const k of [0.001, 0.02, 0.5, 3, 20]) expect(dispersion(k) ** 2).toBeCloseTo(G * k, 10);
    // Longer waves travel faster: phase speed is √(g/k).
    expect(dispersion(0.01) / 0.01).toBeCloseTo(Math.sqrt(G / 0.01), 10);
  });

  test('wave height and peak period rise with every Beaufort force', () => {
    const heights = Array.from({ length: 12 }, (_, i) => significantHeight(windAt(i + 1)));
    for (let i = 1; i < heights.length; i++) expect(heights[i]!).toBeGreaterThan(heights[i - 1]!);
    expect(heights[0]!).toBeLessThan(0.5);
    // The Beaufort table gives about 2 m at force 5, 7 m at force 9 and 14 m or more at force 12.
    expect(heights[4]!).toBeGreaterThan(1.5);
    expect(heights[4]!).toBeLessThan(3);
    expect(heights[8]!).toBeGreaterThan(5.5);
    expect(heights[11]!).toBeGreaterThan(11);
    expect(peakPeriod(windAt(12))).toBeGreaterThan(peakPeriod(windAt(9)));
    expect(peakPeriod(windAt(12))).toBeLessThan(18);
  });

  test('JONSWAP energy at every frequency above the peak grows with wind', () => {
    for (const omega of [0.8, 1.2, 2]) {
      const s = [7, 9, 11, 12].map((b) => jonswap(omega, windAt(b)));
      for (let i = 1; i < s.length; i++) expect(s[i]!).toBeGreaterThan(s[i - 1]!);
    }
    expect(jonswap(1, 0)).toBe(0);
  });

  test('directional spreading integrates to 1', () => {
    for (const s of [0.8, 2, 9.77, 18]) {
      let sum = 0;
      for (let i = 0; i < 2000; i++) sum += spreading(Math.cos((i * 2 * Math.PI) / 2000), s) * ((2 * Math.PI) / 2000);
      expect(sum).toBeCloseTo(1, 2);
    }
  });

  test('the wave-vector spectrum holds the same energy as the frequency spectrum', () => {
    const wind = windAt(8);
    let m0 = 0;
    for (let i = 0; i < 1500; i++) {
      const omega = 0.15 * Math.exp((i + 0.5) * 0.0025);
      m0 += spectrum1d(omega, wind) * omega * 0.0025;
    }
    let plane = 0;
    const [from, to] = [0.15 ** 2 / G, (0.15 * Math.exp(3.75)) ** 2 / G];
    const step = Math.log(to / from) / 600;
    for (let i = 0; i < 600; i++) {
      const k = from * Math.exp((i + 0.5) * step);
      for (let a = 0; a < 90; a++) {
        const t = (a * 2 * Math.PI) / 90;
        plane += spectrum2d(k * Math.cos(t), k * Math.sin(t), sea(8)) * k * k * step * ((2 * Math.PI) / 90);
      }
    }
    expect(plane / m0).toBeCloseTo(1, 2);
  });
});

describe('wave field', () => {
  test.each([1, 5, 9, 12])('the surface has the wave height the spectrum promises, Beaufort %i', (b) => {
    let variance = 0;
    let reported = 0;
    for (let i = 0; i < CASCADES; i++) {
      const cascade = new Cascade(128, i);
      cascade.setSea(sea(b));
      const { displacement } = run(cascade, 1);
      let sum = 0;
      for (let p = 1; p < displacement.length; p += 4) sum += displacement[p]! ** 2;
      variance += sum / cascade.size ** 2;
      reported += cascade.variance;
    }
    const hs = 4 * Math.sqrt(variance);
    expect(hs / significantHeight(windAt(b))).toBeGreaterThan(0.85);
    expect(hs / significantHeight(windAt(b))).toBeLessThan(1.15);
    expect(4 * Math.sqrt(reported) / hs).toBeGreaterThan(0.85);
    expect(4 * Math.sqrt(reported) / hs).toBeLessThan(1.15);
  });

  test('slopes and folding agree with finite differences of the displacement', () => {
    const cascade = new Cascade(128, 1);
    cascade.setSea(sea(4));
    const { displacement: d, surface } = run(cascade, 1, 0.5);
    const n = cascade.size;
    const h = patchLength(1) / n;
    const at = (x: number, z: number, c: number): number => d[4 * (((z + n) % n) * n + ((x + n) % n)) + c]!;
    // Eighth-order central differences, because the shortest waves span only a few cells.
    const weights = [4 / 5, -1 / 5, 4 / 105, -1 / 280];
    const slope = (x: number, z: number, c: number, dx: number, dz: number): number =>
      weights.reduce((s, w, i) => s + w * (at(x + dx * (i + 1), z + dz * (i + 1), c) - at(x - dx * (i + 1), z - dz * (i + 1), c)), 0) / h;
    let error = 0;
    let size = 0;
    for (let z = 0; z < n; z += 3) {
      for (let x = 0; x < n; x += 3) {
        const j = jacobian(slope(x, z, 0, 1, 0), slope(x, z, 2, 0, 1), slope(x, z, 0, 0, 1));
        const sx = slope(x, z, 1, 1, 0) / Math.max(0.3, 1 + slope(x, z, 0, 1, 0));
        const o = 4 * (z * n + x);
        error += (surface[o + 2]! - j) ** 2 + (surface[o]! - sx) ** 2;
        size += (surface[o + 2]! - 1) ** 2 + surface[o]! ** 2;
      }
    }
    expect(Math.sqrt(error / size)).toBeLessThan(0.1);
  });

  test('crests are sharper than troughs', () => {
    const cascade = new Cascade(128, 0);
    cascade.setSea(sea(12));
    const { displacement, surface } = run(cascade, 1);
    let crest = 0;
    let trough = 0;
    for (let o = 0; o < surface.length; o += 4) {
      if (displacement[o + 1]! > 4) crest += surface[o + 2]! - 1;
      if (displacement[o + 1]! < -4) trough += surface[o + 2]! - 1;
    }
    expect(crest).toBeLessThan(0);
    expect(trough).toBeGreaterThan(0);
  });

  test('waves travel downwind', () => {
    const cascade = new Cascade(128, 0);
    cascade.setSea({ wind: windAt(10), dirX: 1, dirZ: 0 });
    const a = run(cascade, 1).displacement;
    const b = new Float32Array(a.length);
    cascade.step(1, 0.5, 1.1, b, new Float32Array(a.length));
    const overlap = (shift: number): number => {
      let s = 0;
      for (let z = 0; z < 128; z++) for (let x = 0; x < 128; x++) s += a[4 * (z * 128 + x) + 1]! * b[4 * (z * 128 + ((x + shift + 128) % 128)) + 1]!;
      return s;
    };
    expect(overlap(1)).toBeGreaterThan(overlap(-1));
  });

  test('foam stays between 0 and 1, and covers more sea in stronger wind', () => {
    const cover = [1, 5, 9, 12].map((b) => {
      const cascade = new Cascade(128, 1);
      cascade.setSea(sea(b));
      const { displacement, surface } = run(cascade, 60, 1.2);
      let sum = 0;
      for (let o = 0; o < displacement.length; o += 4) {
        expect(displacement[o + 3]! >= 0 && displacement[o + 3]! <= 1).toBe(true);
        expect(Number.isFinite(surface[o + 2]!)).toBe(true);
        sum += displacement[o + 3]!;
      }
      return sum / cascade.size ** 2;
    });
    expect(cover[0]!).toBe(0);
    expect(cover[1]!).toBeGreaterThan(0);
    expect(cover[2]!).toBeGreaterThan(cover[1]!);
    expect(cover[3]!).toBeGreaterThan(cover[2]!);
  });

  test('the Jacobian is 1 when still and drops below 0 when folded', () => {
    expect(jacobian(0, 0, 0)).toBe(1);
    expect(jacobian(-1.2, 0.1, 0)).toBeLessThan(0);
    expect(jacobian(-0.5, -0.5, 0.6)).toBeLessThan(0);
  });

  test('normal quantiles', () => {
    expect(upperQuantile(0.5)).toBeCloseTo(0, 2);
    expect(upperQuantile(0.02275)).toBeCloseTo(2, 2);
  });

  test('looking up the height finds the displaced point', () => {
    const cascade = new Cascade(128, 0);
    cascade.setSea(sea(11));
    const { displacement } = run(cascade, 1);
    const water = new Surface([{ size: 128, length: cascade.length, displacement }]);
    for (const [x, z] of [[3, 5], [64, 90], [127, 127]] as const) {
      const o = 4 * (z * 128 + x);
      const h = cascade.length / 128;
      const found = water.height(x * h + displacement[o]!, z * h + displacement[o + 2]!);
      expect(Math.abs(found - displacement[o + 1]!)).toBeLessThan(0.1);
      // The patch repeats without a seam.
      expect(water.height(x * h + cascade.length, z * h - cascade.length)).toBeCloseTo(water.height(x * h, z * h), 4);
    }
  });
});

test('the Beaufort scale converts both ways', () => {
  for (let b = 0; b <= 12; b++) expect(knotsToBeaufort(beaufortToKnots(b))).toBeCloseTo(b, 8);
  expect(beaufortToKnots(5)).toBeCloseTo(18.2, 1);
  expect(knotsToBeaufort(70)).toBe(12);
});
