import { CREATURES } from '../src/creatures/index.ts';
import { initPhysics } from '../src/core/simulation.ts';
import { biggestCreature } from '../tests/helpers.ts';
import { measureSpeed } from './measureSpeed.ts';

await initPhysics();
for (const creature of [...CREATURES, biggestCreature()]) {
  console.log(`${creature.name.padEnd(8)} ${measureSpeed(creature).toFixed(0)}x real time on one core`);
}
