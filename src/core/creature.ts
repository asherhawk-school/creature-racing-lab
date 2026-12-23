import { CONFIG } from './config.ts';
import { PI, length } from './dmath.ts';
import { cleanLook } from './look.ts';
import type { Look } from './look.ts';

/**
 * The creature file format.
 *
 * Everything is drawn in one picture, in metres: x points forward, y points up.
 * Limbs, joints and muscle ends are all given as points in that picture, so the
 * drawing is also the resting pose. Only the shape matters, not the height
 * above zero, because the simulation sets the creature down on the ground.
 */
export type Point = readonly [x: number, y: number];

export interface Limb {
  id: string;
  from: Point;
  to: Point;
  thickness: number;
  /** kg. Left out, it follows from the size. */
  weight?: number;
}

export interface Joint {
  a: string;
  b: string;
  at: Point;
  /** How far limb b may turn against limb a, in degrees from the drawn pose. */
  min: number;
  max: number;
}

export interface Muscle {
  id: string;
  a: string;
  aAt: Point;
  b: string;
  bAt: Point;
  /** Strongest pull or push, in newtons. */
  strength: number;
}

export interface FootPad {
  limb: string;
  end: 'from' | 'to';
}

export interface Creature {
  format: 1;
  name: string;
  limbs: Limb[];
  joints: Joint[];
  muscles: Muscle[];
  footPads: FootPad[];
  /** Id of the limb that must not hit the ground, if it has one. */
  head?: string;
  look?: Look;
}

export type ParseResult =
  | { ok: true; creature: Creature }
  | { ok: false; errors: string[] };

export function limbLength(limb: Limb): number {
  return length(limb.to[0] - limb.from[0], limb.to[1] - limb.from[1]);
}

/** Side-view area of a limb: a rectangle with a half circle on each end. */
function limbArea(limb: Limb): number {
  const r = limb.thickness / 2;
  return limbLength(limb) * limb.thickness + PI * r * r;
}

export function defaultLimbWeight(limb: Limb): number {
  return limbArea(limb) * CONFIG.limb.density;
}

export function limbWeight(limb: Limb): number {
  return limb.weight ?? defaultLimbWeight(limb);
}

export function totalWeight(creature: Creature): number {
  let sum = creature.footPads.length * CONFIG.footPad.weight;
  for (const limb of creature.limbs) sum += limbWeight(limb);
  return sum;
}

export function totalStrength(creature: Creature): number {
  let sum = 0;
  for (const muscle of creature.muscles) sum += muscle.strength;
  return sum;
}

export function muscleRestLength(muscle: Muscle): number {
  return length(muscle.bAt[0] - muscle.aAt[0], muscle.bAt[1] - muscle.aAt[1]);
}

/**
 * Bodies are kept on a grid of whole centimetres and degrees, so that a short
 * creature code can hold them exactly and a shared body is never rounded.
 */
export const snapLength = (metres: number): number => Math.round(metres * 100) / 100;
export const snapStrength = (newtons: number): number => Math.floor(newtons / 10 + 1e-9) * 10;
const snapWeight = (kg: number): number => Math.round(kg * 10) / 10;
export const snapPoint = (p: Point): Point => [snapLength(p[0]) + 0, snapLength(p[1]) + 0];

/** Distance from a point to the centre line of a limb. */
function distanceToLimb(limb: Limb, p: Point): number {
  const dx = limb.to[0] - limb.from[0];
  const dy = limb.to[1] - limb.from[1];
  const px = p[0] - limb.from[0];
  const py = p[1] - limb.from[1];
  const t = Math.min(1, Math.max(0, (px * dx + py * dy) / (dx * dx + dy * dy)));
  return length(px - t * dx, py - t * dy);
}

