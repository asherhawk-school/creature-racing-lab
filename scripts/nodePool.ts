import { Worker } from 'node:worker_threads';
import { Pool } from '../src/learn/jobs.ts';

/** The same worker pool the browser uses, for training from the command line. */
export function nodePool(size: number): Pool {
  return new Pool(Array.from({ length: size }, () => {
    const worker = new Worker(new URL('./nodeWorker.ts', import.meta.url));
    return {
      send: (request) => worker.postMessage(request),
      onReply: (callback) => worker.on('message', callback),
      onError: (callback) => worker.on('error', callback),
      stop: () => void worker.terminate(),
    };
  }));
}
