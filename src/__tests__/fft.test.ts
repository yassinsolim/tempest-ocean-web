import { describe, expect, test } from 'vitest';
import { Fft } from '../ocean/fft';
import { mulberry32 } from '../ocean/field';

function noise(count: number, seed: number): { re: Float64Array; im: Float64Array } {
  const random = mulberry32(seed);
  return {
    re: Float64Array.from({ length: count }, () => random() * 2 - 1),
    im: Float64Array.from({ length: count }, () => random() * 2 - 1),
  };
}

/** The definition, summed term by term. */
function naive(re: Float64Array, im: Float64Array, n: number, rows: number, sign: number): { re: Float64Array; im: Float64Array } {
  const out = { re: new Float64Array(n * rows), im: new Float64Array(n * rows) };
  for (let ky = 0; ky < rows; ky++) {
    for (let kx = 0; kx < n; kx++) {
      for (let y = 0; y < rows; y++) {
        for (let x = 0; x < n; x++) {
          const a = sign * 2 * Math.PI * ((kx * x) / n + (ky * y) / rows);
          const i = y * n + x;
          const o = ky * n + kx;
          out.re[o]! += re[i]! * Math.cos(a) - im[i]! * Math.sin(a);
          out.im[o]! += re[i]! * Math.sin(a) + im[i]! * Math.cos(a);
        }
      }
    }
  }
  return out;
}

const worst = (a: Float64Array, b: Float64Array): number => a.reduce((m, v, i) => Math.max(m, Math.abs(v - b[i]!)), 0);

describe('FFT', () => {
  test.each([2, 4, 8, 64, 256])('1D matches the naive DFT both ways, size %i', (n) => {
    for (const sign of [-1, 1] as const) {
      const { re, im } = noise(n, n);
      const want = naive(re, im, n, 1, sign);
      new Fft(n).transform(re, im, sign);
      expect(worst(re, want.re)).toBeLessThan(1e-10);
      expect(worst(im, want.im)).toBeLessThan(1e-10);
    }
  });

  test.each([4, 16, 32])('2D matches the naive DFT both ways, size %i', (n) => {
    for (const sign of [-1, 1] as const) {
      const { re, im } = noise(n * n, n);
      const want = naive(re, im, n, n, sign);
      new Fft(n).transform2d(re, im, sign);
      expect(worst(re, want.re)).toBeLessThan(1e-10);
      expect(worst(im, want.im)).toBeLessThan(1e-10);
    }
  });

  test('a forward then inverse 256×256 transform returns the input times N²', () => {
    const { re, im } = noise(65536, 3);
    const original = re.slice();
    const fft = new Fft(256);
    fft.transform2d(re, im, -1);
    fft.transform2d(re, im, 1);
    expect(worst(re.map((v) => v / 65536), original)).toBeLessThan(1e-12);
  });

  test('refuses sizes that are not powers of two', () => {
    expect(() => new Fft(96)).toThrow(/power of two/);
  });
});
