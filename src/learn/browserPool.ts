import { Pool } from './jobs.ts';

/** One worker per CPU core, but always leaving one core for the picture. */
export function browserPool(): Pool {
  const size = Math.max(1, (navigator.hardwareConcurrency || 4) - 1);
  return new Pool(Array.from({ length: size }, () => {
    const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    return {
      send: (request) => worker.postMessage(request),
      onReply: (callback) => worker.addEventListener('message', (event) => callback(event.data)),
      onError: (callback) => worker.addEventListener('error', (event) => callback(new Error(event.message || 'A worker crashed.'))),
      stop: () => worker.terminate(),
    };
  }));
}
