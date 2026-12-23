import { Brain } from './brain.ts';
import type { Genes } from './brain.ts';
import { CONFIG } from './config.ts';
import { totalWeight } from './creature.ts';
import type { Creature } from './creature.ts';
import { mainLimb } from './brain.ts';
import { Simulation } from './simulation.ts';
import type { Terrain } from './terrain.ts';

/** A creature with a brain, running on a piece of ground. */
export class Runner {
  readonly sim: Simulation;
  readonly brain: Brain;
  readonly #stepsPerThought: number;

  constructor(creature: Creature, genes: Genes, terrain?: Terrain, stepsPerSecond?: number) {
    this.sim = new Simulation(creature, {
      ...(terrain && { terrain }), ...(stepsPerSecond && { stepsPerSecond }),
    });
    this.brain = new Brain(this.sim, genes);
    this.#stepsPerThought = Math.round(1 / (CONFIG.physics.decisionsPerSecond * this.sim.stepSeconds));
  }

  /** True when the next step starts with a new decision. */
  get thinksNext(): boolean {
    return this.sim.stepCount % this.#stepsPerThought === 0;
  }

  step(): void {
    if (this.thinksNext) this.brain.think(this.sim);
    this.sim.step();
  }

  free(): void {
    this.sim.free();
  }
}

export type Ending = 'time' | 'finished' | 'fell' | 'stuck' | 'glitch';

export interface AttemptResult {
  score: number;
  /** Metres moved forward by the centre of mass. */
  distance: number;
  seconds: number;
  ending: Ending;
}

export interface AttemptOptions {
  terrain?: Terrain;
  seconds?: number;
  stepsPerSecond?: number;
  /** Points for staying upright all the way. Zero once it can walk. */
  uprightBonus?: number;
  /** Finish line, in metres. Left out, there is none. */
  finish?: number;
}

/** One training attempt: how far does this brain take this body? */
export function runAttempt(creature: Creature, genes: Genes, options: AttemptOptions = {}): AttemptResult {
  const A = CONFIG.attempt;
  const limit = options.seconds ?? A.seconds;
  const runner = new Runner(creature, genes, options.terrain, options.stepsPerSecond);
  const { sim } = runner;
  const body = mainLimb(creature);
  const start = sim.centre().x;
  const finish = options.finish ?? Infinity;

  let ending: Ending = 'time';
  let distance = 0;
  let best = 0;
  let bestAt = 0;
  let uprightSeconds = 0;
  // Counting steps avoids rounding surprises from adding up seconds.
  const totalSteps = Math.round(limit / sim.stepSeconds);
  while (sim.stepCount < totalSteps) {
    const lookNow = runner.thinksNext;
    runner.step();
    if (!lookNow) continue;

    if (!sim.health().ok) {
      ending = 'glitch';
      break;
    }
    distance = sim.centre().x - start;
    if (Math.abs(sim.limbAngle(body)) < A.uprightTilt) uprightSeconds += 1 / CONFIG.physics.decisionsPerSecond;
    if (sim.headTouches()) {
      ending = 'fell';
      break;
    }
    if (sim.front() >= finish) {
      ending = 'finished';
      break;
    }
    if (distance > best + A.stuckDistance) {
      best = distance;
      bestAt = sim.seconds;
    } else if (sim.seconds - bestAt >= A.stuckSeconds) {
      ending = 'stuck';
      break;
    }
  }

  const seconds = sim.seconds;
  // How many metres straight up the same work would have lifted the creature.
  const lifted = sim.energy / (totalWeight(creature) * -CONFIG.physics.gravity);
  runner.free();
  if (ending === 'glitch') return { score: -10, distance: 0, seconds, ending };

  let score = distance - A.energyCost * lifted;
  score += ((options.uprightBonus ?? 0) * uprightSeconds) / limit;
  // Reaching the finish early is worth the distance it would still have covered.
  if (ending === 'finished' && seconds > 0) score += (distance / seconds) * (limit - seconds);
  return { score, distance, seconds, ending };
}
