import { add, clamp, cross, rotate, scale, sub, unrotate, type Quat, type Vec3 } from '../math';
import type { Water } from '../ocean/surface';
import { G } from '../ocean/spectrum';

export const WATER_DENSITY = 1025;

/** Rigid body with its position at the center of mass. Bow is −z, starboard +x, up +y. */
export class Body {
  position: Vec3 = [0, 0, 0];
  velocity: Vec3 = [0, 0, 0];
  orientation: Quat = [0, 0, 0, 1];
  /** World-space angular velocity, rad/s. */
  spin: Vec3 = [0, 0, 0];
  readonly mass: number;
  /** About the body's own axes: pitch, yaw, roll. */
  readonly inertia: Vec3;
  private force: Vec3 = [0, 0, 0];
  private torque: Vec3 = [0, 0, 0];

  /** `radii` are the radii of gyration about x, y and z. */
  constructor(mass: number, radii: Vec3) {
    this.mass = mass;
    this.inertia = [mass * radii[0] ** 2, mass * radii[1] ** 2, mass * radii[2] ** 2];
  }

  toWorld(local: Vec3): Vec3 {
    return add(this.position, rotate(this.orientation, local));
  }

  velocityAt(world: Vec3): Vec3 {
    return add(this.velocity, cross(this.spin, sub(world, this.position)));
  }

  push(force: Vec3, at?: Vec3): void {
    this.force = add(this.force, force);
    if (at) this.torque = add(this.torque, cross(sub(at, this.position), force));
  }

  /** Torque about the body's own axes. */
  twist(local: Vec3): void {
    this.torque = add(this.torque, rotate(this.orientation, local));
  }

  integrate(dt: number): void {
    this.velocity = add(this.velocity, scale(this.force, dt / this.mass));
    this.position = add(this.position, scale(this.velocity, dt));
    const w = unrotate(this.orientation, this.spin);
    const t = unrotate(this.orientation, this.torque);
    const [ix, iy, iz] = this.inertia;
    const gyro = cross(w, [w[0] * ix, w[1] * iy, w[2] * iz]);
    const next = rotate(this.orientation, [
      w[0] + ((t[0] - gyro[0]) / ix) * dt,
      w[1] + ((t[1] - gyro[1]) / iy) * dt,
      w[2] + ((t[2] - gyro[2]) / iz) * dt,
    ]);
    this.spin = next;
    const [qx, qy, qz, qw] = this.orientation;
    const h = dt / 2;
    const q: Quat = [
      qx + h * (next[0] * qw + next[1] * qz - next[2] * qy),
      qy + h * (next[1] * qw + next[2] * qx - next[0] * qz),
      qz + h * (next[2] * qw + next[0] * qy - next[1] * qx),
      qw - h * (next[0] * qx + next[1] * qy + next[2] * qz),
    ];
    const n = 1 / Math.hypot(...q);
    this.orientation = [q[0] * n, q[1] * n, q[2] * n, q[3] * n];
    this.force = [0, 0, 0];
    this.torque = [0, 0, 0];
  }
}

/** A vertical column of hull. `at` is its bottom, relative to the center of mass. */
export interface Probe {
  at: Vec3;
  area: number;
  /** From the bottom to the deck. */
  height: number;
}

export interface ProbeState {
  /** Depth of the bottom below the surface, 0 when out of the water. */
  depth: number;
  water: number;
  /** How fast the hull is driven into the surface here, m/s. */
  impact: number;
}

/** Archimedes' principle at several points: each column is pushed up by the weight of the water it displaces. */
export class Buoyancy {
  readonly states: ProbeState[];
  /** 1 when the columns displace exactly the vessel's weight. */
  load = 0;
  private readonly probes: readonly Probe[];
  private readonly damping: number;
  private readonly slopeBase: number;
  private readonly rise: Float64Array;
  private settled = false;

  /** `ratio` is the damping ratio of heave, and `slopeBase` the distance over which the wave slope is taken. */
  constructor(probes: readonly Probe[], mass: number, ratio: number, slopeBase: number) {
    this.probes = probes;
    this.slopeBase = slopeBase;
    const area = probes.reduce((a, p) => a + p.area, 0);
    this.damping = (2 * ratio * Math.sqrt(WATER_DENSITY * G * area * mass)) / area;
    this.states = probes.map(() => ({ depth: 0, water: 0, impact: 0 }));
    this.rise = new Float64Array(probes.length);
  }

  /** Call once for each new moment of the sea, before its substeps. */
  begin(body: Body, water: Water, dt: number): void {
    this.probes.forEach((probe, i) => {
      const p = body.toWorld(probe.at);
      const h = water.height(p[0], p[2]);
      this.rise[i] = this.settled ? clamp((h - this.states[i]!.water) / dt, -20, 20) : 0;
      this.states[i]!.water = h;
    });
    this.settled = true;
  }

  apply(body: Body, water: Water): void {
    const mast = rotate(body.orientation, [0, 1, 0]);
    let lift = 0;
    this.probes.forEach((probe, i) => {
      const p = body.toWorld(probe.at);
      const h = water.height(p[0], p[2]);
      const depth = clamp(h - p[1], 0, probe.height);
      const state = this.states[i]!;
      const sink = this.rise[i]! - body.velocityAt(p)[1];
      state.depth = depth;
      state.impact = depth > 0 && depth < probe.height ? Math.max(0, sink) : 0;
      if (depth === 0) return;
      const up = WATER_DENSITY * G * probe.area * depth;
      lift += up;
      // Pressure acts along the surface normal, which is what lets a hull surf down a wave.
      const e = this.slopeBase;
      const sx = clamp((water.height(p[0] + e, p[2]) - h) / e, -0.6, 0.6);
      const sz = clamp((water.height(p[0], p[2] + e) - h) / e, -0.6, 0.6);
      const wet = Math.min(1, depth / (0.3 * probe.height));
      const drag = this.damping * probe.area * wet * sink;
      // The center of the wet part of the column, which leans with the hull.
      const center = add(p, scale(mast, depth / 2));
      body.push([-sx * up, up + drag, -sz * up], center);
    });
    this.load = lift / (body.mass * G);
  }

  /** Forget the last surface, after the vessel was moved by hand. */
  reset(): void {
    this.settled = false;
  }
}
