import { mulberry32 } from '../ocean/field';

const SOUND_SPEED = 340;

export interface Strike {
  /** Position of the foot of the bolt relative to the viewer, m. */
  x: number;
  z: number;
  distance: number;
  /** Bolt corners (x, y, z) relative to the viewer. Each segment is a pair of points. */
  segments: Float32Array;
}

/** Splits a line at its middle again and again, moving each new point sideways. Branches end in the air. */
function bolt(x: number, z: number, random: () => number): Float32Array {
  const out: number[] = [];
  const grow = (a: number[], b: number[], jitter: number, depth: number, branch: boolean): void => {
    if (depth === 0) {
      out.push(...a, ...b);
      return;
    }
    const m = a.map((v, i) => (v + b[i]!) / 2 + (random() - 0.5) * jitter * (i === 1 ? 0.3 : 1));
    grow(a, m, jitter / 2, depth - 1, branch);
    grow(m, b, jitter / 2, depth - 1, branch);
    if (!branch && depth >= 3 && random() < 0.6) {
      const end = [m[0]! + (random() - 0.5) * 900, m[1]! - 200 - random() * 350, m[2]! + (random() - 0.5) * 900];
      grow(m, end, jitter / 2, depth - 2, true);
    }
  };
  grow([x + (random() - 0.5) * 900, 1500, z + (random() - 0.5) * 900], [x, 0, z], 520, 6, false);
  return new Float32Array(out);
}

/** Times strikes, their flicker and the thunder that follows. */
export class Lightning {
  /** Brightness of the sky flash, 0 to 1. */
  flash = 0;
  strike: Strike | null = null;
  private age = Infinity;
  private wait = 1.5;
  private readonly random: () => number;
  private readonly thunder: { at: number; distance: number }[] = [];
  private clock = 0;

  constructor(seed = 11) {
    this.random = mulberry32(seed);
  }

  /** `viewBearing` is where the viewer looks. Most strikes land in view. Returns distances of thunder now due. */
  step(dt: number, active: boolean, viewBearing: number): number[] {
    this.clock += dt;
    this.age += dt;
    if (active) {
      this.wait -= dt;
      if (this.wait <= 0) this.fire(viewBearing);
    }
    // Two return strokes. Flashes never repeat faster than three a second, which is the limit for photosensitive viewers.
    const stroke = (at: number, size: number): number =>
      this.age < at ? 0 : size * Math.min(1, (this.age - at) / 0.03) * Math.exp(-(this.age - at) / 0.16);
    this.flash = this.strike ? Math.min(1, Math.max(stroke(0, 1), stroke(0.42, 0.7))) : 0;
    if (this.age > 2) this.strike = null;
    const due = this.thunder.filter((t) => t.at <= this.clock).map((t) => t.distance);
    for (let i = this.thunder.length - 1; i >= 0; i--) if (this.thunder[i]!.at <= this.clock) this.thunder.splice(i, 1);
    return due;
  }

  private fire(viewBearing: number): void {
    const angle = viewBearing + (this.random() - 0.5) * 1.7;
    const distance = 1400 + this.random() * 3200;
    const x = Math.sin(angle) * distance;
    const z = -Math.cos(angle) * distance;
    this.strike = { x, z, distance, segments: bolt(x, z, this.random) };
    this.age = 0;
    this.wait = 3.5 + this.random() * 6;
    this.thunder.push({ at: this.clock + distance / SOUND_SPEED, distance });
  }
}
