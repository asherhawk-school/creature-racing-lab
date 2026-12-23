import { CONFIG } from './config.ts';
import { createRandom } from './random.ts';
import type { Simulation } from './simulation.ts';

/** Physics steps between two muscle decisions. */
export function stepsPerDecision(sim: Simulation): number {
  return Math.max(1, Math.round(1 / (CONFIG.physics.decisionsPerSecond * sim.stepSeconds)));
}

/**
 * Drives every muscle at random: half the time to full squeeze or full stretch,
 * half the time somewhere between. Each choice is held for 1 to `maxHold`
 * decisions, so maxHold = 1 gives the wildest shaking.
 */
export class RandomMuscles {
  readonly #random;
  readonly #maxHold: number;
  readonly #holds: number[];

  constructor(seed: number, muscleCount: number, maxHold = 15) {
    this.#random = createRandom(seed);
    this.#maxHold = maxHold;
    this.#holds = new Array<number>(muscleCount).fill(0);
  }

  /** Call once per decision, before stepping the physics. */
  decide(sim: Simulation): void {
    const { minContraction: lo, maxExtension: hi } = CONFIG.muscle;
    for (let i = 0; i < this.#holds.length; i++) {
      if (this.#holds[i]!-- > 0) continue;
      this.#holds[i] = Math.floor(this.#random() * this.#maxHold);
      const extreme = this.#random() < 0.5;
      const amount = this.#random();
      sim.setMuscle(i, lo + (hi - lo) * (extreme ? Math.round(amount) : amount));
    }
  }
}
