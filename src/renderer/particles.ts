import { clamp, type Vec3 } from '../math';
import type { Surface } from '../ocean/surface';
import type { Vessel } from '../vessels/vessel';

const MAX = 3600;
const FLOATS = 6;

/** Spray: thrown by hulls, torn from crests by a gale and blown out by a rotor. */
export class Particles {
  readonly data = new Float32Array(MAX * FLOATS);
  count = 0;
  private readonly position = new Float32Array(MAX * 3);
  private readonly velocity = new Float32Array(MAX * 3);
  /** Age, lifetime, start size, opacity. */
  private readonly life = new Float32Array(MAX * 4);
  private readonly seed = new Float32Array(MAX);
  private debt = 0;

  clear(): void {
    this.count = 0;
  }

  private spawn(at: Vec3, velocity: Vec3, lifetime: number, size: number, opacity: number): void {
    if (this.count === MAX) return;
    const i = this.count++;
    this.position.set(at, i * 3);
    this.velocity.set(velocity, i * 3);
    this.life.set([0, lifetime, size, opacity], i * 4);
    this.seed[i] = Math.random();
  }

  step(dt: number, wind: Vec3): void {
    const { position: p, velocity: v, life } = this;
    for (let i = 0; i < this.count; i++) {
      life[i * 4]! += dt;
      if (life[i * 4]! >= life[i * 4 + 1]!) {
        // The last one takes its place.
        const j = --this.count;
        p.copyWithin(i * 3, j * 3, j * 3 + 3);
        v.copyWithin(i * 3, j * 3, j * 3 + 3);
        life.copyWithin(i * 4, j * 4, j * 4 + 4);
        this.seed[i] = this.seed[j]!;
        i--;
        continue;
      }
      const drag = 1 - Math.exp(-1.1 * dt);
      for (let a = 0; a < 3; a++) {
        v[i * 3 + a]! += (wind[a]! * 0.7 - v[i * 3 + a]!) * drag - (a === 1 ? 7.5 * dt : 0);
        p[i * 3 + a]! += v[i * 3 + a]! * dt;
      }
    }
    for (let i = 0; i < this.count; i++) {
      const t = life[i * 4]! / life[i * 4 + 1]!;
      const o = i * FLOATS;
      this.data.set(p.subarray(i * 3, i * 3 + 3), o);
      this.data[o + 3] = life[i * 4 + 2]! * (1 + 2.2 * t);
      this.data[o + 4] = life[i * 4 + 3]! * Math.min(1, t * 8) * (1 - t) ** 1.3;
      this.data[o + 5] = this.seed[i]!;
    }
  }

  /** Spray where the bow cuts and slams into the water. */
  fromHull(vessel: Vessel, water: Surface, dt: number): void {
    const { length, beam } = vessel;
    const big = length / 150;
    const speed = Math.max(0, vessel.speed);
    const slam = Math.max(vessel.buoyancy.states[0]!.impact, vessel.buoyancy.states[1]!.impact);
    const force = clamp((slam - 1.2) / 5, 0, 1) * clamp(0.3 + speed / 10, 0, 1);
    const rate = 1500 * force + 110 * clamp((speed - 3) / 10, 0, 1);
    const number = Math.floor(rate * dt + Math.random());
    const scale = Math.sqrt(big);
    const v = vessel.body.velocity;
    for (let n = 0; n < number; n++) {
      const side = Math.random() < 0.5 ? -1 : 1;
      const along = -0.47 + 0.16 * Math.random();
      const at = vessel.at([side * beam * (0.1 + (along + 0.47) * 2.2), 0, along * length]);
      at[1] = water.height(at[0], at[2]) + 0.2 * scale;
      const out = vessel.at([side, 0, 0]).map((c, i) => c - vessel.origin[i]!) as Vec3;
      const up = (2.5 + 15 * force * Math.random()) * scale + 1;
      const sideways = (2 + 9 * force * Math.random()) * scale;
      this.spawn(
        at,
        [v[0] * 0.55 + out[0] * sideways, up, v[2] * 0.55 + out[2] * sideways],
        (0.8 + 1.7 * Math.random()) * (0.5 + 0.5 * scale),
        (0.7 + 2.6 * Math.random()) * (0.18 + 0.82 * big),
        0.16 + 0.4 * force,
      );
    }
  }

  fromRotor(x: number, z: number, clearance: number, water: Surface, dt: number): void {
    const strength = clamp(1 - clearance / 34, 0, 1);
    const number = Math.floor(320 * strength * dt + Math.random());
    for (let n = 0; n < number; n++) {
      const a = Math.random() * 2 * Math.PI;
      const r = 7 + 8 * Math.random();
      const at: Vec3 = [x + Math.cos(a) * r, 0, z + Math.sin(a) * r];
      at[1] = water.height(at[0], at[2]) + 0.2;
      this.spawn(at, [Math.cos(a) * 12, 1.5 + 2.5 * Math.random(), Math.sin(a) * 12], 0.7 + Math.random(), 1 + 1.4 * Math.random(), 0.22 * strength);
    }
  }

  /** Spindrift from breaking crests near the viewer. */
  fromCrests(eye: Vec3, wind: Vec3, hs: number, water: Surface, dt: number): void {
    const speed = Math.hypot(wind[0], wind[2]);
    const strength = clamp((speed - 15) / 16, 0, 1);
    this.debt = Math.min(200, this.debt + 1400 * strength * dt);
    for (; this.debt >= 1; this.debt--) {
      const a = Math.random() * 2 * Math.PI;
      const r = 12 + 210 * Math.sqrt(Math.random());
      const x = eye[0] + Math.cos(a) * r;
      const z = eye[2] + Math.sin(a) * r;
      const y = water.height(x, z);
      if (y < 0.22 * hs || water.lastFoam < 0.35) continue;
      this.spawn([x, y + 0.3, z], [wind[0] * 0.6, 1.5 + 2 * Math.random(), wind[2] * 0.6], 0.8 + 1.4 * Math.random(), 1.6 + 3.4 * Math.random(), 0.1 + 0.16 * strength);
    }
  }
}
