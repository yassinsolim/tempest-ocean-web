import { pivot, type Mat4, type Vec3 } from '../../math';
import type { Vessel, VesselId } from '../../vessels/vessel';
import type { Yacht } from '../../vessels/yacht';
import { curve, MeshBuilder, type Paint } from './builder';

export interface Part {
  data: Float32Array;
  /** Place on the vessel now. Missing means fixed. */
  place?: (vessel: Vessel, time: number) => Mat4;
  /** Below 1 the part is drawn see-through. */
  alpha?: number;
}

export interface Lamp {
  at: Vec3;
  color: Vec3;
  size: number;
  /** Seconds between flashes. Missing means steady. */
  blink?: number;
}

export interface Model {
  parts: Part[];
  lamps: Lamp[];
  /** Eye of the person at the helm. */
  bridge: Vec3;
  /** Height of the point the outside cameras look at. */
  focus: number;
  /** Comfortable distance for those cameras. */
  distance: number;
}

const RED: Vec3 = [1, 0.06, 0.03];
const GREEN: Vec3 = [0.05, 1, 0.25];
const WHITE: Vec3 = [1, 0.93, 0.8];
const GLASS: Paint = { color: [0.012, 0.018, 0.024], rough: 0.12, metal: 0.3 };

function destroyer(): Model {
  const haze: Paint = { color: [0.235, 0.262, 0.285], rough: 0.5, metal: 0.15 };
  const deck: Paint = { color: [0.1, 0.112, 0.122], rough: 0.85 };
  const keel: Paint = { color: [0.19, 0.03, 0.024], rough: 0.7 };
  const line: Paint = { color: [0.62, 0.66, 0.68], rough: 0.7 };
  const b = new MeshBuilder(haze);

  // The sides lean inward and the bow slopes back, which sends radar away from its source.
  const stations = [-77, -70, -60, -46, -28, -6, 20, 48, 74];
  const beam = [[-77, 0.25], [-70, 1.9], [-60, 4.3], [-46, 6.9], [-28, 8.9], [-6, 9.6], [20, 9.6], [48, 9.2], [74, 8.3]] as const;
  const rake = [[-77, 11], [-60, 4], [-46, 0]] as const;
  const depth = [[-77, 2.2], [-60, 5.6], [-46, 6.2], [48, 6.2], [74, 3.6]] as const;
  const top = [[-77, 8.6], [-46, 8], [-6, 7.5], [74, 7.2]] as const;
  const ring = (z: number): Vec3[] => {
    const w = curve(beam, z);
    const h = curve(top, z);
    const back = z + curve(rake, z);
    const d = curve(depth, z);
    return [
      [-w * 0.76, h, back], [-w, 0.9, z], [-w * 0.93, -0.5, z], [-w * 0.34, -d, z + 1.5],
      [w * 0.34, -d, z + 1.5], [w * 0.93, -0.5, z], [w, 0.9, z], [w * 0.76, h, back],
    ];
  };
  b.loft(stations.map(ring), true, (side) => (side === 7 ? deck : side >= 2 && side <= 4 ? keel : side === 0 || side === 6 ? haze : { color: [0.03, 0.032, 0.035], rough: 0.6 }));

  /** Point on the side above the water: along from bow to stern, up from waterline to deck. */
  const onSide = (side: 1 | -1, z: number, up: number): Vec3 => {
    const [hx, hy, hz] = ring(z)[7]!;
    const [lx, ly, lz] = ring(z)[6]!;
    return [side * (lx + (hx - lx) * up + 0.05), ly + (hy - ly) * up, lz + (hz - lz) * up];
  };
  b.paint = line;
  const stroke = (side: 1 | -1, z0: number, u0: number, z1: number, u1: number): void => {
    b.quad(onSide(side, z0, u0), onSide(side, z1, u0), onSide(side, z1, u1), onSide(side, z0, u1), [0, 3, z0]);
  };
  for (const side of [1, -1] as const) {
    // 117, read from bow to stern on port and from stern to bow on starboard.
    const at = (i: number): number => (side === -1 ? -52 + i * 3 : -43 - i * 3);
    const dir = -side;
    for (const i of [0, 1]) stroke(side, at(i), 0.4, at(i) + 0.7 * dir, 0.85);
    stroke(side, at(2), 0.77, at(2) + 2.2 * dir, 0.85);
    stroke(side, at(2) + 1.5 * dir, 0.4, at(2) + 2.2 * dir, 0.77);
  }

  // Deckhouse: stacked facets, each leaning in.
  b.paint = haze;
  b.block(7, [-6.9, 6.9, -27, 24], 14.5, [-5.3, 5.3, -22, 21]);
  b.block(14.5, [-5, 5, -20, 6], 21, [-3.7, 3.7, -15.5, 4]);
  b.block(21, [-2.7, 2.7, -12, -1], 27, [-1.5, 1.5, -9.5, -3]);
  b.block(27, [-0.9, 0.9, -8, -5], 33, [-0.4, 0.4, -7, -5.8]);
  b.block(14.5, [-4.2, 4.2, 9, 19], 18.6, [-3, 3, 10.5, 17.5]);
  b.paint = { color: [0.02, 0.02, 0.022], rough: 0.9 };
  b.box([0, 18.7, 14], [3.6, 0.3, 5]);
  // Bridge windows wrap around the front.
  b.paint = GLASS;
  b.block(18.3, [-4.32, 4.32, -17.55, -7], 19.8, [-4.03, 4.03, -16.52, -7]);
  b.paint = haze;
  for (let i = -3; i <= 3; i++) b.rod([i * 1.13, 18.3, -17.6], [i * 1.05, 19.8, -16.56], 0.07, 0.07, 4);
  // Flat radar arrays.
  b.paint = { color: [0.13, 0.145, 0.155], rough: 0.35 };
  b.quad([-1.5, 22, -11.72], [1.5, 22, -11.72], [1.1, 25.6, -10.2], [-1.1, 25.6, -10.2], [0, 23, 0]);
  for (const s of [-1, 1]) b.quad([s * 2.56, 22, -9], [s * 2.56, 22, -4], [s * 1.86, 25.6, -4.6], [s * 1.86, 25.6, -8.4], [0, 23, -6]);
  // Yards and whip antennas.
  b.paint = haze;
  b.rod([-3.4, 29, -6.5], [3.4, 29, -6.5], 0.12);
  for (const s of [-1, 1]) {
    b.rod([s * 3.4, 29, -6.5], [s * 3.4, 31.5, -6.5], 0.05);
    b.rod([s * 3.1, 18.4, 16], [s * 3.6, 27, 17], 0.06, 0.02);
  }
  // Two gun houses.
  for (const z of [-50, -37]) {
    const h = curve(top, z) - 0.1;
    b.block(h, [-2, 2, z - 3, z + 3.2], h + 2.4, [-0.9, 0.9, z - 0.6, z + 2.3]);
    b.rod([0, h + 1.5, z - 1.5], [0, h + 2.5, z - 8.5], 0.2, 0.15);
  }
  // Launch cells along the deck edge.
  b.paint = { color: [0.16, 0.18, 0.195], rough: 0.7 };
  for (let i = 0; i < 9; i++) for (const s of [-1, 1]) b.box([s * 6.1, 7.55, 27 + i * 2.3], [1.5, 0.2, 1.9]);
  // Flight deck: a circle and an H.
  b.paint = line;
  const pad = 58;
  const y = 7.38;
  for (let i = 0; i < 40; i++) {
    const [s, e] = [(i * Math.PI) / 20, ((i + 1) * Math.PI) / 20];
    const at = (t: number, r: number): Vec3 => [Math.cos(t) * r, y, pad + Math.sin(t) * r];
    b.quad(at(s, 5), at(e, 5), at(e, 5.35), at(s, 5.35), [0, 0, pad]);
  }
  for (const [x, z, w, d] of [[-1.4, 0, 0.45, 4], [1.4, 0, 0.45, 4], [0, 0, 2.6, 0.45]] as const) {
    b.quad([x - w / 2, y, pad + z - d / 2], [x + w / 2, y, pad + z - d / 2], [x + w / 2, y, pad + z + d / 2], [x - w / 2, y, pad + z + d / 2], [0, 0, pad]);
  }
  // Hangar door, and warm light from two hatches.
  b.paint = { color: [0.08, 0.09, 0.1], rough: 0.6 };
  b.quad([-3.6, 7.5, 23.95], [3.6, 7.5, 23.95], [3.2, 13, 21.75], [-3.2, 13, 21.75], [0, 9, 0]);
  b.paint = { color: [1, 0.55, 0.22], rough: 0.5, glow: 1.2 };
  for (const s of [-1, 1]) b.box([s * 6.42, 9.3, 2], [0.12, 0.5, 0.5]);

  const radar = new MeshBuilder(haze);
  radar.box([0, 0, 0], [0.5, 0.9, 0.5]);
  radar.paint = { color: [0.32, 0.35, 0.37], rough: 0.4, metal: 0.3 };
  // A shallow dish from slats on an arc.
  for (let i = -6; i <= 6; i++) {
    const [x0, x1] = [(i - 0.5) * 0.42, (i + 0.5) * 0.42];
    const bow = (x: number): number => -0.4 + x * x * 0.1;
    for (const h of [0.3, 0.75, 1.2]) radar.quad([x0, h, bow(x0)], [x1, h, bow(x1)], [x1, h + 0.32, bow(x1) + 0.05], [x0, h + 0.32, bow(x0) + 0.05]);
  }

  return {
    parts: [{ data: b.build() }, { data: radar.build(), place: (_, time) => pivot([0, 1, 0], -time * 1.9, [0, 33.4, -6.4]) }],
    lamps: [
      { at: [-5.3, 18, -14], color: RED, size: 11 },
      { at: [5.3, 18, -14], color: GREEN, size: 11 },
      { at: [0, 29.6, -7.4], color: WHITE, size: 9 },
      { at: [0, 8.6, 73], color: WHITE, size: 7 },
      { at: [0, 35.2, -6.4], color: [1, 0.1, 0.06], size: 6, blink: 1.6 },
    ],
    bridge: [0, 20.9, -17.9],
    focus: 11,
    distance: 190,
  };
}

