import { expect, test } from 'vitest';
import { Lightning } from '../weather/lightning';

test('strikes only when active, and thunder follows at the speed of sound', () => {
  const quiet = new Lightning();
  for (let t = 0; t < 30; t += 0.02) {
    expect(quiet.step(0.02, false, 0)).toEqual([]);
    expect(quiet.flash).toBe(0);
  }
  const storm = new Lightning();
  const struck: { at: number; distance: number }[] = [];
  const heard: { at: number; distance: number }[] = [];
  let last = storm.strike;
  for (let t = 0; t < 60; t += 0.02) {
    for (const distance of storm.step(0.02, true, 0)) heard.push({ at: t, distance });
    if (storm.strike && storm.strike !== last) struck.push({ at: t, distance: storm.strike.distance });
    last = storm.strike;
    expect(storm.flash >= 0 && storm.flash <= 1).toBe(true);
  }
  expect(struck.length).toBeGreaterThan(5);
  const sound = heard.find((h) => h.distance === struck[0]!.distance)!;
  expect(sound.at - struck[0]!.at).toBeCloseTo(struck[0]!.distance / 340, 1);
});

test('never flashes more than three times in a second', () => {
  const storm = new Lightning();
  const rises: number[] = [];
  let before = 0;
  let rising = false;
  for (let t = 0; t < 120; t += 0.01) {
    storm.step(0.01, true, 0);
    if (storm.flash > before + 0.05 && !rising) rises.push(t);
    rising = storm.flash > before;
    before = storm.flash;
  }
  for (let i = 3; i < rises.length; i++) expect(rises[i]! - rises[i - 3]!).toBeGreaterThan(1);
});
