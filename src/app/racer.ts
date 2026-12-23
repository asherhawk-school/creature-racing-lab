import type { Genes } from '../core/brain.ts';
import type { CourseId } from '../core/courses.ts';
import type { Creature } from '../core/creature.ts';
import type { Pet } from './lab.ts';
import { rivalCreature, rivalGenes } from './rivals.ts';
import type { Rival, Skill } from './rivals.ts';

/** Somebody in a race: one of the player's creatures, or a rival. */
export interface Racer {
  name: string;
  creature: Creature;
  genes: Genes;
  petId?: string;
}

export function petRacer(pet: Pet): Racer | null {
  return pet.genes && { name: pet.creature.name, creature: pet.creature, genes: pet.genes, petId: pet.id };
}

export function rivalRacer(rival: Rival, course: CourseId, skill: Skill): Racer {
  return { name: rival.name, creature: rivalCreature(rival), genes: rivalGenes(rival, course, skill) };
}
