import { Fft } from './fft';
import { dispersion, spectrum2d, type Sea } from './spectrum';

/**
 * Three square patches of different size share the spectrum between them, each with its own band of wavelengths.
 * Their sizes have no common multiple nearby, so the sum does not visibly repeat.
 */
const LENGTHS = [1499, 211, 29] as const;
const SPLITS = [0, (6 * 2 * Math.PI) / 211, (6 * 2 * Math.PI) / 29, Infinity] as const;
/** Seconds for foam to fade to 1/e. */
const FOAM_LIFE = [4, 2.6, 0.8] as const;

export const CASCADES = LENGTHS.length;
export const patchLength = (cascade: number): number => LENGTHS[cascade]!;

/** How strongly waves pinch into crests by default. 1 is the Gerstner value. */
export const DEFAULT_CHOP = 1.1;

/** J = (1 + ∂Dx/∂x)(1 + ∂Dz/∂z) − (∂Dx/∂z)². Below 0 the surface has folded over itself. */
export const jacobian = (xx: number, zz: number, xz: number): number => (1 + xx) * (1 + zz) - xz * xz;

/** Share of the sea covered by whitecaps (Monahan and O'Muircheartaigh, 1980), capped for hurricanes. */
export const whitecapCover = (wind: number): number => Math.min(0.16, 3.84e-6 * wind ** 3.41);

/** How many standard deviations above the mean a normal value must lie to be in the top `share`. */
export function upperQuantile(share: number): number {
  const t = Math.sqrt(-2 * Math.log(Math.min(0.5, Math.max(1e-12, share))));
  return t - (2.30753 + 0.27061 * t) / (1 + 0.99229 * t + 0.04481 * t * t);
}

/** Repeatable random numbers in [0, 1). */
export function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** One patch of sea. `step` fills `displacement` (Dx, Dy, Dz, foam) and `surface` (slope x, slope z, J, slope²). */
export class Cascade {
  readonly size: number;
  readonly length: number;
  /** Variance of the surface height now, m². */
  variance = 0;

  private readonly foamLife: number;
  private readonly fft: Fft;
  // Only modes inside this cascade's band, as parallel arrays.
  private readonly cell: Uint32Array;
  private readonly mirror: Uint32Array;
  private readonly kx: Float64Array;
  private readonly kz: Float64Array;
  private readonly invK: Float64Array;
  private readonly omega: Float64Array;
  private readonly phaseRe: Float64Array;
  private readonly phaseIm: Float64Array;
  private readonly amplitude: Float64Array;
  private readonly target: Float64Array;
  private foamThreshold = -1;
  private foamRange = 1;
  private wind = 0;
  private fresh = true;

  private readonly re: Float64Array[];
  private readonly im: Float64Array[];
  private readonly foam: Float32Array;

  constructor(size: number, index: number) {
    this.size = size;
    this.length = patchLength(index);
    this.foamLife = FOAM_LIFE[index]!;
    this.fft = new Fft(size);
    const dk = (2 * Math.PI) / this.length;
    const random = mulberry32(0x7e3 + index);
    const cells: number[] = [];
    const slot = new Int32Array(size * size).fill(-1);
    for (let z = 0; z < size; z++) {
      for (let x = 0; x < size; x++) {
        const mx = x < size / 2 ? x : x - size;
        const mz = z < size / 2 ? z : z - size;
        // A Nyquist row has no mirror image, so its derivatives would not be real.
        if (mx === -size / 2 || mz === -size / 2) continue;
        const k = Math.hypot(mx, mz) * dk;
        if (k === 0 || k < SPLITS[index]! || k >= SPLITS[index + 1]!) continue;
        slot[z * size + x] = cells.length;
        cells.push(z * size + x);
      }
    }
    const count = cells.length;
    this.cell = new Uint32Array(count);
    this.mirror = new Uint32Array(count);
    this.kx = new Float64Array(count);
    this.kz = new Float64Array(count);
    this.invK = new Float64Array(count);
    this.omega = new Float64Array(count);
    this.phaseRe = new Float64Array(count);
    this.phaseIm = new Float64Array(count);
    this.amplitude = new Float64Array(count);
    this.target = new Float64Array(count);
    for (let i = 0; i < count; i++) {
      const c = cells[i]!;
      const x = c % size;
      const z = Math.floor(c / size);
      const kx = (x < size / 2 ? x : x - size) * dk;
      const kz = (z < size / 2 ? z : z - size) * dk;
      const k = Math.hypot(kx, kz);
      // Transposed, because transform2dTransposed transposes once more.
      this.cell[i] = x * size + z;
      this.mirror[i] = slot[((size - z) % size) * size + ((size - x) % size)]!;
      this.kx[i] = kx;
      this.kz[i] = kz;
      this.invK[i] = 1 / k;
      this.omega[i] = dispersion(k);
      const phase = 2 * Math.PI * random();
      this.phaseRe[i] = Math.cos(phase);
      this.phaseIm[i] = Math.sin(phase);
    }
    const plane = (): Float64Array => new Float64Array(size * size);
    this.re = [plane(), plane(), plane(), plane()];
    this.im = [plane(), plane(), plane(), plane()];
    this.foam = new Float32Array(size * size);
  }

