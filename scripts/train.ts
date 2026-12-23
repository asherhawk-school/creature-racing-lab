/**
 * Trains a creature from the command line.
 * node scripts/train.ts <creature> <course> <generations> <seed> <workers>
 */
import { CREATURES } from '../src/creatures/index.ts';
import type { Subject } from '../src/learn/trainer.ts';
import { runGeneration, startTraining } from '../src/learn/trainer.ts';
import { nodePool } from './nodePool.ts';

const [name = 'Dog', subject = 'flat', generations = '100', seed = '1', workers = '4'] = process.argv.slice(2);
const creature = CREATURES.find((c) => c.name === name);
if (!creature) throw new Error(`No creature called ${name}. Try ${CREATURES.map((c) => c.name).join(', ')}.`);

const pool = nodePool(Number(workers));
const training = startTraining(creature, { subject: subject as Subject, seed: Number(seed) });
for (let g = 1; g <= Number(generations); g++) {
  const r = await runGeneration(training, pool.run);
  if (g % 10 === 0 || g === 1) {
    console.log(
      `${name} seed ${seed} gen ${g}: best ${r.best.toFixed(1)} middle ${r.middle.toFixed(1)} champion ${r.champion.toFixed(1)} m` +
      ` | step ${training.cma.sigma.toFixed(3)} hard ${training.difficulty.toFixed(2)} | ${training.seconds.toFixed(0)} s`,
    );
  }
}
console.log(`${name} seed ${seed} done: ${training.champion.distance.toFixed(1)} m in ${training.seconds.toFixed(0)} s, ${training.attempts} attempts, ${training.cheaters.length} cheaters, ${training.milestones.length} milestones`);
pool.stop();
