import { Pool } from './jobs.ts';
// Inline: a page opened straight from a folder may not load a worker from another file.
import LearnWorker from './worker.ts?worker&inline';

/** One worker per CPU core, but always leaving one core for the picture. */
export function browserPool(): Pool {
  const size = Math.max(1, (navigator.hardwareConcurrency || 4) - 1);
  return new Pool(Array.from({ length: size }, () => {
    const worker = new LearnWorker();
    return {
      send: (request) => worker.postMessage(request),
      onReply: (callback) => worker.addEventListener('message', (event) => callback(event.data)),
      onError: (callback) => worker.addEventListener('error', (event) => callback(new Error(event.message || 'A worker crashed.'))),
      stop: () => worker.terminate(),
    };
  }));
}
