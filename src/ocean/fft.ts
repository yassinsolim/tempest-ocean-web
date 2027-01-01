/** Radix-2 Cooley-Tukey FFT on split real/imaginary arrays. Transforms are not normalized. */
export class Fft {
  readonly size: number;
  private readonly cos: Float64Array;
  private readonly sin: Float64Array;
  private readonly reversed: Uint32Array;

  constructor(size: number) {
    if (size < 2 || (size & (size - 1)) !== 0) throw new Error(`FFT size must be a power of two, got ${size}`);
    this.size = size;
    this.cos = new Float64Array(size / 2);
    this.sin = new Float64Array(size / 2);
    for (let i = 0; i < size / 2; i++) {
      this.cos[i] = Math.cos((2 * Math.PI * i) / size);
      this.sin[i] = Math.sin((2 * Math.PI * i) / size);
    }
    const bits = Math.log2(size);
    this.reversed = new Uint32Array(size);
    for (let i = 0; i < size; i++) {
      let r = 0;
      for (let b = 0; b < bits; b++) if (i & (1 << b)) r |= 1 << (bits - 1 - b);
      this.reversed[i] = r;
    }
  }

  /** In place. `sign` is the sign of the exponent: -1 forward, +1 inverse. `offset` selects a row. */
  transform(re: Float64Array, im: Float64Array, sign: 1 | -1, offset = 0): void {
    const { size, cos, sin, reversed } = this;
    for (let i = 0; i < size; i++) {
      const j = reversed[i]!;
      if (j > i) {
        const a = offset + i;
        const b = offset + j;
        const r = re[a]!;
        const m = im[a]!;
        re[a] = re[b]!;
        im[a] = im[b]!;
        re[b] = r;
        im[b] = m;
      }
    }
    // The first stage has unit twiddles only.
    for (let a = offset; a < offset + size; a += 2) {
      const r = re[a + 1]!;
      const m = im[a + 1]!;
      re[a + 1] = re[a]! - r;
      im[a + 1] = im[a]! - m;
      re[a] = re[a]! + r;
      im[a] = im[a]! + m;
    }
    for (let half = 2; half < size; half *= 2) {
      const stride = size / (2 * half);
      for (let j = 0; j < half; j++) {
        const wr = cos[j * stride]!;
        const wi = sign * sin[j * stride]!;
        for (let a = offset + j; a < offset + size; a += 2 * half) {
          const b = a + half;
          const br = re[b]!;
          const bi = im[b]!;
          const r = br * wr - bi * wi;
          const m = br * wi + bi * wr;
          re[b] = re[a]! - r;
          im[b] = im[a]! - m;
          re[a] = re[a]! + r;
          im[a] = im[a]! + m;
        }
      }
    }
  }

  /** Square 2D transform in place, row-major. Columns are done as rows of the transpose to stay in cache. */
  transform2d(re: Float64Array, im: Float64Array, sign: 1 | -1): void {
    this.transform2dTransposed(re, im, sign);
    transpose(re, this.size);
    transpose(im, this.size);
  }

  /** As `transform2d`, but leaves the result transposed, which saves a pass when the input was built that way. */
  transform2dTransposed(re: Float64Array, im: Float64Array, sign: 1 | -1): void {
    const { size } = this;
    for (let row = 0; row < size; row++) this.transform(re, im, sign, row * size);
    transpose(re, size);
    transpose(im, size);
    for (let row = 0; row < size; row++) this.transform(re, im, sign, row * size);
  }
}

function transpose(a: Float64Array, size: number): void {
  const block = 16;
  for (let by = 0; by < size; by += block) {
    for (let bx = by; bx < size; bx += block) {
      const yEnd = Math.min(by + block, size);
      const xEnd = Math.min(bx + block, size);
      for (let y = by; y < yEnd; y++) {
        for (let x = bx === by ? y + 1 : bx; x < xEnd; x++) {
          const i = y * size + x;
          const j = x * size + y;
          const t = a[i]!;
          a[i] = a[j]!;
          a[j] = t;
        }
      }
    }
  }
}
