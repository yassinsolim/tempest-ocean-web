import { add, cross, dot, normalize, scale, sub, type Vec3 } from '../../math';

/** Position, normal, color, then roughness, glow and metal (or 2 for cloth). */
export const VERTEX_FLOATS = 12;

export interface Paint {
  color: Vec3;
  rough: number;
  glow?: number;
  metal?: number;
}

/** Collects flat-shaded triangles for a model. */
export class MeshBuilder {
  private readonly data: number[] = [];
  paint: Paint;

  constructor(paint: Paint) {
    this.paint = paint;
  }

  /** Vertices so far, to mark where a smooth part starts. */
  get mark(): number {
    return this.data.length / VERTEX_FLOATS;
  }

  /** `inside` is any point behind the face, so that the normal points away from it. */
  tri(a: Vec3, b: Vec3, c: Vec3, inside?: Vec3): this {
    let n = normalize(cross(sub(b, a), sub(c, a)));
    if (inside && dot(n, sub(a, inside)) < 0) n = scale(n, -1);
    const { color, rough, glow = 0, metal = 0 } = this.paint;
    for (const p of [a, b, c]) this.data.push(...p, ...n, ...color, rough, glow, metal);
    return this;
  }

  quad(a: Vec3, b: Vec3, c: Vec3, d: Vec3, inside?: Vec3): this {
    return this.tri(a, b, c, inside).tri(a, c, d, inside);
  }

  /** Skins a tube through rings with the same number of points. `paintSide` may recolor each face. */
  loft(rings: readonly Vec3[][], caps = true, paintSide?: (side: number, ring: number) => Paint): this {
    const middle = (ring: Vec3[]): Vec3 => scale(ring.reduce(add, [0, 0, 0]), 1 / ring.length);
    for (let r = 0; r + 1 < rings.length; r++) {
      const a = rings[r]!;
      const b = rings[r + 1]!;
      const inside = scale(add(middle(a), middle(b)), 0.5);
      for (let i = 0; i < a.length; i++) {
        const j = (i + 1) % a.length;
        if (paintSide) this.paint = paintSide(i, r);
        this.quad(a[i]!, a[j]!, b[j]!, b[i]!, inside);
      }
    }
    if (caps) {
      const ends = [[rings[0]!, rings[1]!], [rings.at(-1)!, rings.at(-2)!]] as const;
      for (const [ring, next] of ends) {
        const center = middle(ring);
        const inside = middle(next);
        for (let i = 0; i < ring.length; i++) this.tri(center, ring[i]!, ring[(i + 1) % ring.length]!, inside);
      }
    }
    return this;
  }

  /** A block whose top may be smaller than its foot: [x0, x1, z0, z1] at each height. */
  block(y0: number, foot: readonly [number, number, number, number], y1: number, top: readonly [number, number, number, number]): this {
    const ring = (y: number, [x0, x1, z0, z1]: readonly [number, number, number, number]): Vec3[] => [
      [x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1],
    ];
    return this.loft([ring(y0, foot), ring(y1, top)]);
  }

  box(center: Vec3, size: Vec3): this {
    const [x, y, z] = center;
    const [w, h, d] = [size[0] / 2, size[1] / 2, size[2] / 2];
    const sides = [x - w, x + w, z - d, z + d] as const;
    return this.block(y - h, sides, y + h, sides);
  }

  rod(a: Vec3, b: Vec3, radiusA: number, radiusB = radiusA, sides = 8): this {
    const axis = normalize(sub(b, a));
    const u = normalize(cross(axis, Math.abs(axis[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0]));
    const v = cross(axis, u);
    const ring = (center: Vec3, radius: number): Vec3[] =>
      Array.from({ length: sides }, (_, i) => {
        const t = (i * 2 * Math.PI) / sides;
        return add(center, add(scale(u, Math.cos(t) * radius), scale(v, Math.sin(t) * radius)));
      });
    const from = this.mark;
    this.loft([ring(a, radiusA), ring(b, radiusB)]);
    return this.smooth(from, 60);
  }

  /** Averages normals of faces that meet at less than this angle, from a mark on. */
  smooth(from: number, degrees: number): this {
    const limit = Math.cos((degrees * Math.PI) / 180);
    const { data } = this;
    const groups = new Map<string, number[]>();
    for (let v = from; v < this.mark; v++) {
      const o = v * VERTEX_FLOATS;
      const key = `${Math.round(data[o]! * 500)},${Math.round(data[o + 1]! * 500)},${Math.round(data[o + 2]! * 500)}`;
      const group = groups.get(key);
      if (group) group.push(o);
      else groups.set(key, [o]);
    }
    for (const group of groups.values()) {
      const normals = group.map((o): Vec3 => [data[o + 3]!, data[o + 4]!, data[o + 5]!]);
      group.forEach((o, i) => {
        const near = normals.filter((n) => dot(n, normals[i]!) >= limit);
        [data[o + 3], data[o + 4], data[o + 5]] = normalize(near.reduce(add, [0, 0, 0]));
      });
    }
    return this;
  }

  build(): Float32Array {
    return new Float32Array(this.data);
  }
}

/** Numbers between points of a list, for hull lines. */
export function curve(points: readonly (readonly [number, number])[], x: number): number {
  if (x <= points[0]![0]) return points[0]![1];
  for (let i = 1; i < points.length; i++) {
    const [x0, y0] = points[i - 1]!;
    const [x1, y1] = points[i]!;
    if (x <= x1) {
      const t = (x - x0) / (x1 - x0);
      return y0 + (y1 - y0) * t;
    }
  }
  return points.at(-1)![1];
}
