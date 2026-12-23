import { initPhysics } from '../core/simulation.ts';
import { doWork } from './jobs.ts';
import type { WorkRequest } from './jobs.ts';

const ready = initPhysics();

self.onmessage = async ({ data }: MessageEvent<WorkRequest>) => {
  await ready;
  self.postMessage(doWork(data));
};
