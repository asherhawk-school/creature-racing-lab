import { CONFIG } from './config.ts';
import { limbWeight } from './creature.ts';
import type { Creature } from './creature.ts';
import { PI, clamp, cos, sin, squash } from './dmath.ts';
import type { Simulation } from './simulation.ts';
import { groundHeight } from './terrain.ts';

/**
 * A brain is a row of bytes, one per number it learned. The same bytes are used
 * for training, racing and sharing, so nothing changes when a creature is sent
 * to a friend.
 */
export type Genes = Int8Array;

const { hidden, maxWeight, minClock, maxClock, lookAhead, scale } = CONFIG.brain;

/** Labels for what the brain senses, in order. */
export function senseNames(creature: Creature): string[] {
  return [
    ...creature.joints.map((j) => `${j.b} angle`),
    ...creature.joints.map((j) => `${j.b} speed`),
    'tilt', 'height', 'speed forward', 'speed up',
    ...creature.footPads.map((_, i) => `foot ${i + 1} down`),
    'clock tick', 'clock tock',
    ...lookAhead.map((d) => `ground at ${d} m`),
  ];
}

export function senseCount(creature: Creature): number {
  return creature.joints.length * 2 + 4 + creature.footPads.length + 2 + lookAhead.length;
}

/** How many bytes a creature's brain needs. The first byte sets the clock. */
export function brainSize(creature: Creature): number {
  const out = creature.muscles.length;
  return 1 + (senseCount(creature) + 1) * hidden + (hidden + 1) * out;
}

export const geneToWeight = (gene: number): number => (gene / 127) * maxWeight;
export const weightToGene = (weight: number): number =>
  Math.round(clamp(weight / maxWeight, -1, 1) * 127);

/** The limb that carries the balance sense: the heaviest one. */
export function mainLimb(creature: Creature): number {
  let best = 0;
  creature.limbs.forEach((limb, i) => {
    if (limbWeight(limb) > limbWeight(creature.limbs[best]!)) best = i;
  });
  return best;
}

export class Brain {
  /** What it senses, how strongly each neuron fires, and what it decides. */
  readonly senses: Float64Array;
  readonly neurons = new Float64Array(hidden);
  readonly orders: Float64Array;

  readonly #weights: Float64Array;
  readonly #clock: number;
  readonly #body: number;
  readonly #restHeight: number;

  constructor(sim: Simulation, genes: Genes) {
    const { creature } = sim;
    if (genes.length !== brainSize(creature)) {
      throw new RangeError(`This brain has ${genes.length} numbers, but the body needs ${brainSize(creature)}.`);
    }
    this.senses = new Float64Array(senseCount(creature));
    this.orders = new Float64Array(creature.muscles.length);
    this.#weights = Float64Array.from(genes, geneToWeight);
    this.#clock = minClock + ((maxClock - minClock) * (genes[0]! + 127)) / 254;
    this.#body = mainLimb(creature);
    const start = sim.limbMotion(this.#body);
    this.#restHeight = start.y - groundHeight(sim.terrain, start.x);
  }

  /** Looks at the body, thinks, and gives every muscle an order. */
  think(sim: Simulation): void {
    this.#sense(sim);
    const w = this.#weights;
    const { senses, neurons, orders } = this;
    let k = 1;
    for (let h = 0; h < hidden; h++) {
      let sum = w[k++]!;
      for (let i = 0; i < senses.length; i++) sum += w[k++]! * senses[i]!;
      neurons[h] = squash(sum);
    }
    const { minContraction, maxExtension } = CONFIG.muscle;
    for (let m = 0; m < orders.length; m++) {
      let sum = w[k++]!;
      for (let h = 0; h < hidden; h++) sum += w[k++]! * neurons[h]!;
      const order = squash(sum);
      orders[m] = order;
      // Zero means "stay at resting length".
      sim.setMuscle(m, order < 0 ? 1 + order * (1 - minContraction) : 1 + order * (maxExtension - 1));
    }
  }

  #sense(sim: Simulation): void {
    const s = this.senses;
    const joints = sim.creature.joints.length;
    let k = 0;
    for (let j = 0; j < joints; j++) s[k++] = sim.jointAngle(j);
    for (let j = 0; j < joints; j++) s[k++] = sim.jointSpeed(j) / scale.jointSpeed;
    const body = sim.limbMotion(this.#body);
    const ground = groundHeight(sim.terrain, body.x);
    s[k++] = sim.limbAngle(this.#body);
    s[k++] = (body.y - ground - this.#restHeight) / scale.height;
    s[k++] = body.vx / scale.speed;
    s[k++] = body.vy / scale.speed;
    for (let p = 0; p < sim.creature.footPads.length; p++) s[k++] = sim.padTouches(p) ? 1 : 0;
    const beat = 2 * PI * this.#clock * sim.seconds;
    s[k++] = sin(beat);
    s[k++] = cos(beat);
    for (const ahead of lookAhead) {
      s[k++] = clamp((groundHeight(sim.terrain, body.x + ahead) - ground) / scale.ground, -3, 3);
    }
    // A creature that breaks can sense nonsense. Never let that reach the muscles.
    for (let i = 0; i < s.length; i++) if (!Number.isFinite(s[i]!)) s[i] = 0;
  }
}
