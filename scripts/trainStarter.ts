/**
 * Trains one starter on every course and keeps every champion it finds.
 * node scripts/trainStarter.ts <creature> <workers> <generations> [seed] [courses] [start from the run with this seed]
 * Generations is one number, or two such as 100,70: first flat, then the others.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { weightToGene } from '../src/core/brain.ts';
import type { Genes } from '../src/core/brain.ts';
import { COURSE_IDS } from '../src/core/courses.ts';
import type { CourseId } from '../src/core/courses.ts';
import { CREATURES } from '../src/creatures/index.ts';
import { runGeneration, startTraining } from '../src/learn/trainer.ts';
import { nodePool } from './nodePool.ts';

const [name = 'Dog', workers = '2', generations = '120', seed = '1', only, startSeed] = process.argv.slice(2);
const [onFlat = 120, onOthers = onFlat] = generations.split(',').map(Number);
const creature = CREATURES.find((c) => c.name === name)!;
const pool = nodePool(Number(workers));
const folder = new URL('../runs/brains/', import.meta.url);
mkdirSync(folder, { recursive: true });

interface Saved { generation: number; distance: number; genes: string }

/** The best brain that any earlier run found for a course. */
function bestFor(course: CourseId): Genes | undefined {
  const all = readdirSync(folder).filter((f) => f.startsWith(`${name}-${course}-`) && (!startSeed || course === 'flat' || f.endsWith(`-${startSeed}.json`)))
    .flatMap((f) => JSON.parse(readFileSync(new URL(f, folder), 'utf8')) as Saved[]);
  const best = all.sort((a, b) => b.distance - a.distance)[0];
  return best && Int8Array.from(Buffer.from(best.genes, 'base64'));
}

for (const course of COURSE_IDS.filter((c) => !only || only.split(',').includes(c) || (c === 'flat' && !bestFor('flat'))) as CourseId[]) {
  const file = new URL(`${name}-${course}-${seed}.json`, folder);
  if (existsSync(file)) continue;
  // Everyone learns to walk first. The other courses build on that.
  const from = course === 'flat' ? undefined : bestFor(course) ?? bestFor('flat');
  const training = startTraining(creature, { subject: course, level: 'race', seed: Number(seed), ...(from && { from }) });
  const saved: Saved[] = [];
  for (let g = 1; g <= (course === 'flat' ? onFlat : onOthers); g++) {
    await runGeneration(training, pool.run);
    const { genes, generation, distance } = training.champion;
    const keep = (g: Genes, far: number) => saved.push({ generation: training.cma.generation, distance: far, genes: Buffer.from(g.buffer).toString('base64') });
    if (generation === training.cma.generation) keep(genes, distance);
    // The middle of the search is often steadier over a whole race.
    else if (g % 5 === 0) keep(Int8Array.from(training.cma.mean, weightToGene), training.history.at(-1)!.middle);
    if (g % 10 === 0) {
      writeFileSync(file, JSON.stringify(saved));
      console.log(`${name} ${course} ${g}: ${distance.toFixed(1)} m, middle ${training.history.at(-1)!.middle.toFixed(1)}, hard ${training.difficulty.toFixed(2)}, ${training.seconds.toFixed(0)} s`);
    }
  }
  writeFileSync(file, JSON.stringify(saved));
}
pool.stop();
