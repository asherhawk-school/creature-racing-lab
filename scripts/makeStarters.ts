/** Writes the starters that are easier to draw in code than by hand. Run once. */
import { writeFileSync } from 'node:fs';
import { parseCreature } from '../src/core/creature.ts';
import type { Creature } from '../src/core/creature.ts';
import { creatureWarnings, fillMuscles, twinLimb } from '../src/core/edit.ts';

type Rough = Omit<Creature, 'format' | 'muscles'> & { muscles?: Creature['muscles'] };

function finish(rough: Rough, strengths: Record<string, number>, twins: string[]): void {
  let c: Creature = { format: 1, muscles: [], ...rough };
  c = fillMuscles(c);
  c = { ...c, muscles: c.muscles.map((m) => {
    const part = Object.keys(strengths).find((k) => m.b === k);
    return { ...m, id: `${m.b} muscle`, strength: part ? strengths[part]! : m.strength };
  }) };
  for (const id of twins) c = twinLimb(c, id);
  const result = parseCreature(c);
  if (!result.ok) throw new Error(`${c.name}: ${result.errors.join(' ')}`);
  console.log(c.name, creatureWarnings(c).map((w) => w.text));
  writeFileSync(new URL(`../src/creatures/${c.name.toLowerCase()}.json`, import.meta.url), `${JSON.stringify(result.creature, null, 1)}\n`);
}

finish({
  name: 'Frog', head: 'head', look: { color: 1, pattern: 2, eyes: 0, hat: 0 },
  limbs: [
    { id: 'body', from: [-0.24, 0.34], to: [0.16, 0.44], thickness: 0.24 },
    { id: 'head', from: [0.2, 0.46], to: [0.36, 0.52], thickness: 0.2 },
    { id: 'near thigh', from: [-0.24, 0.34], to: [0.04, 0.24], thickness: 0.12 },
    { id: 'near shin', from: [0.04, 0.24], to: [-0.26, 0.08], thickness: 0.09 },
    { id: 'near foot', from: [-0.26, 0.05], to: [0, 0.05], thickness: 0.07 },
    { id: 'near arm', from: [0.14, 0.4], to: [0.2, 0.05], thickness: 0.07 },
  ],
  joints: [
    { a: 'body', b: 'head', at: [0.2, 0.46], min: -10, max: 10 },
    { a: 'body', b: 'near thigh', at: [-0.24, 0.34], min: -95, max: 10 },
    { a: 'near thigh', b: 'near shin', at: [0.04, 0.24], min: -10, max: 110 },
    { a: 'near shin', b: 'near foot', at: [-0.26, 0.06], min: -70, max: 20 },
    { a: 'body', b: 'near arm', at: [0.14, 0.4], min: -50, max: 60 },
  ],
  footPads: [{ limb: 'near foot', end: 'to' }, { limb: 'near arm', end: 'to' }],
}, { 'near thigh': 1000, 'near shin': 1000, 'near foot': 600, 'near arm': 400 }, ['near thigh', 'near arm']);

finish({
  name: 'Crab', head: 'eyes', look: { color: 4, pattern: 0, eyes: 3, hat: 0 },
  limbs: [
    { id: 'body', from: [-0.2, 0.4], to: [0.2, 0.4], thickness: 0.28 },
    { id: 'eyes', from: [0.08, 0.5], to: [0.1, 0.66], thickness: 0.1 },
    { id: 'back claw', from: [-0.24, 0.46], to: [-0.4, 0.7], thickness: 0.1 },
    { id: 'front claw', from: [0.24, 0.46], to: [0.42, 0.7], thickness: 0.1 },
    { id: 'near back leg', from: [-0.2, 0.36], to: [-0.46, 0.44], thickness: 0.08 },
    { id: 'near back tip', from: [-0.46, 0.44], to: [-0.54, 0.05], thickness: 0.06 },
    { id: 'near front leg', from: [0.2, 0.36], to: [0.46, 0.44], thickness: 0.08 },
    { id: 'near front tip', from: [0.46, 0.44], to: [0.54, 0.05], thickness: 0.06 },
  ],
  joints: [
    { a: 'body', b: 'eyes', at: [0.08, 0.5], min: -10, max: 10 },
    { a: 'body', b: 'back claw', at: [-0.24, 0.46], min: -12, max: 12 },
    { a: 'body', b: 'front claw', at: [0.24, 0.46], min: -12, max: 12 },
    { a: 'body', b: 'near back leg', at: [-0.2, 0.36], min: -40, max: 50 },
    { a: 'near back leg', b: 'near back tip', at: [-0.46, 0.44], min: -50, max: 60 },
    { a: 'body', b: 'near front leg', at: [0.2, 0.36], min: -50, max: 40 },
    { a: 'near front leg', b: 'near front tip', at: [0.46, 0.44], min: -60, max: 50 },
  ],
  footPads: [{ limb: 'near back tip', end: 'to' }, { limb: 'near front tip', end: 'to' }],
}, { 'near back leg': 750, 'near back tip': 750, 'near front leg': 750, 'near front tip': 750 }, ['near back leg', 'near front leg']);

// A terrible idea on purpose: a huge head on a long neck, over one thin leg.
finish({
  name: 'Gerald', head: 'enormous head', look: { color: 5, pattern: 1, eyes: 3, hat: 5 },
  limbs: [
    { id: 'body', from: [-0.16, 0.56], to: [0.08, 0.56], thickness: 0.2 },
    { id: 'neck', from: [0.06, 0.6], to: [0.16, 1.2], thickness: 0.07 },
    { id: 'enormous head', from: [0.14, 1.32], to: [0.34, 1.36], thickness: 0.34 },
    { id: 'only leg', from: [-0.06, 0.54], to: [0, 0.3], thickness: 0.07 },
    { id: 'only shin', from: [0, 0.3], to: [-0.06, 0.06], thickness: 0.06 },
    { id: 'only foot', from: [-0.12, 0.04], to: [0.14, 0.04], thickness: 0.06 },
    { id: 'tiny arm', from: [0.08, 0.56], to: [0.26, 0.5], thickness: 0.05 },
  ],
  joints: [
    { a: 'body', b: 'neck', at: [0.06, 0.6], min: -35, max: 35 },
    { a: 'neck', b: 'enormous head', at: [0.16, 1.2], min: -30, max: 30 },
    { a: 'body', b: 'only leg', at: [-0.06, 0.54], min: -60, max: 70 },
    { a: 'only leg', b: 'only shin', at: [0, 0.3], min: -100, max: 10 },
    { a: 'only shin', b: 'only foot', at: [-0.06, 0.06], min: -35, max: 35 },
    { a: 'body', b: 'tiny arm', at: [0.08, 0.56], min: -90, max: 90 },
  ],
  footPads: [{ limb: 'only foot', end: 'from' }, { limb: 'only foot', end: 'to' }],
}, { neck: 1200, 'enormous head': 700, 'only leg': 1400, 'only shin': 1400, 'only foot': 1000, 'tiny arm': 100 }, []);