  /** The sea grows or calms toward this state over the next steps. The first call applies at once. */
  setSea(sea: Sea): void {
    const dk = (2 * Math.PI) / this.length;
    let slopeVariance = 0;
    for (let i = 0; i < this.cell.length; i++) {
      // Half the energy, since the mode at −k adds the other half.
      const power = (spectrum2d(this.kx[i]!, this.kz[i]!, sea) * dk * dk) / 2;
      this.target[i] = Math.sqrt(power);
      slopeVariance += (2 * power) / (this.invK[i]! * this.invK[i]!);
    }
    // J varies about as much as the slope does, so this threshold folds the intended share of the surface.
    const deviation = DEFAULT_CHOP * Math.sqrt(slopeVariance);
    this.foamThreshold = 1 - upperQuantile(whitecapCover(sea.wind)) * deviation;
    this.foamRange = Math.max(1e-4, 0.5 * deviation);
    this.wind = sea.wind;
    if (this.fresh) this.amplitude.set(this.target);
    this.fresh = false;
  }

  step(time: number, dt: number, chop: number, displacement: Float32Array, surface: Float32Array): void {
    this.evolve(time, 1 - Math.exp(-dt / 1.6));
    for (let f = 0; f < 4; f++) this.fft.transform2dTransposed(this.re[f]!, this.im[f]!, 1);
    this.write(dt, chop, displacement, surface);
  }

  /** Fills four planes, each holding two real fields as the real and imaginary part of one transform. */
  private evolve(time: number, ease: number): void {
    const { cell, mirror, kx, kz, invK, omega, phaseRe, phaseIm, amplitude, target, re, im } = this;
    for (let f = 0; f < 4; f++) {
      re[f]!.fill(0);
      im[f]!.fill(0);
    }
    const [re0, re1, re2, re3] = re as [Float64Array, Float64Array, Float64Array, Float64Array];
    const [im0, im1, im2, im3] = im as [Float64Array, Float64Array, Float64Array, Float64Array];
    const count = cell.length;
    let energy = 0;
    for (let i = 0; i < count; i++) {
      const a = amplitude[i]! + (target[i]! - amplitude[i]!) * ease;
      amplitude[i] = a;
      energy += 2 * a * a;
    }
    this.variance = energy;
    for (let i = 0; i < count; i++) {
      const m = mirror[i]!;
      const ar = amplitude[i]! * phaseRe[i]!;
      const ai = amplitude[i]! * phaseIm[i]!;
      const br = amplitude[m]! * phaseRe[m]!;
      const bi = amplitude[m]! * phaseIm[m]!;
      const c = Math.cos(omega[i]! * time);
      const s = Math.sin(omega[i]! * time);
      // H(k) = h(k)·e^(−iωt) + conj(h(−k))·e^(iωt), so waves travel along +k and the height is real.
      const hr = (ar + br) * c + (ai + bi) * s;
      const hi = (ai - bi) * c - (ar - br) * s;
      const x = kx[i]!;
      const z = kz[i]!;
      const nx = x * invK[i]!;
      const nz = z * invK[i]!;
      const o = cell[i]!;
      // Dx + i·Dz, with D = i·(k/|k|)·H
      re0[o] = -nx * hi - nz * hr;
      im0[o] = nx * hr - nz * hi;
      // Dy + i·∂Dx/∂z
      const xz = -nx * z;
      re1[o] = hr - xz * hi;
      im1[o] = hi + xz * hr;
      // ∂Dx/∂x + i·∂Dz/∂z
      const xx = -nx * x;
      const zz = -nz * z;
      re2[o] = xx * hr - zz * hi;
      im2[o] = xx * hi + zz * hr;
      // ∂Dy/∂x + i·∂Dy/∂z
      re3[o] = -x * hi - z * hr;
      im3[o] = x * hr - z * hi;
    }
  }

  private write(dt: number, chop: number, displacement: Float32Array, surface: Float32Array): void {
    const { re, im, foam, foamThreshold, foamRange } = this;
    const fade = Math.exp(-dt / this.foamLife);
    const breaking = this.wind > 2.5;
    for (let i = 0; i < foam.length; i++) {
      const xx = chop * re[2]![i]!;
      const zz = chop * im[2]![i]!;
      const j = jacobian(xx, zz, chop * im[1]![i]!);
      const born = breaking ? Math.min(1, Math.max(0, (foamThreshold - j) / foamRange)) : 0;
      const f = Math.max(foam[i]! * fade, born);
      foam[i] = f;
      const o = 4 * i;
      displacement[o] = chop * re[0]![i]!;
      displacement[o + 1] = re[1]![i]!;
      displacement[o + 2] = chop * im[0]![i]!;
      displacement[o + 3] = f;
      // Crests are squeezed together, which steepens them.
      const sx = re[3]![i]! / Math.max(0.3, 1 + xx);
      const sz = im[3]![i]! / Math.max(0.3, 1 + zz);
      surface[o] = sx;
      surface[o + 1] = sz;
      surface[o + 2] = j;
      surface[o + 3] = sx * sx + sz * sz;
    }
  }
}
