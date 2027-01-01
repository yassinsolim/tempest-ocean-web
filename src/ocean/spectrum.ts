/** JONSWAP wind sea plus a faint distant swell, in SI units. */
export const G = 9.81;

const FETCH = 450_000;
/** Beyond this dimensionless fetch the sea is fully developed and stops growing. */
const MAX_DIMENSIONLESS_FETCH = 2.2e4;
const PEAK_ENHANCEMENT = 3.3;

/** Left over from weather far away, so that a windless sea still breathes. */
const SWELL = { height: 0.32, peak: (2 * Math.PI) / 9, gamma: 7, spread: 18, angle: 0.7 };

export interface Sea {
  /** Wind speed 10 m above the water, m/s. */
  wind: number;
  /** Unit vector the wind blows toward. */
  dirX: number;
  dirZ: number;
}

/** Deep-water gravity waves: ω = √(g·k). */
export const dispersion = (k: number): number => Math.sqrt(G * k);

const fetchFor = (wind: number): number => Math.min(FETCH, (MAX_DIMENSIONLESS_FETCH * wind * wind) / G);

export const windSeaPeak = (wind: number): number => 22 * Math.cbrt((G * G) / (wind * fetchFor(wind)));

function shape(omega: number, peak: number, gamma: number): number {
  const sigma = omega <= peak ? 0.07 : 0.09;
  const d = (omega - peak) / (sigma * peak);
  return omega ** -5 * Math.exp(-1.25 * (peak / omega) ** 4) * gamma ** Math.exp(-0.5 * d * d);
}

/** Wind-sea energy density S(ω), m²·s. */
export function jonswap(omega: number, wind: number): number {
  if (omega <= 0 || wind < 0.1) return 0;
  const alpha = 0.076 * ((wind * wind) / (fetchFor(wind) * G)) ** 0.22;
  return alpha * G * G * shape(omega, windSeaPeak(wind), PEAK_ENHANCEMENT);
}

function integrate(f: (omega: number) => number, from: number, to: number, steps: number): number {
  // Even steps in log ω resolve both the swell peak and the short-wave tail.
  const step = Math.log(to / from) / steps;
  let sum = 0;
  for (let i = 0; i < steps; i++) {
    const omega = from * Math.exp((i + 0.5) * step);
    sum += f(omega) * omega;
  }
  return sum * step;
}

const swellScale =
  (SWELL.height / 4) ** 2 / integrate((w) => shape(w, SWELL.peak, SWELL.gamma), 0.1, 40, 2000);

export const swell = (omega: number): number =>
  omega <= 0 ? 0 : swellScale * shape(omega, SWELL.peak, SWELL.gamma);

/** All energy at ω, whatever its direction. */
export const spectrum1d = (omega: number, wind: number): number => jonswap(omega, wind) + swell(omega);

/** Significant wave height 4·√m₀. */
export const significantHeight = (wind: number): number =>
  4 * Math.sqrt(integrate((w) => spectrum1d(w, wind), 0.1, 40, 1200));

/** Period of the highest point of the spectrum. */
export function peakPeriod(wind: number): number {
  let best = 0;
  let peak = SWELL.peak;
  for (let omega = 0.2; omega < 12; omega *= 1.005) {
    const s = spectrum1d(omega, wind);
    if (s > best) {
      best = s;
      peak = omega;
    }
  }
  return (2 * Math.PI) / peak;
}

/** cos²ˢ(θ/2), scaled to integrate to 1 over the circle. */
export function spreading(cosTheta: number, s: number): number {
  // Γ(s+1)/Γ(s+½) to within 0.5% for the s used here.
  const ratio = Math.sqrt(s + 0.25 + 1 / (32 * s + 8));
  return (ratio / (2 * Math.sqrt(Math.PI))) * Math.max(0, 0.5 + 0.5 * cosTheta) ** s;
}

/** Hasselmann: narrow at the peak, wider for shorter waves. */
function spreadExponent(omega: number, peak: number): number {
  const r = omega / peak;
  return Math.max(0.8, 9.77 * (r < 1 ? r ** 4.06 : r ** -2.34));
}

/** Energy density over the wave-vector plane: ∬ S(k) dkx dkz = m₀. */
export function spectrum2d(kx: number, kz: number, sea: Sea): number {
  const k = Math.hypot(kx, kz);
  if (k === 0) return 0;
  const omega = dispersion(k);
  const ux = kx / k;
  const uz = kz / k;
  let s = 0;
  const windSea = jonswap(omega, sea.wind);
  if (windSea > 0) {
    s += windSea * spreading(ux * sea.dirX + uz * sea.dirZ, spreadExponent(omega, windSeaPeak(sea.wind)));
  }
  const c = Math.cos(SWELL.angle);
  const d = Math.sin(SWELL.angle);
  s += swell(omega) * spreading(ux * (c * sea.dirX - d * sea.dirZ) + uz * (d * sea.dirX + c * sea.dirZ), SWELL.spread);
  return (s * (G / (2 * omega))) / k;
}
