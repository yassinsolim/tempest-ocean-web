import { clamp, lerp, type Vec3 } from '../math';
import { bearing } from './weather';

const DEG = Math.PI / 180;
/** Irradiance above the atmosphere, in the renderer's own units. */
export const SUN_POWER = 20;
const MOON: Vec3 = [0.3, 0.4, 0.62];
const MOON_ELEVATION = 34;

export interface Light {
  /** Toward the sun, even when it is below the horizon. */
  sun: Vec3;
  /** Toward whichever of sun and moon lights the scene. */
  key: Vec3;
  /** On the sea. */
  color: Vec3;
  /** On top of the clouds. */
  cloud: Vec3;
  /** Share of direct light that the clouds let through. */
  through: number;
  /** 0 by day, 1 at night. */
  night: number;
  exposure: number;
}

const ramp = (a: number, b: number, x: number): number => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

const direction = (azimuth: number, elevation: number): Vec3 => {
  const [x, z] = bearing(azimuth);
  const c = Math.cos(elevation * DEG);
  return [x * c, Math.sin(elevation * DEG), z * c];
};

/** What is left of sunlight after its path through the air, which is long and reddens when the sun is low. */
export function sunlight(elevation: number): Vec3 {
  const e = Math.max(elevation, -1);
  const mass = 1 / (Math.sin(e * DEG) + 0.50572 * (e + 6.07995) ** -1.6364);
  const above = ramp(-1.5, 1.5, elevation);
  return [0.056, 0.125, 0.275].map((depth) => SUN_POWER * above * Math.exp(-depth * mass)) as Vec3;
}

export function lightFor(elevation: number, azimuth: number, cover: number, storm: number): Light {
  const day = sunlight(elevation);
  const night = ramp(0, -9, elevation);
  const moonUp = elevation < -3;
  const source: Vec3 = moonUp ? (MOON.map((c) => c * ramp(-3, -8, elevation)) as Vec3) : day;
  const through = 1 - 0.965 * ramp(0.55, 0.95, cover);
  // The eye opens up as light fades, though not all the way, so that night still looks dark.
  const height = ramp(-10, 30, elevation);
  const open = Math.exp(lerp(Math.log(3), Math.log(0.36), height ** 0.55));
  return {
    sun: direction(azimuth, elevation),
    key: moonUp ? direction(azimuth, MOON_ELEVATION) : direction(azimuth, Math.max(elevation, 0.5)),
    color: source.map((c) => c * through) as Vec3,
    cloud: source,
    through,
    night,
    exposure: open * (1 + 0.9 * ramp(0.6, 1, cover)) * (1 + 1.3 * storm * night),
  };
}
