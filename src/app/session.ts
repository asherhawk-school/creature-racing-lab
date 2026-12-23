import type { Level } from '../core/courses.ts';
import { browserPool } from '../learn/browserPool.ts';
import type { Pool } from '../learn/jobs.ts';
import { runGeneration, startTraining } from '../learn/trainer.ts';
import type { Subject, Training } from '../learn/trainer.ts';
import { lab } from './lab.ts';
import { db } from './store.ts';

/**
 * Trains one creature at a time, in the background, whatever screen is open.
 * Every finished generation is saved, so closing the tab loses at most one.
 */
class Session extends EventTarget {
  petId: string | null = null;
  training: Training | null = null;
  running = false;
  error: string | null = null;
  #pool: Pool | null = null;
  /** Finishes when the current generation is saved. */
  #working: Promise<void> = Promise.resolve();

  #changed(type: 'change' | 'generation'): void {
    this.dispatchEvent(new Event(type));
  }

  /** Shows a creature's saved training, if it has any. Stops any other. */
  async open(petId: string): Promise<void> {
    if (this.petId === petId) return;
    await this.pause();
    this.petId = petId;
    this.training = null;
    const saved = await db.get<Training>('training', petId);
    const pet = lab.get(petId);
    // The player may have clicked on another creature while this one loaded.
    if (this.petId !== petId) return;
    if (saved && pet && sameBody(saved, pet.creature)) this.training = saved;
    this.#changed('change');
  }

  /** Starts a new course of training. */
  async begin(options: { subject: Subject; level: Level; blank: boolean }): Promise<void> {
    const pet = this.petId && lab.get(this.petId);
    if (!pet) return;
    await this.pause();
    this.training = startTraining(structuredClone(pet.creature), {
      subject: options.subject,
      level: options.level,
      seed: Math.floor(Math.random() * 1e6) + 1,
      ...(!options.blank && pet.genes && { from: pet.genes }),
    });
    this.resume();
  }

  resume(): void {
    if (this.running || !this.training || !this.petId) return;
    this.running = true;
    this.error = null;
    this.#pool ??= browserPool();
    this.#working = this.#loop(this.petId, this.training, this.#pool);
    this.#changed('change');
  }

  /** Stops after the generation that is being worked on. */
  async pause(): Promise<void> {
    if (this.running) {
      this.running = false;
      this.#changed('change');
    }
    await this.#working;
  }

  async #loop(petId: string, training: Training, pool: Pool): Promise<void> {
    try {
      while (this.running && this.training === training) {
        await runGeneration(training, pool.run);
        await this.#save(petId, training);
        this.#changed('generation');
      }
    } catch (error) {
      this.running = false;
      this.error = error instanceof Error ? error.message : String(error);
      this.#pool?.stop();
      this.#pool = null;
      this.#changed('change');
    }
  }

  async #save(petId: string, training: Training): Promise<void> {
    const pet = lab.get(petId);
    if (!pet) {
      // The creature was deleted while it was training.
      this.running = false;
      return;
    }
    await db.put('training', petId, training);
    pet.generations++;
    if (training.champion.distance > 0) {
      pet.genes = training.champion.genes;
      pet.trainedOn = training.subject;
    }
    await lab.save(pet);
  }
}

/** Training only fits the body it was made for. Name and looks do not matter. */
function sameBody(training: Training, creature: { limbs: unknown; joints: unknown; muscles: unknown; footPads: unknown }): boolean {
  const body = (c: typeof creature) => JSON.stringify([c.limbs, c.joints, c.muscles, c.footPads]);
  return body(training.creature) === body(creature);
}

export const session = new Session();
