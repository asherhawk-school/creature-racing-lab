import { beforeAll, describe, expect, test } from 'vitest';
import { brainSize } from '../src/core/brain.ts';
import type { Genes } from '../src/core/brain.ts';
import { decodeCreature, encodeCreature } from '../src/core/code.ts';
import { CONFIG } from '../src/core/config.ts';
import { parseCreature, totalStrength, totalWeight } from '../src/core/creature.ts';
import type { Creature } from '../src/core/creature.ts';
import { changeLimb } from '../src/core/edit.ts';
import { Race } from '../src/core/race.ts';
import { createRandom } from '../src/core/random.ts';
import { initPhysics } from '../src/core/simulation.ts';
import { CREATURES } from '../src/creatures/index.ts';
import { biggestCreature } from './helpers.ts';

beforeAll(initPhysics);

const randomGenes = (creature: Creature, seed: number): Genes => {
  const random = createRandom(seed);
  return Int8Array.from({ length: brainSize(creature) }, () => Math.floor(random() * 255) - 127);
};
const read = (code: string) => {
  const result = decodeCreature(code);
  if (!result.ok) throw new Error(result.error);
  return result;
};

describe.for([...CREATURES, biggestCreature()].map((c) => [c.name, c] as const))('%s', ([, creature]) => {
  test('races exactly the same after a trip through a code', () => {
    const genes = randomGenes(creature, 4);
    const copy = read(encodeCreature(creature, genes));
    expect(copy.genes).toEqual(genes);
    expect(copy.samePhysics).toBe(true);
    expect(copy.creature.name).toBe(creature.name);
    const prints = [{ creature, genes }, { creature: copy.creature, genes: copy.genes! }].map((entrant) => {
      const race = new Race({ course: 'hills', level: 'race', seed: 1, entrants: [entrant] });
      for (let i = 0; i < 120 * 10; i++) race.step();
      const print = race.lanes[0]!.runner.sim.fingerprint();
      race.free();
      return print;
    });
    expect(prints[1]).toBe(prints[0]);
  });
});

test('codes are short enough to paste in a message', () => {
  const lengths = CREATURES.map((c) => encodeCreature(c, randomGenes(c, 1)).length);
  expect(Math.max(...lengths)).toBeLessThan(1300);
  expect(lengths.reduce((a, b) => a + b) / lengths.length).toBeLessThan(1050);
});

test('custom weights, looks, odd names and missing brains survive', () => {
  const look = { color: 9, pattern: 3, eyes: 4, hat: 7 };
  const made = parseCreature({ ...changeLimb(CREATURES[0]!, 'head', { weight: 3.3 }), name: 'Żółw 🐢 <b>', look });
  if (!made.ok) throw new Error(made.errors.join());
  const copy = read(encodeCreature(made.creature, null));
  expect(copy.genes).toBeNull();
  expect(copy.creature.name).toBe('Żółw 🐢 <b>');
  expect(copy.creature.look).toEqual(look);
  expect(copy.creature.limbs.find((l) => l.weight)?.weight).toBe(3.3);
});

test('a code can arrive with words around it or split over lines', () => {
  const code = encodeCreature(CREATURES[1]!, randomGenes(CREATURES[1]!, 2));
  const plain = read(code);
  expect(read(`Try to beat this one:\n${code}\nGood luck!`)).toEqual(plain);
  expect(read(code.replace(/(.{70})/g, '$1\n'))).toEqual(plain);
  expect(read(`${code}.`)).toEqual(plain);
});

describe('bad codes', () => {
  const legal = (creature: Creature) =>
    totalWeight(creature) <= CONFIG.budget.weight && totalStrength(creature) <= CONFIG.budget.strength && parseCreature(creature).ok;

  test('get a clear message', () => {
    const code = encodeCreature(CREATURES[0]!, randomGenes(CREATURES[0]!, 1));
    const error = (text: string) => {
      const result = decodeCreature(text);
      return result.ok ? 'fine' : result.error;
    };
    expect(error('')).toMatch(/start with CR1/);
    expect(error('hello there')).toMatch(/start with CR1/);
    expect(error('CR1')).toMatch(/damaged/);
    expect(error(code.slice(0, 500))).toMatch(/damaged/);
    expect(error(code.slice(0, 40) + (code[40] === 'A' ? 'B' : 'A') + code.slice(41))).toMatch(/damaged/);
    expect(error('x'.repeat(1e6))).toMatch(/too long/);
  });

  test('of random letters never crash', () => {
    const random = createRandom(7);
    const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/ -_\n\u{1F422}é';
    for (let i = 0; i < 20_000; i++) {
      let text = random() < 0.8 ? 'CR1' : '';
      for (let k = Math.floor(random() * 300); k > 0; k--) text += letters[Math.floor(random() * letters.length)];
      const result = decodeCreature(text);
      if (result.ok) expect(legal(result.creature)).toBe(true);
    }
  });

  test('with a valid checksum but edited contents are checked like any file', () => {
    // Somebody determined could repair the checksum after an edit, so do that here.
    const random = createRandom(11);
    let accepted = 0;
    for (let i = 0; i < 20_000; i++) {
      const start = CREATURES[i % CREATURES.length]!;
      const code = encodeCreature(start, null);
      const bytes = Uint8Array.from(atob(code.slice(3).padEnd(Math.ceil((code.length - 3) / 4) * 4, '=')), (c) => c.charCodeAt(0));
      const end = bytes.length - 2;
      for (let k = 1 + Math.floor(random() * 3); k > 0; k--) bytes[Math.floor(random() * end)] = Math.floor(random() * 256);
      let hash = 0x811c9dc5;
      for (let k = 0; k < end; k++) hash = Math.imul(hash ^ bytes[k]!, 0x01000193);
      const sum = ((hash >>> 16) ^ hash) & 0xffff;
      bytes[end] = sum >> 8;
      bytes[end + 1] = sum & 255;
      const result = decodeCreature(`CR1${btoa(String.fromCharCode(...bytes)).replace(/=+$/, '')}`);
      if (!result.ok) continue;
      accepted++;
      expect(legal(result.creature)).toBe(true);
    }
    // Many edits are harmless, such as a new color or a foot moved a little.
    expect(accepted).toBeGreaterThan(100);
  });
});
