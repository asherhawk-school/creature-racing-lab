import { brainSize } from '../core/brain.ts';
import type { Genes } from '../core/brain.ts';
import type { Level } from '../core/courses.ts';
import { parseCreature } from '../core/creature.ts';
import type { Creature } from '../core/creature.ts';
import { CREATURES } from '../creatures/index.ts';
import type { Subject } from '../learn/trainer.ts';
import type { Report } from '../ui/courseChart.ts';
import { db } from './store.ts';

/** One of the player's creatures: a body, and a brain once it has trained. */
/** Browsers only offer randomUUID on pages they call secure, and a file is not always one. */
function newId(): string {
  return crypto.randomUUID?.() ?? Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
}

export interface Pet {
  id: string;
  creature: Creature;
  genes: Genes | null;
  /** Generations of training behind this brain. */
  generations: number;
  trainedOn: Subject | null;
  created: number;
  /** How it last did on every course, and after how much training that was. */
  report?: { level: Level; generations: number; results: Report } | undefined;
}

/** The player's creatures, kept in memory and saved on every change. */
class Lab extends EventTarget {
  pets: Pet[] = [];

  async load(): Promise<void> {
    const saved = await db.all<Pet>('creatures');
    // Saved data may come from an older version, so check it like any file.
    this.pets = saved.flatMap((pet) => {
      const result = parseCreature(pet?.creature);
      if (!result.ok || typeof pet.id !== 'string') return [];
      const fits = pet.genes instanceof Int8Array && pet.genes.length === brainSize(result.creature);
      return [{ ...pet, creature: result.creature, genes: fits ? pet.genes : null }];
    }).sort((a, b) => a.created - b.created);
    // Starters that are new in this version are added once. Deleted ones stay away.
    const given = new Set((await db.get<string[]>('meta', 'starters')) ?? this.pets.map((pet) => pet.creature.name));
    const missing = CREATURES.filter((c) => !given.has(c.name));
    if (missing.length === 0) return;
    for (const [i, creature] of missing.entries()) await this.add(creature, null, Date.now() + i);
    await db.put('meta', 'starters', [...given, ...missing.map((c) => c.name)]);
  }

  get(id: string): Pet | undefined {
    return this.pets.find((pet) => pet.id === id);
  }

  async add(creature: Creature, genes: Genes | null = null, created = Date.now()): Promise<Pet> {
    const pet: Pet = {
      id: newId(), creature: structuredClone(creature), genes, generations: 0, trainedOn: null, created,
    };
    this.pets.push(pet);
    await this.save(pet);
    return pet;
  }

  /** A second creature with the same body and brain, to try changes on. */
  async copy(pet: Pet): Promise<Pet> {
    const copy = await this.add({ ...pet.creature, name: this.freeName(pet.creature.name) }, pet.genes && pet.genes.slice());
    copy.generations = pet.generations;
    copy.trainedOn = pet.trainedOn;
    await this.save(copy);
    return copy;
  }

  async save(pet: Pet): Promise<void> {
    await db.put('creatures', pet.id, pet);
    this.dispatchEvent(new Event('change'));
  }

  async remove(id: string): Promise<void> {
    this.pets = this.pets.filter((pet) => pet.id !== id);
    await db.remove('creatures', id);
    await db.remove('training', id);
    this.dispatchEvent(new Event('change'));
  }

  /** A name nobody else in the lab has. */
  freeName(wanted: string): string {
    const taken = new Set(this.pets.map((pet) => pet.creature.name));
    let name = wanted.slice(0, 36);
    for (let i = 2; taken.has(name); i++) name = `${wanted.slice(0, 36)} ${i}`;
    return name;
  }
}

export const lab = new Lab();
