import dog from './dog.json' with { type: 'json' };
import biped from './biped.json' with { type: 'json' };
import worm from './worm.json' with { type: 'json' };
import frog from './frog.json' with { type: 'json' };
import crab from './crab.json' with { type: 'json' };
import gerald from './gerald.json' with { type: 'json' };
import { parseCreature } from '../core/creature.ts';
import type { Creature } from '../core/creature.ts';

/** The creatures that ship with the game. They pass the same checks as any file.
 * Gerald is a terrible design on purpose. */
export const CREATURES: Creature[] = [dog, biped, worm, frog, crab, gerald].map((data) => {
  const result = parseCreature(data);
  if (!result.ok) throw new Error(`${data.name}: ${result.errors.join(' ')}`);
  return result.creature;
});
