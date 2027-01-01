import type { Sea } from '../ocean/spectrum';

export const KNOT = 0.514444;
export const MAX_KNOTS = 70;
const DEG = Math.PI / 180;

const NAMES = [
  'Calm', 'Light air', 'Light breeze', 'Gentle breeze', 'Moderate breeze', 'Fresh breeze', 'Strong breeze',
  'Near gale', 'Gale', 'Strong gale', 'Storm', 'Violent storm', 'Hurricane',
] as const;

/** v = 0.836·B^1.5 m/s, the definition of the scale. */
export const beaufortToKnots = (beaufort: number): number => (0.836 * beaufort ** 1.5) / KNOT;
export const knotsToBeaufort = (knots: number): number => Math.min(12, ((knots * KNOT) / 0.836) ** (2 / 3));
export const beaufortName = (beaufort: number): string => NAMES[Math.min(12, Math.max(0, Math.round(beaufort)))]!;

export interface Weather {
  knots: number;
  /** Compass bearing the wind comes from, degrees. */
  windFrom: number;
  chop: number;
  sunElevation: number;
  /** Compass bearing of the sun, degrees. */
  sunAzimuth: number;
  glow: number;
}

export interface SeaPreset extends Weather {
  id: 'calm' | 'trade' | 'gale' | 'hurricane';
  name: string;
}

/** The sun stands ahead of the vessel's first course, where it lights the crests from behind. */
export const PRESETS: readonly SeaPreset[] = [
  { id: 'calm', name: 'Golden Glass', knots: beaufortToKnots(1), windFrom: 70, chop: 1, sunElevation: 5, sunAzimuth: 172, glow: 1 },
  { id: 'trade', name: 'Trade Winds', knots: beaufortToKnots(5), windFrom: 60, chop: 1.1, sunElevation: 42, sunAzimuth: 120, glow: 1 },
  { id: 'gale', name: 'North Sea Gale', knots: beaufortToKnots(9), windFrom: 80, chop: 1.2, sunElevation: 9, sunAzimuth: 140, glow: 1.3 },
  { id: 'hurricane', name: 'Category-5 Hurricane', knots: beaufortToKnots(12), windFrom: 75, chop: 1.25, sunElevation: -18, sunAzimuth: 150, glow: 1.4 },
];

/** Compass bearing to a direction in the world: north is −z, east is +x. */
export const bearing = (degrees: number): [number, number] => [Math.sin(degrees * DEG), -Math.cos(degrees * DEG)];

export function windVector(w: Weather): [number, number] {
  const [x, z] = bearing(w.windFrom);
  return [-x, -z];
}

export function seaOf(w: Weather): Sea {
  const [dirX, dirZ] = windVector(w);
  return { wind: w.knots * KNOT, dirX, dirZ };
}

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** What the sky does at each wind strength. */
export function skyOf(beaufort: number): { cover: number; storm: number; rain: number; lightning: boolean } {
  return {
    cover: 0.34 + 0.1 * smooth(1, 6, beaufort) + 0.56 * smooth(6, 9, beaufort),
    storm: smooth(6.5, 12, beaufort),
    rain: smooth(8.6, 12, beaufort),
    lightning: beaufort >= 10.8,
  };
}
