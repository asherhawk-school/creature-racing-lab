import { describe, expect, test } from 'vitest';
import dog from '../src/creatures/dog.json';
import { CREATURES } from '../src/creatures/index.ts';
import { parseCreature, parseCreatureText, totalStrength, totalWeight } from '../src/core/creature.ts';
import { CONFIG } from '../src/core/config.ts';
import { biggestCreature } from './helpers.ts';

type Json = any; // Tests break files on purpose, so types would only get in the way.

/** Copies the dog, damages the copy, and returns the errors. */
function errorsAfter(change: (dog: Json) => void): string[] {
  const copy = structuredClone(dog) as Json;
  change(copy);
  const result = parseCreature(copy);
  return result.ok ? [] : result.errors;
}

test('all built-in creatures load and fit the budget', () => {
  expect(CREATURES.map((c) => c.name)).toEqual(['Dog', 'Biped', 'Worm', 'Frog', 'Crab', 'Gerald']);
  for (const creature of [...CREATURES, biggestCreature()]) {
    expect(totalWeight(creature)).toBeLessThanOrEqual(CONFIG.budget.weight);
    expect(totalStrength(creature)).toBeLessThanOrEqual(CONFIG.budget.strength);
  }
});

test('saving and loading a creature changes nothing', () => {
  for (const creature of CREATURES) {
    expect(parseCreatureText(JSON.stringify(creature))).toEqual({ ok: true, creature });
  }
});

describe('broken files are rejected with a clear message', () => {
  const cases: [string, (d: Json) => void, RegExp][] = [
    ['wrong format', (d) => { d.format = 2; }, /"format": 1/],
    ['no name', (d) => { d.name = ''; }, /needs a name/],
    ['too few limbs', (d) => { d.limbs = d.limbs.slice(0, 1); }, /2 to 12 limbs/],
    ['too many limbs', (d) => { d.limbs = Array(13).fill(d.limbs[0]); }, /2 to 12 limbs/],
    ['repeated limb id', (d) => { d.limbs[1].id = d.limbs[0].id; }, /both called/],
    ['limb too long', (d) => { d.limbs[4].to = [9, 0.65]; }, /m long/],
    ['limb of no length', (d) => { d.limbs[4].to = d.limbs[4].from; }, /m long/],
    ['limb too thick', (d) => { d.limbs[4].thickness = 5; }, /m thick/],
    ['feather-light limb', (d) => { d.limbs[4].weight = 0.01; }, /must weigh/],
    ['numbers stored as text', (d) => { d.limbs[4].thickness = '0.2'; }, /Limb 5 needs/],
    ['joint to a missing limb', (d) => { d.joints[0].b = 'wing'; }, /"wing", which does not exist/],
    ['joint to itself', (d) => { d.joints[0].b = 'body'; }, /two different limbs/],
    ['joint in mid air', (d) => { d.joints[0].at = [3, 3]; }, /does not touch/],
    ['joint used twice', (d) => { d.joints.push(d.joints[0]); }, /joined twice/],
    ['joint that starts outside its range', (d) => { d.joints[0].min = 5; }, /"min" from/],
    ['joint that cannot turn', (d) => { d.joints[0].min = 0; d.joints[0].max = 0; }, /at least 5 degrees/],
    ['loose limb', (d) => { d.joints.shift(); }, /Loose: "head"/],
    ['no muscles', (d) => { d.muscles = []; }, /1 to 16 muscles/],
    ['muscle in mid air', (d) => { d.muscles[0].aAt = [3, 3]; }, /does not touch/],
    ['muscle too strong', (d) => { d.muscles[0].strength = 1e6; }, /has strength/],
    ['muscle strength is not a number', (d) => { d.muscles[0].strength = NaN; }, /Muscle 1 needs/],
    ['too much total strength', (d) => { for (const m of d.muscles) m.strength = 1000; }, /limit is 6000 N/],
    ['too much total weight', (d) => { for (const l of d.limbs) l.thickness = 0.3; }, /limit is 60 kg/],
    ['foot pad on a missing limb', (d) => { d.footPads[0].limb = 'fin'; }, /"fin", which does not exist/],
    ['repeated foot pad', (d) => { d.footPads[1] = d.footPads[0]; }, /same place/],
  ];
  test.for(cases)('%s', ([, change, message]) => {
    expect(errorsAfter(change).join('\n')).toMatch(message);
  });

  test('a small mistake does not hide the others', () => {
    const errors = errorsAfter((d) => { d.name = ''; d.limbs[4].thickness = 5; });
    expect(errors.length).toBeGreaterThanOrEqual(2);
  });
});

test('nonsense never throws', () => {
  const nonsense: unknown[] = [
    null, undefined, 5, 'dog', [], {}, { format: 1 }, { limbs: 'many' },
    { format: 1, name: 'x', limbs: [null, 3], joints: [[]], muscles: [{}], footPads: {} },
    { format: 1, name: 'x', limbs: { length: 5 }, joints: null, muscles: true },
  ];
  for (const data of nonsense) expect(parseCreature(data).ok).toBe(false);
  for (const text of ['', '{', 'null', '[1,2', '{"format":1}']) {
    expect(parseCreatureText(text).ok).toBe(false);
  }
});

test('randomly damaged files are either refused or safe', () => {
  const values = [null, -1, 0, 1e9, 'x', [], {}, true, [0, 0], Infinity];
  let count = 0;
  const damage = (node: Json, root: Json): void => {
    for (const key of Object.keys(node)) {
      const old = node[key];
      for (const value of values) {
        node[key] = value;
        expect(() => parseCreature(root)).not.toThrow();
        count++;
      }
      node[key] = old;
      if (typeof old === 'object' && old !== null) damage(old, root);
    }
  };
  const copy = structuredClone(dog);
  damage(copy, copy);
  expect(count).toBeGreaterThan(1000);
});
