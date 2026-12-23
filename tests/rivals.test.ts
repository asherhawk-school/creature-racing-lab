import { beforeAll, describe, expect, test } from 'vitest';
import { RIVALS, SKILLS, fromBase64, rivalCreature, rivalGenes } from '../src/app/rivals.ts';
import { brainSize } from '../src/core/brain.ts';
import type { Genes } from '../src/core/brain.ts';
import { COURSE_IDS, courseSpeed } from '../src/core/courses.ts';
import type { CourseId } from '../src/core/courses.ts';
import { runRace } from '../src/core/race.ts';
import type { RaceResult } from '../src/core/race.ts';
import { initPhysics } from '../src/core/simulation.ts';
import { CREATURES } from '../src/creatures/index.ts';
import trained from '../src/creatures/trained.json' with { type: 'json' };

/**
 * The stored brains only work with the physics they were trained on. If this
 * fails after a physics change, train and pick the rivals again.
 */
const BRAINS = trained as unknown as Record<string, Record<CourseId, string[]>>;
const best = new Map<CourseId, { name: string; result: RaceResult }[]>();

beforeAll(async () => {
  await initPhysics();
  for (const course of COURSE_IDS) {
    // Lanes do not touch each other, so all six can share one race.
    const entrants = CREATURES.map((creature) => ({ creature, genes: fromBase64(BRAINS[creature.name]![course].at(-1)!) }));
    const { results } = runRace({ course, level: 'race', seed: 1, entrants });
    best.set(course, CREATURES.map(({ name }, i) => ({ name, result: results[i]! })));
  }
}, 300_000);

const winner = (course: CourseId) =>
  best.get(course)!.toSorted((a, b) => courseSpeed(course, 'race', b.result) - courseSpeed(course, 'race', a.result))[0]!;

test('every rival has a brain that fits its body, on every course and at every skill', () => {
  for (const rival of RIVALS) {
    for (const course of COURSE_IDS) {
      const brains: Genes[] = SKILLS.map((skill) => rivalGenes(rival, course, skill));
      for (const genes of brains) {
        expect(genes.length).toBe(brainSize(rivalCreature(rival)));
        expect(genes.some((g) => g !== 0)).toBe(true);
      }
    }
  }
});

describe('courses (stage 5)', () => {
  test('at least one starter finishes every course', () => {
    const complete = CREATURES.filter(({ name }) =>
      COURSE_IDS.every((course) => best.get(course)!.find((b) => b.name === name)!.result.time !== null));
    expect(complete.map((c) => c.name)).not.toEqual([]);
  });

  test('the best creature is different on at least three courses', () => {
    expect(new Set(COURSE_IDS.map((course) => winner(course).name)).size).toBeGreaterThanOrEqual(3);
  });
});
