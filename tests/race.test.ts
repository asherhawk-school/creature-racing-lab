import { beforeAll, describe, expect, test } from 'vitest';
import { brainSize } from '../src/core/brain.ts';
import type { Genes } from '../src/core/brain.ts';
import { CONFIG } from '../src/core/config.ts';
import type { Creature } from '../src/core/creature.ts';
import { Race, runRace } from '../src/core/race.ts';
import type { RaceSetup } from '../src/core/race.ts';
import { createRandom } from '../src/core/random.ts';
import { initPhysics } from '../src/core/simulation.ts';
import { CREATURES } from '../src/creatures/index.ts';

beforeAll(initPhysics);

const randomGenes = (creature: Creature, seed: number): Genes => {
  const random = createRandom(seed);
  return Int8Array.from({ length: brainSize(creature) }, () => Math.floor(random() * 255) - 127);
};
const eight = (course: RaceSetup['course']): RaceSetup => ({
  course, level: 'race', seed: 1,
  entrants: Array.from({ length: 8 }, (_, i) => {
    const creature = CREATURES[i % CREATURES.length]!;
    return { creature, genes: randomGenes(creature, i) };
  }),
});

test('replaying a race with 8 creatures gives exactly the same result', () => {
  for (const course of ['flat', 'hurdles'] as const) {
    const prints = [0, 1].map(() => {
      const race = new Race(eight(course));
      for (let i = 0; i < 120 * 8; i++) race.step();
      const print = race.lanes.map((lane) => lane.runner.sim.fingerprint());
      const result = [print, race.order(), race.lanes.map((l) => [l.front, l.falls, l.state])];
      race.free();
      return result;
    });
    expect(prints[1]).toEqual(prints[0]);
  }
});

test('nobody is affected by who else is racing', () => {
  const setup = eight('hills');
  const together = runRace(setup).results;
  const alone = [0, 3, 5].map((i) => runRace({ ...setup, entrants: [setup.entrants[i]!] }).results[0]);
  expect(alone).toEqual([together[0], together[3], together[5]]);
});

describe('places', () => {
  /** A race whose lanes are set by hand. */
  const raceWith = (lanes: [time: number | null, best: number][]) => {
    const race = new Race({ ...eight('flat'), entrants: eight('flat').entrants.slice(0, lanes.length) });
    lanes.forEach(([time, best], i) => {
      const lane = race.lanes[i]!;
      lane.time = time;
      lane.best = lane.front = best;
      lane.state = time === null ? 'retired' : 'finished';
    });
    const order = race.order();
    race.free();
    return order;
  };

  test('finishers rank by time, and everybody else by distance', () => {
    expect(raceWith([[null, 40], [31.2, 100], [null, 90], [30.9, 100]])).toEqual([3, 1, 2, 0]);
  });

  test('a creature that finished beats one that got far', () => {
    expect(raceWith([[null, 99.9], [110, 100]])).toEqual([1, 0]);
  });
});

test('a creature that never moves gives up, and the race ends', () => {
  const worm = CREATURES[2]!;
  const summary = runRace({ course: 'flat', level: 'practice', seed: 1, entrants: [{ creature: worm, genes: new Int8Array(brainSize(worm)) }] });
  expect(summary.results[0]!.time).toBeNull();
  expect(summary.seconds).toBeLessThan(CONFIG.race.giveUpSeconds + 3);
});

test('a race needs 1 to 8 creatures', () => {
  const setup = eight('flat');
  expect(() => new Race({ ...setup, entrants: [] })).toThrow(RangeError);
  expect(() => new Race({ ...setup, entrants: [...setup.entrants, setup.entrants[0]!] })).toThrow(RangeError);
});