function isOnLimb(limb: Limb, p: Point): boolean {
  return distanceToLimb(limb, p) <= limb.thickness / 2 + CONFIG.joint.attachTolerance;
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isText = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= 40;
/** Nothing legal comes near 100 m, and huge numbers would break the physics. */
const isPoint = (v: unknown): v is Point =>
  Array.isArray(v) && v.length === 2 && v.every((n) => isNumber(n) && Math.abs(n) <= 100);

/**
 * Checks untrusted data and turns it into a Creature. Every problem is
 * reported, in words a player can act on. Never throws.
 */
export function parseCreature(data: unknown): ParseResult {
  const errors: string[] = [];
  const fail = (): ParseResult => ({ ok: false, errors });

  if (!isRecord(data)) return { ok: false, errors: ['This is not a creature file.'] };
  if (data.format !== 1) errors.push('The file needs "format": 1.');
  if (!isText(data.name)) errors.push('The creature needs a name of 1 to 40 characters.');

  const list = (key: string, min: number, max: number, label: string): unknown[] => {
    const value = data[key] ?? [];
    if (!Array.isArray(value)) {
      errors.push(`"${key}" must be a list.`);
      return [];
    }
    if (value.length < min || value.length > max) {
      errors.push(`A creature needs ${min} to ${max} ${label}, but this one has ${value.length}.`);
      // Do not walk through a huge list just to report more errors.
      return value.length > max ? [] : value;
    }
    return value;
  };

  const { limb: L, joint: J, muscle: M, footPad: F, budget } = CONFIG;

  const limbs = new Map<string, Limb>();
  for (const [i, raw] of list('limbs', L.minCount, L.maxCount, 'limbs').entries()) {
    const where = `Limb ${i + 1}`;
    if (!isRecord(raw) || !isText(raw.id) || !isPoint(raw.from) || !isPoint(raw.to) || !isNumber(raw.thickness)) {
      errors.push(`${where} needs an id, a "from" point, a "to" point and a thickness.`);
      continue;
    }
    const limb: Limb = {
      id: raw.id, from: snapPoint(raw.from), to: snapPoint(raw.to), thickness: snapLength(raw.thickness),
    };
    if (limbs.has(limb.id)) errors.push(`Two limbs are both called "${limb.id}".`);
    limbs.set(limb.id, limb);

    const len = limbLength(limb);
    if (len < L.minLength || len > L.maxLength) {
      errors.push(`Limb "${limb.id}" is ${len.toFixed(2)} m long. It must be ${L.minLength} to ${L.maxLength} m.`);
    }
    if (limb.thickness < L.minThickness || limb.thickness > L.maxThickness) {
      errors.push(`Limb "${limb.id}" is ${limb.thickness} m thick. It must be ${L.minThickness} to ${L.maxThickness} m.`);
    }
    if (raw.weight !== undefined) {
      const normal = defaultLimbWeight(limb);
      const lo = normal * L.minWeightFactor;
      const hi = normal * L.maxWeightFactor;
      if (!isNumber(raw.weight) || raw.weight < lo || raw.weight > hi) {
        errors.push(`Limb "${limb.id}" must weigh ${lo.toFixed(1)} to ${hi.toFixed(1)} kg for its size.`);
      } else {
        limb.weight = snapWeight(raw.weight);
      }
    }
  }

  // Looks up both ends of a joint or muscle and reports what is missing.
  const pair = (where: string, a: string, b: string): [Limb, Limb] | null => {
    const limbA = limbs.get(a);
    const limbB = limbs.get(b);
    if (!limbA) errors.push(`${where} points to a limb called "${a}", which does not exist.`);
    if (!limbB) errors.push(`${where} points to a limb called "${b}", which does not exist.`);
    if (!limbA || !limbB) return null;
    if (limbA === limbB) {
      errors.push(`${where} must connect two different limbs.`);
      return null;
    }
    return [limbA, limbB];
  };

  const joints: Joint[] = [];
  const jointPairs = new Set<string>();
  const maxJoints = (L.maxCount * (L.maxCount - 1)) / 2;
  for (const [i, raw] of list('joints', 1, maxJoints, 'joints').entries()) {
    const where = `Joint ${i + 1}`;
    if (!isRecord(raw) || !isText(raw.a) || !isText(raw.b) || !isPoint(raw.at) || !isNumber(raw.min) || !isNumber(raw.max)) {
      errors.push(`${where} needs limbs "a" and "b", an "at" point, and "min" and "max" angles.`);
      continue;
    }
    const joint: Joint = { a: raw.a, b: raw.b, at: snapPoint(raw.at), min: Math.round(raw.min), max: Math.round(raw.max) };
    joints.push(joint);
    const ends = pair(where, joint.a, joint.b);
    if (!ends) continue;
    const key = JSON.stringify([joint.a, joint.b].sort());
    if (jointPairs.has(key)) errors.push(`Limbs "${joint.a}" and "${joint.b}" are joined twice.`);
    jointPairs.add(key);
    for (const limb of ends) {
      if (!isOnLimb(limb, joint.at)) errors.push(`${where} does not touch limb "${limb.id}".`);
    }
    if (joint.min < -J.maxAngle || joint.max > J.maxAngle || joint.min > 0 || joint.max < 0) {
      errors.push(`${where} needs "min" from -${J.maxAngle} to 0 and "max" from 0 to ${J.maxAngle} degrees.`);
    } else if (joint.max - joint.min < J.minRange) {
      errors.push(`${where} must be able to turn at least ${J.minRange} degrees.`);
    }
  }

  const muscles: Muscle[] = [];
  const muscleIds = new Set<string>();
  for (const [i, raw] of list('muscles', M.minCount, M.maxCount, 'muscles').entries()) {
    const where = `Muscle ${i + 1}`;
    if (
      !isRecord(raw) || !isText(raw.id) || !isText(raw.a) || !isText(raw.b) ||
      !isPoint(raw.aAt) || !isPoint(raw.bAt) || !isNumber(raw.strength)
    ) {
      errors.push(`${where} needs an id, limbs "a" and "b", points "aAt" and "bAt", and a strength.`);
      continue;
    }
    const muscle: Muscle = {
      id: raw.id, a: raw.a, aAt: snapPoint(raw.aAt), b: raw.b, bAt: snapPoint(raw.bAt),
      strength: snapStrength(raw.strength),
    };
    muscles.push(muscle);
    if (muscleIds.has(muscle.id)) errors.push(`Two muscles are both called "${muscle.id}".`);
    muscleIds.add(muscle.id);
    if (muscle.strength < M.minStrength || muscle.strength > M.maxStrength) {
      errors.push(`Muscle "${muscle.id}" has strength ${muscle.strength}. It must be ${M.minStrength} to ${M.maxStrength} N.`);
    }
    const ends = pair(`Muscle "${muscle.id}"`, muscle.a, muscle.b);
    if (!ends) continue;
    if (!isOnLimb(ends[0], muscle.aAt)) errors.push(`Muscle "${muscle.id}" does not touch limb "${muscle.a}".`);
    if (!isOnLimb(ends[1], muscle.bAt)) errors.push(`Muscle "${muscle.id}" does not touch limb "${muscle.b}".`);
    if (muscleRestLength(muscle) < M.minRestLength) {
      errors.push(`Muscle "${muscle.id}" is too short. It must be at least ${M.minRestLength} m.`);
    }
  }

  const footPads: FootPad[] = [];
  const padKeys = new Set<string>();
  for (const [i, raw] of list('footPads', 0, F.maxCount, 'foot pads').entries()) {
    const where = `Foot pad ${i + 1}`;
    if (!isRecord(raw) || !isText(raw.limb) || (raw.end !== 'from' && raw.end !== 'to')) {
      errors.push(`${where} needs a "limb" and an "end" that is "from" or "to".`);
      continue;
    }
    if (!limbs.has(raw.limb)) errors.push(`${where} points to a limb called "${raw.limb}", which does not exist.`);
    const key = JSON.stringify([raw.limb, raw.end]);
    if (padKeys.has(key)) errors.push(`${where} is in the same place as another one.`);
    padKeys.add(key);
    footPads.push({ limb: raw.limb, end: raw.end });
  }

  if (data.head !== undefined && (!isText(data.head) || !limbs.has(data.head))) {
    errors.push('The "head" must be the id of one of the limbs.');
  }

  if (errors.length > 0) return fail();

  const creature: Creature = {
    format: 1, name: data.name as string, limbs: [...limbs.values()], joints, muscles, footPads,
  };
  if (data.head !== undefined) creature.head = data.head as string;
  if (data.look !== undefined) creature.look = cleanLook(data.look);

  const loose = looseLimbs(creature);
  if (loose.length > 0) {
    errors.push(`Every limb must be joined to the body. Loose: ${loose.map((id) => `"${id}"`).join(', ')}.`);
  }
  const weight = totalWeight(creature);
  if (weight > budget.weight) {
    errors.push(`The creature weighs ${weight.toFixed(1)} kg. The limit is ${budget.weight} kg.`);
  }
  const strength = totalStrength(creature);
  if (strength > budget.strength) {
    errors.push(`The muscles add up to ${strength.toFixed(0)} N. The limit is ${budget.strength} N.`);
  }
  return errors.length > 0 ? fail() : { ok: true, creature };
}

/** Limbs that cannot be reached from the first limb through joints. */
function looseLimbs(creature: Creature): string[] {
  const reached = new Set<string>([creature.limbs[0]!.id]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const { a, b } of creature.joints) {
      if (reached.has(a) !== reached.has(b)) {
        reached.add(a).add(b);
        grew = true;
      }
    }
  }
  return creature.limbs.map((l) => l.id).filter((id) => !reached.has(id));
}

/** Reads creature JSON text. Never throws. */
export function parseCreatureText(text: string): ParseResult {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { ok: false, errors: ['This file is not valid JSON.'] };
  }
  return parseCreature(data);
}
