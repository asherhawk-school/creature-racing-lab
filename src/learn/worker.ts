import { initPhysics } from '../core/simulation.ts';
import { runJobs } from './jobs.ts';
import type { WorkRequest } from './jobs.ts';

const ready = initPhysics();

self.onmessage = async ({ data }: MessageEvent<WorkRequest>) => {
  await ready;
  self.postMessage({ id: data.id, results: runJobs(data.creature, data.jobs) });
};