function yacht(): Model {
  const carbon: Paint = { color: [0.02, 0.022, 0.026], rough: 0.2, metal: 0.1 };
  const accent: Paint = { color: [0.85, 0.16, 0.02], rough: 0.3 };
  const b = new MeshBuilder(carbon);
  const beam = (z: number): number => 2.42 * Math.min(1, Math.max(0, (z + 10.5) / 12.5)) ** 0.62;
  const rings: Vec3[][] = [];
  const points = 15;
  for (let i = 0; i <= 26; i++) {
    const z = -10.48 + (i / 26) * 20.9;
    const w = Math.max(0.05, beam(z));
    const draft = 0.42 * Math.sin(Math.PI * Math.min(1, (i + 1.5) / 24) ** 0.9) + 0.03;
    const free = 1.25 + 0.35 * (1 - i / 26);
    rings.push(
      Array.from({ length: points }, (_, k): Vec3 => {
        const t = (k / (points - 1)) * Math.PI;
        // A full, flat-bottomed section with nearly upright sides.
        const x = -Math.sign(Math.cos(t)) * Math.abs(Math.cos(t)) ** 0.55 * w;
        const y = free - Math.sin(t) ** 0.75 * (free + draft);
        return [x, y, z - (free - y) * 0.02];
      }),
    );
  }
  const from = b.mark;
  b.loft(rings, true, (side) => (side === points - 1 ? { color: [0.075, 0.08, 0.085], rough: 0.75 } : side === 1 || side === points - 3 ? accent : carbon));
  b.smooth(from, 38);
  // Cabin top, cockpit and winches.
  b.paint = { color: [0.045, 0.05, 0.055], rough: 0.35 };
  b.block(1.3, [-1.25, 1.25, -3.6, 2], 2, [-0.85, 0.85, -2.2, 1.7]);
  b.paint = GLASS;
  b.block(1.55, [-1.14, 1.14, -2.9, 1.5], 1.82, [-1.0, 1.0, -2.4, 1.5]);
  b.paint = { color: [0.016, 0.017, 0.02], rough: 0.8 };
  b.box([0, 1.31, 5.4], [3.1, 0.08, 6]);
  b.paint = { color: [0.3, 0.31, 0.32], rough: 0.25, metal: 1 };
  for (const s of [-1, 1]) {
    b.rod([s * 1.75, 1.3, 3.1], [s * 1.75, 1.75, 3.1], 0.14);
    // Twin wheels.
    b.rod([s * 1.15, 1.3, 7.1], [s * 1.15, 2.1, 7], 0.06);
    for (let i = 0; i < 14; i++) {
      const [p, q] = [(i * Math.PI) / 7, ((i + 1) * Math.PI) / 7];
      b.rod([s * 1.15 + Math.cos(p) * 0.55, 2.1 + Math.sin(p) * 0.55, 6.9], [s * 1.15 + Math.cos(q) * 0.55, 2.1 + Math.sin(q) * 0.55, 6.9], 0.025, 0.025, 5);
    }
    // Shrouds and lifelines.
    b.rod([s * 2.05, 1.35, -0.4], [s * 1.35, 12, -1.4], 0.018, 0.018, 4);
    b.rod([s * 1.35, 12, -1.4], [0, 23, -1.5], 0.018, 0.018, 4);
    for (const z of [-7, -4, -1, 2, 5, 8]) {
      b.rod([s * beam(z) * 0.93, 1.4, z], [s * beam(z) * 0.93, 2.05, z], 0.018, 0.018, 4);
      if (z < 8) b.rod([s * beam(z) * 0.93, 2.05, z], [s * beam(z + 3) * 0.93, 2.05, z + 3], 0.012, 0.012, 4);
    }
  }
  b.rod([0, 1.45, -10.1], [0, 22.6, -1.7], 0.022, 0.022, 4);
  b.rod([0, 26.6, -1.4], [0, 1.4, 10.2], 0.014, 0.014, 4);
  b.paint = carbon;
  b.rod([0, 1.3, -1.5], [0, 27, -1.5], 0.2, 0.1, 10);
  b.rod([-1.35, 12, -1.4], [1.35, 12, -1.4], 0.05);
  // Keel with a lead bulb, and two rudders.
  b.block(-4.2, [-0.09, 0.09, -0.9, 0.3], 0, [-0.12, 0.12, -1, 0.9]);
  b.rod([0, -4.3, -1.9], [0, -4.3, 1.2], 0.34, 0.16, 10);
  for (const s of [-1, 1]) b.block(-2, [s * 1.4 - 0.04, s * 1.4 + 0.04, 9, 9.35], 0.2, [s * 1.3 - 0.05, s * 1.3 + 0.05, 8.9, 9.6]);

  const cloth: Paint = { color: [0.66, 0.68, 0.69], rough: 0.7, metal: 2 };
  const dark: Paint = { color: [0.09, 0.1, 0.115], rough: 0.6, metal: 2 };
  /** A curved sheet from a function of (along, up), both 0 to 1, with dark seams. */
  const sheet = (m: MeshBuilder, at: (u: number, v: number) => Vec3, columns: number, rows: number, color: (u: number, v: number) => Paint): void => {
    const mark = m.mark;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < columns; c++) {
        const [u0, u1, v0, v1] = [c / columns, (c + 1) / columns, r / rows, (r + 1) / rows];
        m.paint = color((u0 + u1) / 2, (v0 + v1) / 2);
        m.quad(at(u0, v0), at(u1, v0), at(u1, v1), at(u0, v1));
      }
    }
    m.smooth(mark, 50);
  };

  // Both sails bulge toward +x. The mirror image is used on the other tack.
  const main = new MeshBuilder(carbon);
  main.rod([0, 0.15, 0], [0, 0.15, 7.9], 0.14, 0.1);
  sheet(main, (u, v) => {
    const chord = 7.7 * (1 - 0.66 * v ** 1.5);
    const twist = 0.16 * v * u * chord;
    return [0.13 * chord * Math.sin(Math.PI * u ** 0.8) * (1 - 0.3 * v) + twist, 0.35 + v * 23.3 + 0.35 * u * v, u * chord + 0.12];
  }, 14, 40, (_, v) => (v > 0.84 ? { ...accent, metal: 2, rough: 0.7 } : Math.abs(((v * 7) % 1) - 0.5) > 0.465 ? dark : cloth));
  const jib = new MeshBuilder(carbon);
  sheet(jib, (u, v) => {
    const chord = 7.6 * (1 - v) + 0.15;
    const lead = 0.28 * u * chord * (1 - 0.3 * v);
    return [0.12 * chord * Math.sin(Math.PI * u ** 0.75) + lead, 1.75 + v * 19.5 + 0.5 * u * (1 - v), -9.8 + v * 7.6 + u * chord * 0.95];
  }, 12, 36, (_, v) => (Math.abs(((v * 6) % 1) - 0.5) > 0.465 ? dark : cloth));

  const side = (v: Vessel): number => {
    const s = (v as Yacht).sailSide;
    // Never quite flat, or its normals would vanish during a tack.
    return Math.sign(s || 1) * Math.max(0.06, Math.abs(s));
  };
  return {
    parts: [
      { data: b.build() },
      { data: main.build(), place: (v) => pivot([0, 1, 0], (v as Yacht).boom * (v as Yacht).sailSide, [0, 2.3, -1.4], side(v)) },
      { data: jib.build(), place: (v) => pivot([0, 1, 0], 0, [0, 0, 0], side(v)) },
    ],
    lamps: [
      { at: [-0.45, 1.95, -9.6], color: RED, size: 2.4 },
      { at: [0.45, 1.95, -9.6], color: GREEN, size: 2.4 },
      { at: [0, 1.9, 10.3], color: WHITE, size: 2 },
      { at: [0, 27.2, -1.5], color: WHITE, size: 2.4 },
    ],
    bridge: [0.9, 3.35, 8.1],
    focus: 7.5,
    distance: 56,
  };
}

