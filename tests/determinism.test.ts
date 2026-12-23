import { readFileSync, readdirSync } from 'node:fs';
import { beforeAll, describe, expect, test } from 'vitest';
import { CREATURES } from '../src/creatures/index.ts';
import { COURSE_IDS, LEVELS, buildTrack, raceTrack } from '../src/core/courses.ts';
import type { CourseId, Level } from '../src/core/courses.ts';
import { RandomMuscles, stepsPerDecision } from '../src/core/randomMuscles.ts';
import { Simulation, initPhysics } from '../src/core/simulation.ts';
import { shake } from './helpers.ts';

beforeAll(initPhysics);

describe.for(CREATURES.map((c) => [c.name, c] as const))('%s', ([, creature]) => {
  test('the same inputs give the same final position, bit for bit', () => {
    const first = shake(creature, 30, { seed: 3 });
    const second = shake(creature, 30, { seed: 3 });
    expect(second.fingerprint).toBe(first.fingerprint);
  });

  test('different inputs give a different final position', () => {
    expect(shake(creature, 5, { seed: 3 }).fingerprint)
      .not.toBe(shake(creature, 5, { seed: 4 }).fingerprint);
  });
});

test('creatures simulated side by side do not disturb each other', () => {
  const alone = CREATURES.map((c) => shake(c, 5, { seed: 9 }).fingerprint);
  const sims = CREATURES.map((c) => new Simulation(c));
  const drivers = sims.map((sim) => new RandomMuscles(9, sim.muscleCount));
  for (let d = 0; d < 5 * 30; d++) {
    sims.forEach((sim, i) => {
      drivers[i]!.decide(sim);
      for (let k = 0; k < stepsPerDecision(sim); k++) sim.step();
    });
  }
  expect(sims.map((sim) => sim.fingerprint())).toEqual(alone);
  sims.forEach((sim) => sim.free());
});

/**
 * These codes were recorded once. They must be the same on every computer and
 * in every browser, or shared races will not match. Changing the physics or a
 * creature changes them, and then they need recording again on purpose.
 */
test('results match the recorded ones', () => {
  const codes = Object.fromEntries(
    CREATURES.map((c) => [c.name, shake(c, 20, { seed: 1 }).fingerprint]),
  );
  expect(codes).toMatchSnapshot();
});

test('core code avoids math that differs between browsers', () => {
  const folder = new URL('../src/core/', import.meta.url);
  const exact = new Set(['sqrt', 'abs', 'min', 'max', 'floor', 'ceil', 'round', 'trunc', 'sign', 'imul', 'fround']);
  const unsafe: string[] = [];
  for (const file of readdirSync(folder)) {
    // Comments may name the unsafe functions, so leave them out.
    const code = readFileSync(new URL(file, folder), 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, '');
    for (const [, name] of code.matchAll(/\bMath\.(\w+)/g)) {
      if (!exact.has(name!)) unsafe.push(`${file}: Math.${name}`);
    }
    if (/\*\*/.test(code)) unsafe.push(`${file}: **`);
  }
  expect(unsafe).toEqual([]);
});

test('every official course still has the same ground', () => {
  const print = (course: CourseId, level: Level) => {
    const { x, y, friction } = buildTrack(raceTrack(course, level));
    // Exact bits, not rounded text.
    const bytes = new Uint8Array(Float64Array.from([...x, ...y, friction ?? -1]).buffer);
    let hash = 0x811c9dc5;
    for (const b of bytes) hash = Math.imul(hash ^ b, 0x01000193);
    return (hash >>> 0).toString(16).padStart(8, '0');
  };
  expect(COURSE_IDS.map((course) => `${course} ${LEVELS.map((level) => print(course, level)).join(' ')}`)).toMatchSnapshot();
});
