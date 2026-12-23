import { parentPort } from 'node:worker_threads';
import { initPhysics } from '../src/core/simulation.ts';
import { doWork } from '../src/learn/jobs.ts';
import type { WorkRequest } from '../src/learn/jobs.ts';

const ready = initPhysics();
parentPort!.on('message', async (request: WorkRequest) => {
  await ready;
  parentPort!.postMessage(doWork(request));
});
