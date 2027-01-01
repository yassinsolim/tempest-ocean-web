import { add, approach, clamp, headingQuat, normalize, rotate, scale, type Vec3 } from '../math';
import { G } from '../ocean/spectrum';
import type { Water } from '../ocean/surface';
import { KNOT } from '../weather/weather';
import { Body, Buoyancy, type Probe } from './body';

/** Each from −1 to 1. */
export interface Controls {
  /** Forward and back. */
  drive: number;
  /** Starboard is positive. */
  steer: number;
  /** Up and down, for the helicopter. */
  climb: number;
}

export interface Telemetry {
  knots: number;
  /** Bow up is positive, degrees. */
  pitch: number;
  /** Starboard down is positive, degrees. */
  roll: number;
  /** Height of the waterline mark above the mean sea level, m. */
  heave: number;
  /** Compass heading, degrees. */
  heading: number;
}

export type VesselId = 'destroyer' | 'yacht' | 'helicopter';

const SUBSTEP = 1 / 120;
const DEG = 180 / Math.PI;

export interface HullShape {
  mass: number;
  radii: Vec3;
  /** Height of the center of mass above the design waterline. */
  centerHeight: number;
  /** Columns relative to a point on the design waterline amidships. */
  probes: readonly Probe[];
  dampingRatio: number;
  slopeBase: number;
}

export abstract class Vessel {
  abstract readonly id: VesselId;
  abstract readonly name: string;
  abstract readonly length: number;
  abstract readonly beam: number;
  readonly body: Body;
  readonly buoyancy: Buoyancy;
  /** Engine order from −0.35 to 1. */
  throttle = 0;
  /** −1 to 1, starboard positive. */
  rudder = 0;
  protected readonly centerHeight: number;

  constructor(shape: HullShape) {
    this.body = new Body(shape.mass, shape.radii);
    this.centerHeight = shape.centerHeight;
    this.buoyancy = new Buoyancy(
      shape.probes.map((p) => ({ ...p, at: add(p.at, [0, -shape.centerHeight, 0]) })),
      shape.mass,
      shape.dampingRatio,
      shape.slopeBase,
    );
  }

  /** Forces other than weight and buoyancy. */
  protected abstract act(dt: number, controls: Controls, wind: Vec3, water: Water): void;

  step(dt: number, water: Water, controls: Controls, wind: Vec3): void {
    const count = Math.max(1, Math.ceil(dt / SUBSTEP - 1e-9));
    const h = dt / count;
    this.buoyancy.begin(this.body, water, dt);
    for (let i = 0; i < count; i++) {
      this.body.push([0, -this.body.mass * G, 0]);
      this.buoyancy.apply(this.body, water);
      this.act(h, controls, wind, water);
      this.body.integrate(h);
    }
  }

  /** Puts the vessel level on the water, at rest. */
  place(x: number, z: number, heading: number, water: Water): void {
    this.body.position = [x, water.height(x, z) + this.centerHeight, z];
    this.body.orientation = headingQuat(heading);
    this.body.velocity = [0, 0, 0];
    this.body.spin = [0, 0, 0];
    this.throttle = 0;
    this.rudder = 0;
    this.buoyancy.reset();
  }

  /** World position of the waterline mark amidships, where the model has its origin. */
  get origin(): Vec3 {
    return this.body.toWorld([0, -this.centerHeight, 0]);
  }

  /** World position of a point given relative to that mark. */
  at(local: Vec3): Vec3 {
    return this.body.toWorld([local[0], local[1] - this.centerHeight, local[2]]);
  }

  get forward(): Vec3 {
    return rotate(this.body.orientation, [0, 0, -1]);
  }

  /** Compass heading in radians. */
  get heading(): number {
    const f = this.forward;
    return Math.atan2(f[0], -f[2]);
  }

  /** Speed through the water along the bow, m/s. */
  get speed(): number {
    const [f] = this.axes();
    return f[0] * this.body.velocity[0] + f[2] * this.body.velocity[2];
  }

  telemetry(): Telemetry {
    const right = rotate(this.body.orientation, [1, 0, 0]);
    return {
      knots: Math.hypot(this.body.velocity[0], this.body.velocity[2]) / KNOT,
      pitch: Math.asin(clamp(this.forward[1], -1, 1)) * DEG,
      roll: -Math.asin(clamp(right[1], -1, 1)) * DEG,
      heave: this.origin[1],
      heading: (this.heading * DEG + 360) % 360,
    };
  }

  /** Level unit vectors toward the bow and to starboard. */
  protected axes(): [Vec3, Vec3] {
    const f = this.forward;
    const forward = normalize([f[0], 0, f[2]]);
    return [forward, [-forward[2], 0, forward[0]]];
  }

  /** The throttle stays where it is put. The rudder returns to the middle. */
  protected steerShip(dt: number, controls: Controls): void {
    this.throttle = clamp(this.throttle + controls.drive * 0.45 * dt, -0.35, 1);
    if (controls.drive === 0 && Math.abs(this.throttle) < 0.03) this.throttle = 0;
    this.rudder += (clamp(controls.steer, -1, 1) - this.rudder) * approach(2.5, dt);
  }

  /** Hull drag and rudder. Rates are per unit mass or inertia, so they read as accelerations. */
  protected swim(hull: {
    dragLinear: number; dragSquare: number; slip: number; slipDepth: number;
    turn: number; yawDamping: number; rollDamping: number; pitchDamping: number;
  }): void {
    const { body } = this;
    const wet = clamp(this.buoyancy.load, 0, 1);
    const [forward, right] = this.axes();
    const u = body.velocity[0] * forward[0] + body.velocity[2] * forward[2];
    const v = body.velocity[0] * right[0] + body.velocity[2] * right[2];
    body.push(scale(forward, -body.mass * wet * (hull.dragLinear * u + hull.dragSquare * u * Math.abs(u))));
    // Sideways drag acts on the keel, below the center of mass, so a turning hull leans.
    body.push(scale(right, -body.mass * wet * hull.slip * v), this.at([0, -hull.slipDepth, 0]));
    const local = rotate([-body.orientation[0], -body.orientation[1], -body.orientation[2], body.orientation[3]], body.spin);
    body.twist([
      -body.inertia[0] * hull.pitchDamping * wet * local[0],
      -body.inertia[1] * wet * (hull.yawDamping * local[1] + hull.turn * this.rudder * u),
      -body.inertia[2] * hull.rollDamping * wet * local[2],
    ]);
  }
}