/** The searchlight hangs under the nose. */
export const SEARCHLIGHT: Vec3 = [0, 0.75, -4.3];

function helicopter(): Model {
  const white: Paint = { color: [0.72, 0.73, 0.72], rough: 0.3 };
  const orange: Paint = { color: [0.82, 0.13, 0.015], rough: 0.32 };
  const dark: Paint = { color: [0.03, 0.032, 0.036], rough: 0.5 };
  const b = new MeshBuilder(white);
  // z, half width, bottom, top
  const shape = [
    [-5.5, 0.25, 1.25, 1.6], [-5.1, 0.72, 0.98, 2.05], [-4.4, 1.05, 0.86, 2.6], [-3.5, 1.25, 0.8, 3.15], [-2.4, 1.34, 0.78, 3.42],
    [0, 1.36, 0.78, 3.5], [1.8, 1.3, 0.85, 3.45], [3, 0.95, 1.25, 3.3], [4.2, 0.48, 1.95, 3.05], [6.5, 0.3, 2.35, 2.95], [9.2, 0.18, 2.65, 2.98],
  ] as const;
  const points = 20;
  const rings = shape.map(([z, w, low, high]) =>
    Array.from({ length: points }, (_, k): Vec3 => {
      const t = ((k + 0.5) / points) * 2 * Math.PI;
      const round = (v: number): number => Math.sign(v) * Math.abs(v) ** 0.72;
      return [round(Math.sin(t)) * w, (low + high) / 2 + (round(Math.cos(t)) * (high - low)) / 2, z];
    }),
  );
  const from = b.mark;
  b.loft(rings, true, (side, ring) => {
    // Side 0 and the last are on top, the middle ones below.
    const up = Math.min(side + 1, points - 1 - side);
    if (ring >= 1 && ring <= 3 && up >= 1 && up <= (ring === 3 ? 4 : 5)) return GLASS;
    if (ring === 4 && up >= 3 && up <= 4) return GLASS;
    return up >= 7 || ring >= 8 ? orange : up === 6 ? dark : white;
  });
  b.smooth(from, 45);
  // Engine housing, mast, tail fin and stabilizer.
  b.paint = white;
  b.block(3.3, [-0.85, 0.85, -1.9, 2.6], 4.15, [-0.5, 0.5, -1.2, 1.9]);
  b.paint = dark;
  for (const s of [-1, 1]) b.rod([s * 0.5, 3.8, 1.6], [s * 0.72, 3.9, 2.7], 0.24, 0.2);
  b.rod([0, 4.1, 0], [0, 4.85, 0], 0.16, 0.12);
  b.paint = orange;
  b.block(2.7, [-0.1, 0.1, 7.7, 9.4], 5, [-0.06, 0.06, 9, 10]);
  b.box([0, 2.85, 8.3], [3, 0.08, 0.8]);
  // Floats on struts.
  b.paint = { color: [0.05, 0.055, 0.06], rough: 0.7 };
  for (const s of [-1, 1]) {
    b.rod([s * 1.7, 0.42, -3.6], [s * 1.7, 0.42, 2.9], 0.36, 0.33, 12);
    b.rod([s * 1.7, 0.5, -4.2], [s * 1.7, 0.42, -3.6], 0.12, 0.36, 12);
    for (const z of [-2, 1.4]) b.rod([s * 0.9, 1.1, z], [s * 1.7, 0.5, z], 0.07);
  }
  // Winch and searchlight.
  b.rod([1.3, 3.1, -1.2], [2, 3.2, -1.2], 0.1);
  b.paint = dark;
  b.rod([0, 1.0, -4.0], SEARCHLIGHT, 0.2, 0.28, 12);
  b.paint = { color: [1, 0.93, 0.8], rough: 0.3, glow: 14 };
  b.rod([0, 0.73, -4.33], [0, 0.71, -4.36], 0.24, 0.24, 12);

  const tip: Paint = { color: [0.8, 0.6, 0.05], rough: 0.5 };
  const rotor = new MeshBuilder(dark);
  rotor.rod([0, -0.1, 0], [0, 0.18, 0], 0.34, 0.24, 10);
  for (let i = 0; i < 5; i++) {
    const a = (i * 2 * Math.PI) / 5;
    const at = (r: number, w: number, y: number): Vec3 => [Math.cos(a) * r - Math.sin(a) * w, y, Math.sin(a) * r + Math.cos(a) * w];
    for (const [r0, r1, paint] of [[0.4, 6.9, dark], [6.9, 7.5, tip]] as const) {
      rotor.paint = paint;
      const droop = (r: number): number => 0.05 + 0.004 * r * r;
      rotor.quad(at(r0, -0.2, droop(r0)), at(r1, -0.2, droop(r1)), at(r1, 0.2, droop(r1) + 0.03), at(r0, 0.2, droop(r0) + 0.03));
    }
  }
  const disc = new MeshBuilder({ color: [0.05, 0.055, 0.06], rough: 0.6 });
  for (let i = 0; i < 48; i++) {
    const [s, e] = [(i * Math.PI) / 24, ((i + 1) * Math.PI) / 24];
    disc.tri([0, 0.1, 0], [Math.cos(s) * 7.5, 0.28, Math.sin(s) * 7.5], [Math.cos(e) * 7.5, 0.28, Math.sin(e) * 7.5]);
  }
  const tail = new MeshBuilder(dark);
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    const at = (r: number, w: number): Vec3 => [0, Math.sin(a) * r + Math.cos(a) * w, Math.cos(a) * r - Math.sin(a) * w];
    tail.quad(at(0.1, -0.1), at(1.25, -0.1), at(1.25, 0.1), at(0.1, 0.1));
  }

  const hub: Vec3 = [0, 4.85, 0];
  return {
    parts: [
      { data: b.build() },
      { data: rotor.build(), place: (_, time) => pivot([0, 1, 0], (time * 23) % (2 * Math.PI), hub) },
      { data: tail.build(), place: (_, time) => pivot([1, 0, 0], (time * 37) % (2 * Math.PI), [0.25, 4.4, 9.5]) },
      { data: disc.build(), place: () => pivot([0, 1, 0], 0, hub), alpha: 0.16 },
    ],
    lamps: [
      { at: [-1.5, 2.9, 8.3], color: RED, size: 2.6 },
      { at: [1.5, 2.9, 8.3], color: GREEN, size: 2.6 },
      { at: [0, 5.1, 9.9], color: WHITE, size: 2.6, blink: 1.3 },
      { at: [0, 0.7, -0.5], color: [1, 0.08, 0.04], size: 3, blink: 1 },
    ],
    bridge: [0.5, 2.5, -5.3],
    focus: 2.4,
    distance: 30,
  };
}

export const buildModel = (id: VesselId): Model => ({ destroyer, yacht, helicopter })[id]();
