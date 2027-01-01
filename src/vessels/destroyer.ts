import { scale, type Vec3 } from '../math';
import { WATER_DENSITY, type Probe } from './body';
import { Vessel, type Controls } from './vessel';

const DRAFT = 6.2;
// The moments of these areas cancel fore and aft, so she floats without trim.
const AREAS = [330, 640, 660, 360] as const;
const STATIONS = [-60, -19, 19, 54] as const;

/** Four stations along the hull, each with a port and a starboard column. */
const PROBES: readonly Probe[] = STATIONS.flatMap((z, i) =>
  [-1, 1].map((side) => ({
    at: [side * (i === 0 ? 4.2 : 6.8), -DRAFT, z] as Vec3,
    area: AREAS[i]! / 2,
    // The bow is higher, which lifts it back out of a wave.
    height: DRAFT + (i === 0 ? 11 : 8.5),
  })),
);

/** 33 knots at full power. */
const TOP_SPEED = 17;
const THRUST = 0.62;

export class Destroyer extends Vessel {
  readonly id = 'destroyer';
  readonly name = 'Stealth Destroyer';
  readonly length = 152;
  readonly beam = 19;

  constructor() {
    super({
      mass: WATER_DENSITY * DRAFT * AREAS.reduce((a, b) => a + b, 0),
      radii: [36, 37, 7.6],
      centerHeight: 1.2,
      probes: PROBES,
      dampingRatio: 0.32,
      slopeBase: 6,
    });
  }

  protected act(dt: number, controls: Controls): void {
    this.steerShip(dt, controls);
    const [forward] = this.axes();
    // Propellers race uselessly when the stern lifts out.
    const screws = Math.min(1, (this.buoyancy.states[6]!.depth + this.buoyancy.states[7]!.depth) / DRAFT);
    this.body.push(scale(forward, this.body.mass * THRUST * this.throttle * screws));
    this.swim({
      dragLinear: 0.008,
      dragSquare: (THRUST - 0.008 * TOP_SPEED) / TOP_SPEED ** 2,
      slip: 0.35,
      slipDepth: 2.6,
      turn: 0.0021,
      yawDamping: 0.5,
      rollDamping: 0.16,
      pitchDamping: 0.3,
    });
  }
}
