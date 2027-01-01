import { describe, expect, test } from 'vitest';
import { bearing, beaufortToKnots, KNOT } from '../weather/weather';
import { Cascade, CASCADES } from '../ocean/field';
import { Surface, type Water } from '../ocean/surface';
import { rotate, type Quat, type Vec3 } from '../math';
import { Destroyer } from '../vessels/destroyer';
import { Helicopter } from '../vessels/helicopter';
import type { Controls, Vessel } from '../vessels/vessel';
import { sailForce, Yacht } from '../vessels/yacht';

const flat: Water = { height: () => 0 };
const idle: Controls = { drive: 0, steer: 0, climb: 0 };
const calm: Vec3 = [0, 0, 0];
const DT = 1 / 60;

function run(vessel: Vessel, seconds: number, controls: Partial<Controls> = {}, wind = calm, water = flat): void {
  for (let t = 0; t < seconds; t += DT) vessel.step(DT, water, { ...idle, ...controls }, wind);
}

function afloat<T extends Vessel>(vessel: T): T {
  vessel.place(0, 0, 0, flat);
  return vessel;
}

const finite = (v: Vessel): boolean =>
  [...v.body.position, ...v.body.velocity, ...v.body.spin, ...v.body.orientation].every(Number.isFinite);

/** Turns the hull about its own long axis, starboard down. */
function heel(vessel: Vessel, degrees: number): void {
  const a = (-degrees * Math.PI) / 360;
  vessel.body.orientation = [0, 0, Math.sin(a), Math.cos(a)] as Quat;
}

describe('Archimedes buoyancy', () => {
  test.each([new Destroyer(), new Yacht()])('$name floats at its design waterline', (vessel) => {
    afloat(vessel);
    vessel.body.position[1] += 0.25 * (vessel.length > 50 ? 6 : 1);
    run(vessel, 60);
    expect(vessel.buoyancy.load).toBeCloseTo(1, 3);
    expect(Math.abs(vessel.telemetry().heave)).toBeLessThan(0.02);
    expect(Math.abs(vessel.telemetry().roll)).toBeLessThan(0.1);
    expect(Math.abs(vessel.telemetry().pitch)).toBeLessThan(1);
    expect(Math.hypot(...vessel.body.velocity)).toBeLessThan(0.01);
  });

  test.each([new Destroyer(), new Yacht()])('$name rights itself after heeling 20° either way', (vessel) => {
    for (const angle of [20, -20]) {
      afloat(vessel);
      heel(vessel, angle);
      expect(vessel.telemetry().roll).toBeCloseTo(angle, 5);
      vessel.step(1 / 120, flat, idle, calm);
      // Spin about +z lifts starboard, so it must have the sign of the heel.
      expect(Math.sign(vessel.body.spin[2])).toBe(Math.sign(angle));
      run(vessel, 60);
      expect(Math.abs(vessel.telemetry().roll)).toBeLessThan(0.5);
    }
  });

  test('a ditched helicopter floats', () => {
    const heli = afloat(new Helicopter());
    heli.buoyancy.begin(heli.body, flat, DT);
    heli.body.position[1] = 1.6 - 0.5;
    heli.buoyancy.apply(heli.body, flat);
    expect(heli.buoyancy.load).toBeCloseTo(1, 5);
  });

  test.each([5, 9, 12])('ships stay upright and finite in Beaufort %i seas', (beaufort) => {
    const knots = beaufortToKnots(beaufort);
    const wind: Vec3 = [0.6 * knots * KNOT, 0, 0.8 * knots * KNOT];
    const cascades = Array.from({ length: CASCADES }, (_, i) => new Cascade(128, i));
    const patches = cascades.map((c) => {
      c.setSea({ wind: knots * KNOT, dirX: 0.6, dirZ: 0.8 });
      return { size: 128, length: c.length, displacement: new Float32Array(4 * 128 ** 2) };
    });
    const scratch = new Float32Array(4 * 128 ** 2);
    const water = new Surface(patches);
    const advance = (i: number): void => cascades.forEach((c, k) => c.step(i / 30, 1 / 30, 1.25, patches[k]!.displacement, scratch));
    advance(0);
    const vessels = [new Destroyer(), new Yacht(), new Helicopter()];
    vessels.forEach((v, i) => v.place(i * 120, 0, i, water));
    const most = { pitch: 0, roll: 0, off: 0 };
    for (let i = 1; i <= 900; i++) {
      advance(i);
      for (const v of vessels) {
        v.step(1 / 30, water, { drive: 1, steer: i > 300 && i < 500 ? 0.6 : 0, climb: 0 }, wind);
        expect(finite(v)).toBe(true);
        const t = v.telemetry();
        most.pitch = Math.max(most.pitch, Math.abs(t.pitch));
        most.roll = Math.max(most.roll, Math.abs(t.roll));
        if (v.id !== 'helicopter') most.off = Math.max(most.off, Math.abs(v.origin[1] - water.height(v.origin[0], v.origin[2])));
        else expect(v.origin[1]).toBeGreaterThan(water.height(v.origin[0], v.origin[2]) + 1);
      }
    }
    expect(most.pitch).toBeLessThan(50);
    expect(most.roll).toBeLessThan(65);
    expect(most.off).toBeLessThan(9);
  });
});

