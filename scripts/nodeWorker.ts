import { parentPort } from 'node:worker_threads';
import { initPhysics } from '../src/core/simulation.ts';
import { runJobs } from '../src/learn/jobs.ts';
import type { WorkRequest } from '../src/learn/jobs.ts';

const ready = initPhysics();
parentPort!.on('message', async ({ id, creature, jobs }: WorkRequest) => {
  await ready;
  parentPort!.postMessage({ id, results: runJobs(creature, jobs) });
});
