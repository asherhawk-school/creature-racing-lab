import { beforeAll, describe, expect, test } from 'vitest';
import { runAttempt } from '../src/core/attempt.ts';
import { brainSize, geneToWeight, senseCount, senseNames, weightToGene } from '../src/core/brain.ts';
import { CONFIG } from '../src/core/config.ts';
import { COURSE_IDS, LEVELS, buildTrack, raceLength, raceTrack } from '../src/core/courses.ts';
import { squash } from '../src/core/dmath.ts';
import { initPhysics } from '../src/core/simulation.ts';
import { groundHeight } from '../src/core/terrain.ts';
import { CREATURES } from '../src/creatures/index.ts';
import { askCma, startCma, tellCma } from '../src/learn/cma.ts';
import { runJobs } from '../src/learn/jobs.ts';
import type { RunJobs } from '../src/learn/jobs.ts';
import { runGeneration, startTraining } from '../src/learn/trainer.ts';

beforeAll(initPhysics);

const dog = CREATURES[0]!;
const here: RunJobs = async (creature, jobs) => runJobs(creature, jobs);

describe('evolution strategy', () => {
  test('finds the best point of a simple stretched bowl', () => {
    const goal = Float64Array.from({ length: 40 }, (_, i) => Math.sin(i));
    const state = startCma(40, 0.5, 1);
    const score = (x: Float64Array) => -x.reduce((sum, v, i) => sum + (1 + i) * (v - goal[i]!) ** 2, 0);
    const first = score(state.mean);
    for (let g = 0; g < 200; g++) {
      const population = askCma(state, 24);
      tellCma(state, population, population.map(score));
    }
    expect(score(state.mean)).toBeGreaterThan(first / 1000);
  });

  test('gives the same numbers for the same seed', () => {
    expect(askCma(startCma(10, 1, 5), 3)).toEqual(askCma(startCma(10, 1, 5), 3));
    expect(askCma(startCma(10, 1, 5), 3)).not.toEqual(askCma(startCma(10, 1, 6), 3));
  });
});

describe('brain', () => {
  test('has the size the plan expects', () => {
    const inputs = senseCount(dog);
    expect(senseNames(dog)).toHaveLength(inputs);
    expect(brainSize(dog)).toBe(1 + (inputs + 1) * 16 + 17 * dog.muscles.length);
  });

  test('stores each number as one byte without drifting', () => {
    for (let gene = -127; gene <= 127; gene++) expect(weightToGene(geneToWeight(gene))).toBe(gene);
    expect(weightToGene(1e9)).toBe(127);
  });

  test('a brain made for another body is refused', () => {
    expect(() => runAttempt(dog, new Int8Array(5))).toThrow(RangeError);
  });

  test('squash follows tanh', () => {
    for (let x = -6; x <= 6; x += 0.01) expect(Math.abs(squash(x) - Math.tanh(x))).toBeLessThan(0.002);
  });
});

describe('tracks', () => {
  test('the same track always gives the same ground, and it is well formed', () => {
    for (const course of COURSE_IDS) for (const level of LEVELS) {
      const track = raceTrack(course, level);
      const ground = buildTrack(track);
      expect(buildTrack(track)).toEqual(ground);
      expect(ground.x.length).toBe(ground.y.length);
      for (let i = 1; i < ground.x.length; i++) expect(ground.x[i]!).toBeGreaterThanOrEqual(ground.x[i - 1]!);
      if (ground.x.length > 0) expect(ground.x.at(-1)!).toBeGreaterThan(raceLength(course, level) + 10);
      expect(groundHeight(ground, 0)).toBe(0);
      expect(groundHeight(ground, NaN)).toBe(0);
    }
  });

  test('another seed gives other ground', () => {
    expect(buildTrack(raceTrack('hills', 'race', 1))).not.toEqual(buildTrack(raceTrack('hills', 'race', 2)));
  });

  test('ice has about a tenth of the normal grip', () => {
    expect(buildTrack(raceTrack('ice', 'race')).friction).toBeCloseTo(CONFIG.ground.friction / 10, 5);
  });
});

describe('training', () => {
  test('is repeatable, improves, and survives being saved halfway', { timeout: 300_000 }, async () => {
    const short = { subject: 'flat', seed: 3, population: 12 } as const;
    const whole = startTraining(dog, short);
    for (let g = 0; g < 4; g++) await runGeneration(whole, here);
    const half = startTraining(dog, short);
    for (let g = 0; g < 2; g++) await runGeneration(half, here);
    const loaded = structuredClone(half);
    for (let g = 0; g < 2; g++) await runGeneration(loaded, here);

    expect(loaded.history).toEqual(whole.history);
    expect(loaded.champion.genes).toEqual(whole.champion.genes);
    expect(whole.history).toHaveLength(4);
    expect(whole.champion.distance).toBeGreaterThan(0.1);
    expect(whole.snapshots.map((s) => s.generation)).toEqual([1]);
  });

  test('more training starts from the brain it already has', async () => {
    const first = startTraining(dog, { seed: 3, population: 8 });
    for (let g = 0; g < 2; g++) await runGeneration(first, here);
    const next = startTraining(dog, { subject: 'hills', seed: 4, population: 8, from: first.champion.genes });
    expect(next.champion.genes).toEqual(first.champion.genes);
    await runGeneration(next, here);
    expect(next.milestones[0]!.generation).toBe(0);
  });
});

describe('training ground', () => {
  /** Runs generations in which every attempt goes the same distance. */
  const after = async (subject: 'hills' | 'flat', distances: number[]) => {
    const training = startTraining(CREATURES[0]!, { subject, population: 4 });
    const seen: number[] = [];
    for (const distance of distances) {
      await runGeneration(training, async (_, jobs) => jobs.map(() => ({ score: distance, distance, seconds: 10, ending: 'time' as const })));
      seen.push(training.difficulty);
    }
    return seen;
  };

  test('gets harder while the creature copes, up to the race level', async () => {
    const seen = await after('hills', Array.from({ length: 40 }, () => 12));
    expect(seen[0]).toBeGreaterThan(0);
    expect(seen.at(-1)).toBe(0.7);
  });

  test('gets easier again when it is too hard to learn from', async () => {
    const seen = await after('hills', [...Array.from({ length: 10 }, () => 12), 2, 2, 2]);
    expect(seen.at(-1)).toBeLessThan(seen[9]!);
  });

  test('gives a slow creature a goal it can reach', async () => {
    // A worm that manages 6 m at best has done well with 4.5 m.
    expect((await after('hills', [6, 4.5, 4.5]))[2]).toBeGreaterThan((await after('hills', [6, 4.5, 3]))[2]!);
  });

  test('stays flat on the flat course', async () => {
    expect(await after('flat', [20, 20])).toEqual([0, 0]);
  });
});