describe('vessel handling', () => {
  test('the destroyer reaches about 33 knots and turns to the side of its rudder', () => {
    const ship = afloat(new Destroyer());
    run(ship, 120, { drive: 1 });
    expect(ship.telemetry().knots).toBeGreaterThan(30);
    expect(ship.telemetry().knots).toBeLessThan(35);
    expect(ship.body.position[2]).toBeLessThan(-1000);
    run(ship, 15, { drive: 1, steer: 1 });
    expect(ship.telemetry().heading).toBeGreaterThan(15);
    expect(ship.telemetry().heading).toBeLessThan(120);
    // A ship leans out of its turn.
    expect(ship.telemetry().roll).toBeLessThan(-0.5);
  });

  test('the destroyer backs up, and does not turn when stopped', () => {
    const ship = afloat(new Destroyer());
    run(ship, 10, { steer: 1 });
    expect(Math.abs(ship.heading)).toBeLessThan(0.01);
    run(ship, 60, { drive: -1 });
    expect(ship.speed).toBeLessThan(-2);
  });

  test('the yacht sails across the wind, heels to leeward and steers', () => {
    const yacht = afloat(new Yacht());
    const wind: Vec3 = [20 * KNOT, 0, 0];
    run(yacht, 40, { drive: 1 }, wind);
    expect(yacht.telemetry().knots).toBeGreaterThan(10);
    expect(yacht.telemetry().roll).toBeGreaterThan(4);
    expect(yacht.telemetry().roll).toBeLessThan(40);
    expect(yacht.sailSide).toBeGreaterThan(0.9);
    const before = yacht.heading;
    run(yacht, 2, { drive: 1, steer: -1 }, wind);
    expect(yacht.heading).toBeLessThan(before - 0.2);
  });

  test('sails give nothing straight into the wind and most across it', () => {
    expect(sailForce(0).drive).toBe(0);
    expect(sailForce(1.7).drive).toBeGreaterThan(sailForce(Math.PI).drive);
    expect(sailForce(1.7).drive).toBeGreaterThan(sailForce(0.7).drive);
  });

  test('the helicopter hovers, flies, banks into turns and climbs', () => {
    const heli = afloat(new Helicopter());
    run(heli, 10);
    const hover = heli.body.position[1];
    expect(heli.telemetry().knots).toBeLessThan(1);
    run(heli, 15, { drive: 1 });
    expect(heli.telemetry().knots).toBeGreaterThan(50);
    expect(heli.telemetry().pitch).toBeLessThan(0);
    expect(Math.abs(heli.body.position[1] - hover)).toBeLessThan(6);
    run(heli, 1.5, { drive: 1, steer: 1 });
    expect(heli.telemetry().roll).toBeGreaterThan(8);
    expect(heli.heading).toBeGreaterThan(0.5);
    run(heli, 4, { climb: 1 });
    expect(heli.body.position[1]).toBeGreaterThan(hover + 15);
    run(heli, 30, { climb: -1 });
    expect(heli.clearance).toBeGreaterThan(5);
  });

  test('bearings point north at −z and east at +x', () => {
    expect(bearing(0)[1]).toBeCloseTo(-1);
    expect(bearing(90)[0]).toBeCloseTo(1);
    const ship = new Destroyer();
    ship.place(0, 0, Math.PI / 2, flat);
    expect(rotate(ship.body.orientation, [0, 0, -1])[0]).toBeCloseTo(1);
  });
});
