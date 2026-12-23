import { beforeAll, expect, test } from 'vitest';
import { CREATURES } from '../src/creatures/index.ts';
import { initPhysics } from '../src/core/simulation.ts';
import { biggestCreature } from './helpers.ts';
import { measureSpeed } from '../scripts/measureSpeed.ts';

beforeAll(initPhysics);

test.for([...CREATURES, biggestCreature()].map((c) => [c.name, c] as const))(
  '%s runs at least 50 times faster than real time on one core',
  { timeout: 60_000 },
  ([name, creature]) => {
    const speed = measureSpeed(creature);
    console.log(`${name}: ${speed.toFixed(0)}x real time`);
    expect(speed).toBeGreaterThanOrEqual(50);
  },
);
