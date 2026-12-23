/**
 * Trains one starter on every course and keeps every champion it finds.
 * node scripts/trainStarter.ts <creature> <workers> <generations> [seed] [courses]
 * Generations is one number, or two such as 100,70: first flat, then the others.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import type { Genes } from '../src/core/brain.ts';
import { COURSE_IDS } from '../src/core/courses.ts';
import type { CourseId } from '../src/core/courses.ts';
import { CREATURES } from '../src/creatures/index.ts';
import { runGeneration, startTraining } from '../src/learn/trainer.ts';
import { nodePool } from './nodePool.ts';

const [name = 'Dog', workers = '2', generations = '120', seed = '1', only] = process.argv.slice(2);
const [onFlat = 120, onOthers = onFlat] = generations.split(',').map(Number);
/** Smaller than when learning to walk, because it starts from a good brain. */
const OTHERS_POPULATION = 32;
const creature = CREATURES.find((c) => c.name === name)!;
const pool = nodePool(Number(workers));
const folder = new URL('../runs/brains/', import.meta.url);
mkdirSync(folder, { recursive: true });

let walk: Genes | undefined;
for (const course of COURSE_IDS.filter((c) => c === 'flat' || !only || only.split(',').includes(c)) as CourseId[]) {
  const file = new URL(`${name}-${course}-${seed}.json`, folder);
  if (existsSync(file)) {
    // Carry on where an earlier run stopped.
    if (course === 'flat') walk = Int8Array.from(Buffer.from(JSON.parse(readFileSync(file, 'utf8')).at(-1).genes, 'base64'));
    continue;
  }
  // Everyone learns to walk first. The other courses build on that.
  const training = startTraining(creature, { subject: course, level: 'race', seed: Number(seed), ...(walk && { from: walk, population: OTHERS_POPULATION }) });
  const champions = [];
  for (let g = 1; g <= (course === 'flat' ? onFlat : onOthers); g++) {
    await runGeneration(training, pool.run);
    const { genes, generation, distance } = training.champion;
    if (generation === training.cma.generation) champions.push({ generation, distance, genes: Buffer.from(genes.buffer).toString('base64') });
    if (g % 10 === 0) console.log(`${name} ${course} ${g}: ${distance.toFixed(1)} m, middle ${training.history.at(-1)!.middle.toFixed(1)}, hard ${training.difficulty.toFixed(2)}`);
  }
  if (course === 'flat') walk = training.champion.genes;
  writeFileSync(file, JSON.stringify(champions));
  console.log(`${name} ${course}: ${training.champion.distance.toFixed(1)} m, middle ${training.history.at(-1)!.middle.toFixed(1)}, hard ${training.difficulty.toFixed(2)}, ${champions.length} champions, ${training.seconds.toFixed(0)} s`);
}
pool.stop();
