import { clamp, scale, unrotate, type Vec3 } from '../math';
import { G } from '../ocean/spectrum';
import type { Water } from '../ocean/surface';
import { WATER_DENSITY, type Probe } from './body';
import { Vessel, type Controls } from './vessel';

/** Emergency floats beside the cabin, so a ditched helicopter stays on the surface. */
const PROBES: readonly Probe[] = [-3, 2.4].flatMap((z) =>
  [-1, 1].map((side) => ({ at: [side * 1.7, 0, z] as Vec3, area: 4.4, height: 1.2 })),
);

const CRUISE = 46;
const CLIMB = 9;
const TURN = 0.75;
/** The autopilot refuses to sink closer to the waves than this. */
const MIN_CLEARANCE = 7;

export class Helicopter extends Vessel {
  readonly id = 'helicopter';
  readonly name = 'Searchlight Helicopter';
  readonly length = 16;
  readonly beam = 3;
  /** Height above the water right below. */
  clearance = 30;
  private clock = 0;
  private hold = 30;

  constructor() {
    super({
      mass: WATER_DENSITY * 0.5 * 4.4 * 4,
      radii: [2.6, 2.8, 1.5],
      centerHeight: 1.6,
      probes: PROBES,
      dampingRatio: 0.5,
      slopeBase: 1.5,
    });
  }

  override place(x: number, z: number, heading: number, water: Water): void {
    super.place(x, z, heading, water);
    this.hold = 34;
    this.body.position[1] = Math.max(this.hold, this.body.position[1] + MIN_CLEARANCE + 8);
  }

  protected act(dt: number, controls: Controls, wind: Vec3, water: Water): void {
    const { body } = this;
    this.clock += dt;
    this.throttle = clamp(controls.drive, -0.4, 1);
    this.rudder = clamp(controls.steer, -1, 1);

    const [forward, right] = this.axes();
    const u = body.velocity[0] * forward[0] + body.velocity[2] * forward[2];
    const v = body.velocity[0] * right[0] + body.velocity[2] * right[2];

    // Hold height over the mean sea, and climb over any wave that comes too close, here or just ahead.
    const [x, y, z] = body.position;
    this.clearance = y - this.centerHeight - water.height(x, z);
    const ahead = water.height(x + body.velocity[0] * 1.5, z + body.velocity[2] * 1.5);
    this.hold = clamp(this.hold + controls.climb * CLIMB * dt, 2, 400);
    if (controls.climb !== 0) this.hold = clamp(this.hold, y - 12, y + 12);
    const floor = Math.max(y - this.clearance, ahead + this.centerHeight) + MIN_CLEARANCE;
    this.hold = Math.max(this.hold, Math.min(floor, this.hold + 12 * dt));
    const wantedRise = clamp((Math.max(this.hold, floor) - y) * 0.9, -CLIMB, CLIMB * 1.5);

    const up = body.toWorld([0, 1, 0]).map((c, i) => c - body.position[i]!) as Vec3;
    const collective = clamp(G + 2.2 * (wantedRise - body.velocity[1]), 0, 2.2 * G) / Math.max(0.6, up[1]);
    body.push(scale(up, body.mass * collective));

    // Gusts shake the airframe and wind carries it, but the autopilot holds most of its drift.
    const gust = 0.5 * Math.sin(this.clock * 1.3) + 0.3 * Math.sin(this.clock * 2.9 + 1) + 0.2 * Math.sin(this.clock * 5.3);
    const push = 0.02 * gust;
    body.push([wind[0] * push * body.mass, wind[1] * push * body.mass, wind[2] * push * body.mass]);
    body.push(scale(forward, -0.028 * body.mass * u));
    body.push(scale(right, -0.25 * body.mass * v));

    // Lean into the wanted speed. Turns bank like a coordinated turn.
    const turnRate = this.rudder * TURN;
    const pitch = clamp((this.throttle * CRUISE - u) * -0.022, -0.34, 0.3);
    const roll = clamp((turnRate * u) / G, -0.5, 0.5) - clamp(v * 0.02, -0.15, 0.15);
    const level = unrotate(body.orientation, [0, 1, 0]);
    const spin = unrotate(body.orientation, body.spin);
    // For small angles the body's view of "up" is (roll to starboard, 1, −nose up).
    const pitchNow = -Math.asin(clamp(level[2], -1, 1));
    const rollNow = -Math.asin(clamp(level[0], -1, 1));
    const gain = 9;
    const damp = 5;
    body.twist([
      body.inertia[0] * (gain * (pitch - pitchNow) - damp * spin[0] + gust * 0.012 * Math.hypot(...wind)),
      body.inertia[1] * 4 * (-turnRate - spin[1]),
      body.inertia[2] * (gain * -(roll - rollNow) - damp * spin[2]),
    ]);
  }
}
