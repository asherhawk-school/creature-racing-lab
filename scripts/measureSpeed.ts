import type { Creature } from '../src/core/creature.ts';
import { RandomMuscles, stepsPerDecision } from '../src/core/randomMuscles.ts';
import { Simulation } from '../src/core/simulation.ts';

/**
 * How many simulated seconds one core gets through per real second.
 *
 * Times many one-second pieces and keeps the fastest, because other programs
 * can only ever slow a piece down.
 */
export function measureSpeed(creature: Creature, pieces = 60): number {
  const sim = new Simulation(creature);
  const driver = new RandomMuscles(1, sim.muscleCount);
  const steps = stepsPerDecision(sim);
  let best = Infinity;
  for (let p = 0; p < pieces; p++) {
    const start = performance.now();
    for (let d = 0; d < 30; d++) {
      driver.decide(sim);
      for (let i = 0; i < steps; i++) sim.step();
    }
    best = Math.min(best, performance.now() - start);
  }
  sim.free();
  return 1000 / best;
}
