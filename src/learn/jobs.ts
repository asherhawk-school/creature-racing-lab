import { runAttempt } from '../core/attempt.ts';
import type { AttemptResult } from '../core/attempt.ts';
import type { Genes } from '../core/brain.ts';
import { buildTrack } from '../core/courses.ts';
import type { Track } from '../core/courses.ts';
import type { Creature } from '../core/creature.ts';
import type { Terrain } from '../core/terrain.ts';

/** One attempt for a worker to run. Plain data, so it can be sent to one. */
export interface Job {
  genes: Genes;
  track: Track;
  seconds: number;
  uprightBonus: number;
  stepsPerSecond?: number;
  finish?: number;
}

/** Runs a list of jobs somewhere and returns the results in the same order. */
export type RunJobs = (creature: Creature, jobs: Job[]) => Promise<AttemptResult[]>;

export interface WorkRequest {
  id: number;
  creature: Creature;
  jobs: Job[];
}

export interface WorkReply {
  id: number;
  results: AttemptResult[];
}

/** Attempts in one generation share their ground, so keep the last few. */
const recent = new Map<string, Terrain>();

function terrainFor(track: Track): Terrain {
  const key = JSON.stringify(track);
  let terrain = recent.get(key);
  if (!terrain) {
    terrain = buildTrack(track);
    if (recent.size >= 16) recent.clear();
    recent.set(key, terrain);
  }
  return terrain;
}

export function runJobs(creature: Creature, jobs: Job[]): AttemptResult[] {
  return jobs.map(({ genes, track, ...options }) =>
    runAttempt(creature, genes, { ...options, terrain: terrainFor(track) }));
}

/** What a pool needs from a worker, in a browser or in Node. */
export interface WorkerLike {
  send(request: WorkRequest): void;
  onReply(callback: (reply: WorkReply) => void): void;
  onError(callback: (error: Error) => void): void;
  stop(): void;
}

/** Jobs per message. Small, so that a slow attempt does not hold up the rest. */
const CHUNK = 2;

/** Shares jobs between workers. Each worker takes more as soon as it is free. */
export class Pool {
  readonly size: number;
  readonly #workers: WorkerLike[];
  readonly #waiting = new Map<number, { done: (r: AttemptResult[]) => void; failed: (e: Error) => void }>();
  #nextId = 0;
  #stopped = false;

  constructor(workers: WorkerLike[]) {
    this.#workers = workers;
    this.size = workers.length;
    for (const worker of workers) {
      worker.onReply(({ id, results }) => {
        this.#waiting.get(id)?.done(results);
        this.#waiting.delete(id);
      });
      worker.onError((error) => this.#failAll(error));
    }
  }

  #failAll(error: Error): void {
    for (const { failed } of this.#waiting.values()) failed(error);
    this.#waiting.clear();
  }

  run: RunJobs = async (creature, jobs) => {
    if (this.#stopped) throw new Error('The workers have stopped.');
    const results = new Array<AttemptResult>(jobs.length);
    let next = 0;
    await Promise.all(this.#workers.map(async (worker) => {
      while (next < jobs.length) {
        const from = next;
        next += CHUNK;
        const id = this.#nextId++;
        const part = await new Promise<AttemptResult[]>((done, failed) => {
          this.#waiting.set(id, { done, failed });
          worker.send({ id, creature, jobs: jobs.slice(from, from + CHUNK) });
        });
        part.forEach((result, i) => { results[from + i] = result; });
      }
    }));
    return results;
  };

  stop(): void {
    this.#stopped = true;
    this.#failAll(new Error('The workers have stopped.'));
    for (const worker of this.#workers) worker.stop();
  }
}
