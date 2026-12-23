import { beforeAll, describe, expect, test } from 'vitest';
import { CONFIG } from '../src/core/config.ts';
import { CREATURES } from '../src/creatures/index.ts';
import { Simulation, initPhysics } from '../src/core/simulation.ts';
import { biggestCreature, mustParse, shake } from './helpers.ts';

beforeAll(initPhysics);

const run = (sim: Simulation, seconds: number) => {
  for (let i = 0; i < Math.round(seconds / sim.stepSeconds); i++) sim.step();
};

/** Two limbs end to end with one muscle along the top, `lever` above the joint. */
const hinge = (lever: number, strength: number) => mustParse({
  format: 1, name: 'Hinge',
  limbs: [
    { id: 'left', from: [-0.8, 1], to: [0, 1], thickness: 0.3 },
    { id: 'right', from: [0, 1], to: [0.5, 1], thickness: 0.3 },
  ],
  joints: [{ a: 'left', b: 'right', at: [0, 1], min: -150, max: 150 }],
  muscles: [{ id: 'm', a: 'left', aAt: [-0.3, 1 + lever], b: 'right', bAt: [0.3, 1 + lever], strength }],
});

describe('standing', () => {
  test('the dog stays on its feet with its muscles at rest', () => {
    const sim = new Simulation(CREATURES[0]!);
    const start = sim.centre().y;
    run(sim, 10);
    expect(sim.centre().y).toBeGreaterThan(start * 0.9);
    sim.free();
  });

  test('nothing sinks into the ground', () => {
    for (const creature of [...CREATURES, biggestCreature()]) {
      const sim = new Simulation(creature);
      run(sim, 5);
      creature.limbs.forEach((limb, i) => {
        const pose = sim.limbPose(i);
        expect(Math.min(pose.fromY, pose.toY)).toBeGreaterThan(limb.thickness / 2 - 0.02);
      });
      sim.free();
    }
  });
});

describe('muscles', () => {
  test('pull when told to shorten and push when told to lengthen', () => {
    for (const [target, sign] of [[0.6, -1], [1.3, 1]] as const) {
      const sim = new Simulation(CREATURES[2]!);
      sim.setMuscle(1, target);
      sim.step();
      sim.step();
      expect(Math.sign(sim.musclePose(1).effort)).toBe(sign);
      run(sim, 1);
      expect(Math.sign(sim.musclePose(1).stretch - 1)).toBe(sign);
      sim.free();
    }
  });

  test('never use more than their full strength', () => {
    const sim = new Simulation(CREATURES[0]!);
    for (let i = 0; i < 600; i++) {
      if (i % 20 === 0) for (let m = 0; m < sim.muscleCount; m++) sim.setMuscle(m, (i / 20 + m) % 2 ? 0.6 : 1.3);
      sim.step();
      for (let m = 0; m < sim.muscleCount; m++) {
        expect(Math.abs(sim.musclePose(m).effort)).toBeLessThanOrEqual(1);
      }
    }
    sim.free();
  });

  test('attached farther from the joint, they are stronger but slower', () => {
    /** Fastest the joint turns while the muscle squeezes. */
    const topSpeed = (lever: number, strength: number) => {
      const sim = new Simulation(hinge(lever, strength));
      sim.setMuscle(0, 0.6);
      let top = 0;
      for (let i = 0; i < 60; i++) {
        sim.step();
        top = Math.max(top, sim.jointSpeed(0));
      }
      sim.free();
      return top;
    };
    // A weak muscle is held back by its strength, so more leverage helps.
    expect(topSpeed(0.15, 200)).toBeGreaterThan(topSpeed(0.05, 200));
    // A strong muscle is held back by its top speed, so more leverage hurts.
    expect(topSpeed(0.15, 1500)).toBeLessThan(topSpeed(0.08, 1500));
  });

  test('targets are kept within 60% to 130% of resting length', () => {
    const at = (target: number) => {
      const sim = new Simulation(CREATURES[2]!);
      for (let i = 0; i < sim.muscleCount; i++) sim.setMuscle(i, target);
      run(sim, 1);
      const code = sim.fingerprint();
      sim.free();
      return code;
    };
    expect(at(-5)).toBe(at(CONFIG.muscle.minContraction));
    expect(at(99)).toBe(at(CONFIG.muscle.maxExtension));
  });

  test('bad calls fail loudly', () => {
    const sim = new Simulation(CREATURES[2]!);
    expect(() => sim.setMuscle(99, 1)).toThrow(RangeError);
    expect(() => sim.setMuscle(0, NaN)).toThrow(RangeError);
    sim.free();
  });
});

describe('joints', () => {
  test('stay within their angle limits, even when muscles slam and hold', () => {
    // At top speed a joint turns this far in one step, before its stop can act.
    const oneStep = (CONFIG.joint.maxSpeed / CONFIG.physics.stepsPerSecond) * (180 / Math.PI);
    for (const creature of [...CREATURES, biggestCreature()]) {
      const sim = new Simulation(creature);
      let worst = 0;
      let worstSettled = 0;
      for (let i = 0; i < 120 * 10; i++) {
        if (i % 60 === 0) for (let m = 0; m < sim.muscleCount; m++) sim.setMuscle(m, (i / 60 + m) % 2 ? 0.6 : 1.3);
        sim.step();
        creature.joints.forEach((joint, j) => {
          const degrees = (sim.jointAngle(j) * 180) / Math.PI;
          const over = Math.max(joint.min - degrees, degrees - joint.max, 0);
          worst = Math.max(worst, over);
          if (i % 60 === 59) worstSettled = Math.max(worstSettled, over);
        });
      }
      sim.free();
      expect(worst, `${creature.name} right after a slam`).toBeLessThan(1.5 * oneStep);
      expect(worstSettled, `${creature.name} half a second later`).toBeLessThan(oneStep);
    }
  });

  test('a closed loop of limbs also holds together', () => {
    const corners = [[0, 0.1], [0.5, 0.1], [0.5, 0.6], [0, 0.6]] as const;
    const box = mustParse({
      format: 1, name: 'Box',
      limbs: corners.map((from, i) => ({ id: `side ${i}`, from, to: corners[(i + 1) % 4], thickness: 0.1 })),
      joints: corners.map((_, i) => ({ a: `side ${i}`, b: `side ${(i + 1) % 4}`, at: corners[(i + 1) % 4], min: -60, max: 60 })),
      muscles: [{ id: 'm', a: 'side 0', aAt: [0.1, 0.1], b: 'side 2', bAt: [0.4, 0.6], strength: 1500 }],
    });
    expect(shake(box, 30).alwaysOk).toBe(true);
  });
});

test('health notices a creature that moves impossibly fast or breaks', () => {
  const sim = new Simulation(CREATURES[0]!);
  expect(sim.health().ok).toBe(true);
  // Falling for 5 simulated seconds at one step a second goes far past any legal speed.
  const broken = new Simulation(CREATURES[0]!, { stepsPerSecond: 1 });
  let ok = true;
  for (let i = 0; i < 20 && ok; i++) {
    for (let m = 0; m < broken.muscleCount; m++) broken.setMuscle(m, i % 2 ? 0.6 : 1.3);
    broken.step();
    ok = broken.health().ok;
  }
  expect(ok).toBe(false);
  sim.free();
  broken.free();
});
