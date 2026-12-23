import type { Creature, Limb } from '../src/core/creature.ts';
import { parseCreature } from '../src/core/creature.ts';
import { CONFIG } from '../src/core/config.ts';
import { createRandom } from '../src/core/random.ts';
import { RandomMuscles, stepsPerDecision } from '../src/core/randomMuscles.ts';
import { Simulation } from '../src/core/simulation.ts';

export function mustParse(data: unknown): Creature {
  const result = parseCreature(data);
  if (!result.ok) throw new Error(result.errors.join('\n'));
  return result.creature;
}

/** The largest legal creature: 12 limbs in a chain, 16 muscles, 4 foot pads. */
export function biggestCreature(): Creature {
  const n = CONFIG.limb.maxCount;
  const len = 0.3;
  const limbs = Array.from({ length: n }, (_, i) => ({
    id: `limb ${i}`, from: [i * len, 0.1], to: [(i + 1) * len, 0.1], thickness: 0.12,
  }));
  const joints = Array.from({ length: n - 1 }, (_, i) => ({
    a: `limb ${i}`, b: `limb ${i + 1}`, at: [(i + 1) * len, 0.1], min: -80, max: 80,
  }));
  const muscles = Array.from({ length: CONFIG.muscle.maxCount }, (_, i) => {
    const j = i % (n - 1);
    const y = i < n - 1 ? 0.16 : 0.04;
    return {
      id: `muscle ${i}`, a: `limb ${j}`, aAt: [(j + 0.5) * len, y],
      b: `limb ${j + 1}`, bAt: [(j + 1.5) * len, y],
      strength: CONFIG.budget.strength / CONFIG.muscle.maxCount,
    };
  });
  const footPads = [0, 4, 8, n - 1].map((i) => ({ limb: `limb ${i}`, end: 'to' }));
  return mustParse({ format: 1, name: 'Biggest', limbs, joints, muscles, footPads });
}

/** A random legal creature, for finding weak spots nobody thought of. */
export function randomCreature(seed: number): Creature {
  const random = createRandom(seed);
  const between = (lo: number, hi: number) => lo + (hi - lo) * random();
  const pick = <T>(items: T[]): T => items[Math.floor(random() * items.length)]!;
  for (;;) {
    const limbs: Limb[] = [];
    const joints: unknown[] = [];
    const muscles: unknown[] = [];
    const count = Math.floor(between(CONFIG.limb.minCount, CONFIG.limb.maxCount + 1));
    for (let i = 0; i < count; i++) {
      const parent = limbs.length > 0 ? pick(limbs) : null;
      const t = random();
      const from: [number, number] = parent
        ? [
            parent.from[0] + t * (parent.to[0] - parent.from[0]),
            parent.from[1] + t * (parent.to[1] - parent.from[1]),
          ]
        : [0, 0];
      const angle = between(0, Math.PI * 2);
      const len = between(CONFIG.limb.minLength + 0.001, random() < 0.2 ? 1.4 : 0.4);
      const limb: Limb = {
        id: `limb ${i}`, from,
        to: [from[0] + len * Math.cos(angle), from[1] + len * Math.sin(angle)],
        thickness: between(CONFIG.limb.minThickness, 0.2),
      };
      limbs.push(limb);
      if (!parent) continue;
      joints.push({
        a: parent.id, b: limb.id, at: from, min: -between(3, 150), max: between(3, 150),
      });
      if (muscles.length < CONFIG.muscle.maxCount) {
        const along = (l: Limb): [number, number] => {
          const u = random();
          return [l.from[0] + u * (l.to[0] - l.from[0]), l.from[1] + u * (l.to[1] - l.from[1])];
        };
        muscles.push({
          id: `muscle ${i}`, a: parent.id, aAt: along(parent), b: limb.id, bAt: along(limb),
          strength: between(CONFIG.muscle.minStrength, CONFIG.muscle.maxStrength),
        });
      }
    }
    const result = parseCreature({ format: 1, name: `Random ${seed}`, limbs, joints, muscles });
    if (result.ok) return result.creature;
  }
}

export interface ShakeResult {
  worstGap: number;
  worstSpeed: number;
  alwaysOk: boolean;
  fingerprint: string;
}

/** Shakes a creature with random muscles and records the worst moments. */
export function shake(
  creature: Creature,
  seconds: number,
  options: { seed?: number; maxHold?: number; stepsPerSecond?: number } = {},
): ShakeResult {
  const sim = new Simulation(creature, options);
  const driver = new RandomMuscles(options.seed ?? 1, sim.muscleCount, options.maxHold);
  const decisions = seconds * CONFIG.physics.decisionsPerSecond;
  const steps = stepsPerDecision(sim);
  const result: ShakeResult = { worstGap: 0, worstSpeed: 0, alwaysOk: true, fingerprint: '' };
  for (let d = 0; d < decisions; d++) {
    driver.decide(sim);
    for (let i = 0; i < steps; i++) {
      sim.step();
      const health = sim.health();
      result.worstGap = Math.max(result.worstGap, health.jointGap);
      result.worstSpeed = Math.max(result.worstSpeed, health.limbSpeed);
      result.alwaysOk &&= health.ok;
    }
  }
  result.fingerprint = sim.fingerprint();
  sim.free();
  return result;
}
