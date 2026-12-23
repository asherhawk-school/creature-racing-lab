import type { Genes } from '../core/brain.ts';
import { brainSize } from '../core/brain.ts';
import type { CourseId } from '../core/courses.ts';
import type { Creature } from '../core/creature.ts';
import type { Look } from '../core/look.ts';
import { CREATURES } from '../creatures/index.ts';
import trained from '../creatures/trained.json' with { type: 'json' };

export const SKILLS = ['easy', 'medium', 'hard'] as const;
export type Skill = (typeof SKILLS)[number];

export interface Rival {
  name: string;
  /** Which starter body it has. */
  body: string;
  look: Look;
  /** Two rivals with the same body use different brains. */
  second?: boolean;
}

export const RIVALS: readonly Rival[] = [
  { name: 'Biscuit', body: 'Dog', look: { color: 5, pattern: 2, eyes: 0, hat: 0 } },
  { name: 'Stilts', body: 'Biped', look: { color: 6, pattern: 0, eyes: 2, hat: 1 } },
  { name: 'Boing', body: 'Frog', look: { color: 7, pattern: 2, eyes: 3, hat: 0 } },
  { name: 'Pinchy', body: 'Crab', look: { color: 4, pattern: 1, eyes: 2, hat: 3 } },
  { name: 'Noodle', body: 'Worm', look: { color: 8, pattern: 1, eyes: 1, hat: 2 } },
  { name: 'Gerald', body: 'Gerald', look: { color: 5, pattern: 1, eyes: 3, hat: 5 } },
  { name: 'Waffles', body: 'Dog', look: { color: 9, pattern: 3, eyes: 1, hat: 4 }, second: true },
  { name: 'Sprocket', body: 'Biped', look: { color: 3, pattern: 1, eyes: 4, hat: 6 }, second: true },
];

const BRAINS = trained as unknown as Record<string, Partial<Record<CourseId, string[]>>>;

export function fromBase64(text: string): Genes {
  const raw = atob(text);
  return Int8Array.from(raw, (c) => (c.charCodeAt(0) << 24) >> 24);
}

const bodies = new Map<string, Creature>();

export function rivalCreature(rival: Rival): Creature {
  let creature = bodies.get(rival.name);
  if (!creature) {
    creature = { ...structuredClone(CREATURES.find((c) => c.name === rival.body)!), name: rival.name, look: rival.look };
    bodies.set(rival.name, creature);
  }
  return creature;
}

/** The brain a rival uses. Each course has its own, in three strengths. */
export function rivalGenes(rival: Rival, course: CourseId, skill: Skill): Genes {
  const brains = BRAINS[rival.body]?.[course] ?? [];
  // Stored slowest first, two for each skill.
  const text = brains[SKILLS.indexOf(skill) * 2 + (rival.second ? 0 : 1)] ?? brains.at(-1);
  return text ? fromBase64(text) : new Int8Array(brainSize(rivalCreature(rival)));
}
