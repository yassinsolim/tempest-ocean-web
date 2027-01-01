/** Anything a hull can float on. */
export interface Water {
  height(x: number, z: number): number;
}

export interface Patch {
  size: number;
  length: number;
  displacement: Float32Array;
}

/** Reads the surface from the same arrays that are drawn. */
export class Surface implements Water {
  patches: readonly Patch[];
  private dx = 0;
  private dy = 0;
  private dz = 0;
  private foam = 0;

  constructor(patches: readonly Patch[]) {
    this.patches = patches;
  }

  /** The grid stores where each point of still water has moved to, so look for the one that ended up here. */
  height(x: number, z: number): number {
    let px = x;
    let pz = z;
    for (let i = 0; i < 4; i++) {
      this.sample(px, pz);
      px = x - this.dx;
      pz = z - this.dz;
    }
    this.sample(px, pz);
    return this.dy;
  }

  /** Foam at the point that `height` last found. */
  get lastFoam(): number {
    return this.foam;
  }

  private sample(x: number, z: number): void {
    this.dx = this.dy = this.dz = this.foam = 0;
    for (const { size, length, displacement: d } of this.patches) {
      const mask = size - 1;
      const u = (x / length) * size;
      const v = (z / length) * size;
      const iu = Math.floor(u);
      const iv = Math.floor(v);
      const fu = u - iu;
      const fv = v - iv;
      const x0 = iu & mask;
      const x1 = (iu + 1) & mask;
      const z0 = (iv & mask) * size;
      const z1 = ((iv + 1) & mask) * size;
      const a = 4 * (z0 + x0);
      const b = 4 * (z0 + x1);
      const c = 4 * (z1 + x0);
      const e = 4 * (z1 + x1);
      const wa = (1 - fu) * (1 - fv);
      const wb = fu * (1 - fv);
      const wc = (1 - fu) * fv;
      const we = fu * fv;
      this.dx += wa * d[a]! + wb * d[b]! + wc * d[c]! + we * d[e]!;
      this.dy += wa * d[a + 1]! + wb * d[b + 1]! + wc * d[c + 1]! + we * d[e + 1]!;
      this.dz += wa * d[a + 2]! + wb * d[b + 2]! + wc * d[c + 2]! + we * d[e + 2]!;
      this.foam += wa * d[a + 3]! + wb * d[b + 3]! + wc * d[c + 3]! + we * d[e + 3]!;
    }
  }
}
