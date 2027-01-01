import { clamp, type Vec3 } from '../math';
import type { Vessel } from '../vessels/vessel';

const FLOATS = 8;
const POINTS = 170;
/** Seconds until the water has forgotten a passage. */
const MEMORY = 48;
/** The propellers churn the water this share of the hull behind the bow. */
const STERN = 0.9;
/** Kelvin's angle: behind any ship in deep water the wake fills 19.47° to each side. */
export const KELVIN_SLOPE = Math.tan(Math.asin(1 / 3));
/** The waves on its edge run at this angle to the course. */
const CUSP = Math.asin(1 / Math.sqrt(3));
const G = 9.81;

interface TrailPoint {
  x: number;
  z: number;
  /** Course when the bow passed. */
  dirX: number;
  dirZ: number;
  speed: number;
  time: number;
  /** Speed and time when the stern passed, or now if it has not yet. */
  sternSpeed: number;
  sternTime: number;
}

const KIND = { churn: 0, arm: 1, hull: 2, wash: 3 } as const;

/** Builds the strips that are drawn into the wake map from the path the bow has taken. */
export class Wake {
  readonly data = new Float32Array(POINTS * 6 * 3 * FLOATS + 64 * FLOATS);
  /** Floats in use. */
  length = 0;
  center: [number, number] = [0, 0];
  /** Width of the map, m. */
  size = 100;
  private trail: TrailPoint[] = [];
  private splash = 0;

  clear(): void {
    this.trail = [];
  }

  update(vessel: Vessel, time: number, dt: number, clearance: number | null): void {
    this.length = 0;
    const [x, , z] = vessel.origin;
    this.center = [x, z];
    if (clearance !== null) {
      this.size = 130;
      const strength = clamp(1 - clearance / 48, 0, 1);
      if (strength > 0) this.stamp(x, z, [0, 0, -1], 26, 26, KIND.wash, strength);
      return;
    }
    const { length, beam } = vessel;
    this.size = length * 5.2;
    const forward = vessel.forward;
    const bow = vessel.at([0, 0, -length * 0.48]);
    const speed = Math.max(0, vessel.speed);
    const spacing = length * 0.045;
    const n = Math.hypot(forward[0], forward[2]) || 1;
    const [dirX, dirZ] = [forward[0] / n, forward[2] / n];
    if (this.trail.length === 0) {
      // The water under a new hull, so that foam starts at the stern at once.
      for (let s = 0; s < length * 1.1; s += spacing) {
        this.trail.push({ x: bow[0] - dirX * s, z: bow[2] - dirZ * s, dirX, dirZ, speed: 0, time, sternSpeed: speed, sternTime: time });
      }
    }
    const last = this.trail[0]!;
    if (Math.hypot(bow[0] - last.x, bow[2] - last.z) > spacing) {
      this.trail.unshift({ x: bow[0], z: bow[2], dirX, dirZ, speed, time, sternSpeed: speed, sternTime: time });
      if (this.trail.length > POINTS) this.trail.pop();
    }
    while (this.trail.length > 0 && time - this.trail.at(-1)!.time > MEMORY) this.trail.pop();

    const impact = Math.max(...vessel.buoyancy.states.map((s) => s.impact));
    this.splash = Math.max(this.splash * Math.exp(-dt * 1.2), clamp(impact / 7, 0, 1));
    this.stamp(x, z, forward, length * 0.53, beam * 0.72, KIND.hull, clamp(0.22 + speed / 22 + this.splash * 0.5, 0, 1));

    let behind = Math.hypot(bow[0] - this.trail[0]!.x, bow[2] - this.trail[0]!.z);
    for (let i = 0; i + 1 < this.trail.length; i++) {
      const a = this.trail[i]!;
      const b = this.trail[i + 1]!;
      const gap = Math.hypot(a.x - b.x, a.z - b.z);
      if (behind < length * STERN) {
        a.sternSpeed = speed;
        a.sternTime = time;
      }
      this.section(a, b, behind, behind + gap, time, length, beam, spacing);
      behind += gap;
    }
  }

  /** The water between two points of the trail: churn in the middle and an arm on each side. */
  private section(a: TrailPoint, b: TrailPoint, sa: number, sb: number, time: number, length: number, beam: number, spacing: number): void {
    const churn = (p: TrailPoint, s: number): [number, number] => {
      const past = s - length * STERN;
      const fade = clamp(past / (length * 0.08), 0, 1) * Math.exp(-(time - p.sternTime) / 15) * clamp(p.sternSpeed / 7, 0, 1);
      return [beam * 0.4 + Math.max(0, past) * 0.045, fade];
    };
    const [wa, fa] = churn(a, sa);
    const [wb, fb] = churn(b, sb);
    if (fa > 0.004 || fb > 0.004) {
      const corner = (p: TrailPoint, side: number, width: number, fade: number): void =>
        this.push(p.x - p.dirZ * side * width, p.z + p.dirX * side * width, side, KIND.churn, fade, 0, 0, 0);
      this.pair((side, end) => (end ? corner(b, side, wb, fb) : corner(a, side, wa, fa)));
    }
    for (const arm of [-1, 1]) {
      const corner = (p: TrailPoint, s: number, side: number): void => {
        const middle = beam * 0.12 + s * KELVIN_SLOPE * 0.94;
        const width = beam * 0.22 + s * 0.085;
        const out = middle + side * width;
        const wavelength = ((2 * Math.PI) / G) * p.speed ** 2 * Math.cos(CUSP) ** 2;
        // Waves shorter than the trail can show are left out.
        const shown = clamp(wavelength / (spacing * 5) - 1, 0, 1);
        const strength =
          shown * clamp(p.speed / 9, 0, 1) * Math.exp(-(time - p.time) / 22) / Math.sqrt(1 + (2 * s) / length);
        const phase = ((2 * Math.PI) / (wavelength || 1)) * (-s * Math.cos(CUSP) + out * Math.sin(CUSP));
        const [rx, rz] = [-p.dirZ * arm, p.dirX * arm];
        this.push(
          p.x + rx * out, p.z + rz * out, side, KIND.arm, strength, phase,
          p.dirX * Math.cos(CUSP) + rx * Math.sin(CUSP), p.dirZ * Math.cos(CUSP) + rz * Math.sin(CUSP),
        );
      };
      this.pair((side, end) => (end ? corner(b, sb, side) : corner(a, sa, side)));
    }
  }

  private pair(corner: (side: number, end: boolean) => void): void {
    for (const [side, end] of [[-1, false], [1, false], [-1, true], [-1, true], [1, false], [1, true]] as const) corner(side, end);
  }

  private stamp(x: number, z: number, forward: Vec3, long: number, wide: number, kind: number, strength: number): void {
    const n = Math.hypot(forward[0], forward[2]) || 1;
    const [fx, fz] = [forward[0] / n, forward[2] / n];
    this.pair((side, end) => {
      const t = end ? 1 : -1;
      this.push(x + fx * t * long - fz * side * wide, z + fz * t * long + fx * side * wide, side, kind, strength, t, 0, 0);
    });
  }

  private push(...v: [number, number, number, number, number, number, number, number]): void {
    this.data.set(v, this.length);
    this.length += FLOATS;
  }
}
