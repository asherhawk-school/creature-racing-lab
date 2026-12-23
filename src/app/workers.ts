import { browserPool } from '../learn/browserPool.ts';
import type { Pool } from '../learn/jobs.ts';

let pool: Pool | null = null;

/** The one set of workers that training, test races and tournaments share. */
export function workers(): Pool {
  pool ??= browserPool();
  return pool;
}

/** Throws the workers away after a crash. The next call makes new ones. */
export function resetWorkers(): void {
  pool?.stop();
  pool = null;
}
