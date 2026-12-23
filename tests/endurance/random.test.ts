import { beforeAll, expect, test } from 'vitest';
import { initPhysics } from '../../src/core/simulation.ts';
import { randomCreature, shake } from '../helpers.ts';

beforeAll(initPhysics);

test('60 random legal creatures all stay in one piece', { timeout: 300_000 }, () => {
  const broken: number[] = [];
  for (let seed = 0; seed < 60; seed++) {
    if (!shake(randomCreature(seed), 20, { seed }).alwaysOk) broken.push(seed);
  }
  expect(broken).toEqual([]);
});
