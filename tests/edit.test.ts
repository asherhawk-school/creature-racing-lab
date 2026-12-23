import { beforeAll, describe, expect, test } from 'vitest';
import { limbLength, parseCreature } from '../src/core/creature.ts';
import type { Creature } from '../src/core/creature.ts';
import {
  addLimb, addMuscle, branchOf, changeLimb, creatureWarnings, fillMuscles, findLimb, flipCreature, holdingJoint, mirrorLimb,
  moveEnd, moveLimb, newCreature, removeLimb, renameLimb, toggleFootPad, twinLimb,
} from '../src/core/edit.ts';
import { createRandom } from '../src/core/random.ts';
import { Simulation, initPhysics } from '../src/core/simulation.ts';
import { CREATURES } from '../src/creatures/index.ts';

beforeAll(initPhysics);

const errors = (c: Creature) => {
  const result = parseCreature(c);
  return result.ok ? [] : result.errors;
};

/** The steps a new player would take: a body, one leg, copies, muscles, feet. */
function quickBuild(): Creature {
  let c = newCreature('Quick');
  const thigh = addLimb(c, 'body', [0.3, 0.7], [0.25, 0.4], 0.1);
  const shin = addLimb(thigh.creature, thigh.id, [0.25, 0.4], [0.3, 0.08], 0.07);
  c = toggleFootPad(shin.creature, shin.id, 'to');
  c = mirrorLimb(c, thigh.id);
  const head = addLimb(c, 'body', [0.35, 0.7], [0.5, 0.9], 0.14);
  return { ...fillMuscles(head.creature), head: head.id };
}

test('a few simple steps make a legal creature that stands', () => {
  const c = quickBuild();
  expect(errors(c)).toEqual([]);
  expect(c.limbs).toHaveLength(6);
  expect(c.footPads).toHaveLength(2);
  expect(creatureWarnings(c)).toEqual([]);
  const sim = new Simulation(c);
  for (let i = 0; i < 240; i++) sim.step();
  expect(sim.health().ok).toBe(true);
  expect(sim.headTouches()).toBe(false);
  sim.free();
});

test('a limp body falls down in the drop test', () => {
  const sim = new Simulation(CREATURES[0]!, { limp: true });
  const start = sim.centre().y;
  for (let i = 0; i < 360; i++) sim.step();
  expect(sim.centre().y).toBeLessThan(start * 0.78);
  sim.free();
});

describe('dragging', () => {
  const dog = CREATURES[0]!;

  test('moving a thigh takes its shin along and stays joined', () => {
    const moved = moveLimb(dog, 'near back thigh', 0.2, 0.3);
    expect(errors(moved)).toEqual([]);
    const before = findLimb(dog, 'near back shin')!;
    const after = findLimb(moved, 'near back shin')!;
    expect(after.from[0]).toBeGreaterThan(before.from[0] + 0.1);
    expect(limbLength(after)).toBeCloseTo(limbLength(before), 5);
  });

  test('moving the end of a thigh moves the knee and the shin with it', () => {
    const moved = moveEnd(dog, 'near back thigh', 'to', [-0.2, 0.3]);
    expect(findLimb(moved, 'near back thigh')!.to).toEqual([-0.2, 0.3]);
    expect(findLimb(moved, 'near back shin')!.from).toEqual([-0.2, 0.3]);
    expect(errors(moved)).toEqual([]);
  });

  test('a limb never gets shorter than allowed', () => {
    const { from } = findLimb(dog, 'near back thigh')!;
    expect(moveEnd(dog, 'near back thigh', 'to', from)).toBe(dog);
  });

  test('random dragging never pulls a creature apart', () => {
    const random = createRandom(5);
    const complaints: string[] = [];
    for (const start of CREATURES) {
      let c = start;
      for (let i = 0; i < 300; i++) {
        const limb = c.limbs[Math.floor(random() * c.limbs.length)]!;
        const dx = (random() - 0.5) * 0.3;
        const dy = (random() - 0.5) * 0.3;
        const next = random() < 0.5
          ? moveLimb(c, limb.id, dx, dy)
          : moveEnd(c, limb.id, random() < 0.5 ? 'from' : 'to', [limb.to[0] + dx, limb.to[1] + dy]);
        // Too long, too heavy, or a muscle too short is the player's choice.
        // Coming apart is a bug in the editor.
        const loose = errors(next).filter((e) => /does not touch|Loose|does not exist/.test(e));
        complaints.push(...loose);
        if (errors(next).length === 0) c = next;
      }
    }
    expect(complaints).toEqual([]);
  });
});

describe('copying', () => {
  const dog = CREATURES[0]!;

  test('a twin leg lands behind the body with its own muscles and foot', () => {
    let c = removeLimb(removeLimb(dog, 'far back thigh'), 'far front thigh');
    const before = c.muscles.length;
    c = twinLimb(c, 'near back thigh');
    expect(errors(c)).toEqual([]);
    expect(c.muscles.length).toBe(before + 2);
    expect(c.limbs.findIndex((l) => l.id === 'far back thigh')).toBeLessThan(c.limbs.findIndex((l) => l.id === 'body'));
    expect(c.footPads).toHaveLength(3);
  });

  test('turning a creature around twice changes nothing', () => {
    for (const c of CREATURES) expect(flipCreature(flipCreature(c))).toEqual(c);
    expect(errors(flipCreature(dog))).toEqual([]);
  });

  test('names stay unique', () => {
    let c = quickBuild();
    c = renameLimb(c, 'limb 1', 'leg');
    expect(holdingJoint(c, 'leg')).toBeDefined();
    expect(renameLimb(c, 'leg', 'body')).toBe(c);
    c = twinLimb(c, 'leg');
    expect(new Set(c.limbs.map((l) => l.id)).size).toBe(c.limbs.length);
    expect(new Set(c.muscles.map((m) => m.id)).size).toBe(c.muscles.length);
  });
});

test('removing a limb takes everything that hangs from it', () => {
  const dog = CREATURES[0]!;
  expect(branchOf(dog, 'near back thigh')).toEqual(new Set(['near back thigh', 'near back shin']));
  const c = removeLimb(dog, 'near back thigh');
  expect(c.limbs).toHaveLength(8);
  expect(errors(c)).toEqual([]);
  expect(removeLimb(dog, 'body')).toBe(dog);
  expect(removeLimb(dog, 'head').head).toBeUndefined();
});

test('thinning a limb keeps its muscles attached', () => {
  const c = changeLimb(CREATURES[0]!, 'body', { thickness: 0.06 });
  expect(errors(c).filter((e) => /Muscle/.test(e))).toEqual([]);
});

describe('warnings', () => {
  test('point at a leg without a muscle', () => {
    const { creature, id } = addLimb(newCreature('x'), 'body', [0, 0.7], [0, 0.3], 0.1);
    expect(creatureWarnings(creature).map((w) => w.limb)).toContain(id);
  });

  test('point at a muscle that pulls through its joint', () => {
    const { creature, id } = addLimb(newCreature('x'), 'body', [0.35, 0.7], [0.8, 0.7], 0.1);
    const c = addMuscle(creature, 'body', [0.1, 0.7], id, [0.6, 0.7]);
    expect(creatureWarnings(c).some((w) => w.muscle)).toBe(true);
  });
});
