import { approach, clamp, scale, sub, type Vec3 } from '../math';
import { WATER_DENSITY, type Probe } from './body';
import { Vessel, type Controls } from './vessel';

const DRAFT = 0.34;
// The moments of these areas cancel fore and aft, so she floats without trim.
const AREAS = [9, 18, 20, 9] as const;
const STATIONS = [-7.6, -2.6, 2.6, 7.02] as const;
const PROBES: readonly Probe[] = STATIONS.flatMap((z, i) =>
  [-1, 1].map((side) => ({
    at: [side * (i === 0 ? 0.7 : 1.3), -DRAFT, z] as Vec3,
    area: AREAS[i]! / 2,
    height: DRAFT + (i === 0 ? 1.7 : 1.3),
  })),
);

const AIR_DENSITY = 1.22;
const SAIL_AREA = 250;
/** The crew reefs as the wind builds, which limits pressure to about this, Pa. */
const REEF_PRESSURE = 230;
/** Where the wind takes hold, above the waterline. */
const SAIL_HEIGHT = 9;
/** An electric motor for calms, m/s². */
const MOTOR = 0.22;

const smooth = (a: number, b: number, x: number): number => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/** Drive along the bow and side force to leeward, for an apparent wind `angle` off the bow (0 to π). */
export function sailForce(angle: number): { drive: number; side: number } {
  const reach = smooth(0.45, 1.15, angle);
  const running = smooth(1.9, Math.PI, angle);
  return { drive: 1.15 * reach * (1 - 0.35 * running), side: 0.95 * Math.sin(angle) * (1 - 0.6 * running) };
}

export class Yacht extends Vessel {
  readonly id = 'yacht';
  readonly name = 'Carbon Racing Yacht';
  readonly length = 21;
  readonly beam = 4.9;
  /** Which side the sails fill to, from −1 (port) to 1 (starboard). */
  sailSide = 1;
  /** Angle of the boom off the centerline, radians. */
  boom = 0.3;

  constructor() {
    super({
      mass: WATER_DENSITY * DRAFT * AREAS.reduce((a, b) => a + b, 0),
      radii: [4.6, 4.8, 2.4],
      // The lead bulb on the keel keeps the center of mass under water, so she always comes back up.
      centerHeight: -1.1,
      probes: PROBES,
      dampingRatio: 0.35,
      slopeBase: 1.5,
    });
  }

  /** Throttle is how far the sheets are hauled in: 0 lets the sails flap, 1 is full power. */
  protected act(dt: number, controls: Controls, wind: Vec3): void {
    this.steerShip(dt, controls);
    const { body } = this;
    const [forward, right] = this.axes();
    const apparent = sub(wind, body.velocity);
    const along = apparent[0] * forward[0] + apparent[2] * forward[2];
    const across = apparent[0] * right[0] + apparent[2] * right[2];
    const angle = Math.acos(clamp(-along / (Math.hypot(along, across) || 1), -1, 1));
    const { drive, side } = sailForce(angle);

    const raw = 0.5 * AIR_DENSITY * (along * along + across * across);
    const pressure = raw / (1 + raw / REEF_PRESSURE);
    const pull = pressure * SAIL_AREA * Math.max(0, this.throttle);
    const leeward = Math.sign(across) || 1;
    body.push(scale(forward, pull * drive + body.mass * MOTOR * this.throttle));
    // Less sail stands in the wind as she heels.
    const upright = Math.max(0, body.toWorld([0, 1, 0])[1] - body.position[1]);
    const force = scale(right, leeward * pull * side * upright);
    body.push(force, this.at([0, SAIL_HEIGHT * clamp(1.3 - pressure / 300, 0.45, 1), -0.3]));

    this.sailSide += (leeward - this.sailSide) * approach(2.2, dt);
    this.boom += (clamp(angle * 0.5 - 0.1, 0.1, 1.35) - this.boom) * approach(1.5, dt);

    this.swim({
      dragLinear: 0.03,
      dragSquare: 0.0085,
      slip: 1.5,
      slipDepth: 1.4,
      turn: 0.16,
      yawDamping: 2.2,
      rollDamping: 0.9,
      pitchDamping: 1.2,
    });
  }
}
