import { mainLimb } from './brain.ts';
import { CONFIG } from './config.ts';
import { limbLength, snapLength, snapPoint, snapStrength, totalStrength } from './creature.ts';
import type { Creature, Joint, Limb, Point } from './creature.ts';
import { PI, cos, length, sin } from './dmath.ts';

/**
 * Editing moves for the creature builder. Each takes a creature and returns a
 * changed copy, which makes undo as simple as keeping the old one.
 *
 * A creature being edited may break the rules for a while. parseCreature says
 * whether it is ready.
 */

type End = 'from' | 'to';

export function newCreature(name: string): Creature {
  return {
    format: 1, name, joints: [], muscles: [], footPads: [],
    limbs: [{ id: 'body', from: [-0.35, 0.7], to: [0.35, 0.7], thickness: 0.2 }],
  };
}

export const findLimb = (c: Creature, id: string): Limb | undefined => c.limbs.find((l) => l.id === id);

/** The closest point on a limb's centre line, as a fraction from 0 to 1. */
export function alongLimb(limb: Limb, p: Point): number {
  const dx = limb.to[0] - limb.from[0];
  const dy = limb.to[1] - limb.from[1];
  const t = ((p[0] - limb.from[0]) * dx + (p[1] - limb.from[1]) * dy) / (dx * dx + dy * dy || 1);
  return Math.min(1, Math.max(0, t));
}

export function pointAlong(limb: Limb, t: number): Point {
  return [limb.from[0] + t * (limb.to[0] - limb.from[0]), limb.from[1] + t * (limb.to[1] - limb.from[1])];
}

export function distanceTo(limb: Limb, p: Point): number {
  const q = pointAlong(limb, alongLimb(limb, p));
  return length(p[0] - q[0], p[1] - q[1]);
}

/** Moves a point into a limb if it is outside. */
function insideLimb(limb: Limb, p: Point): Point {
  const q = pointAlong(limb, alongLimb(limb, p));
  const d = length(p[0] - q[0], p[1] - q[1]);
  const r = limb.thickness / 2;
  return d <= r ? snapPoint(p) : snapPoint([q[0] + ((p[0] - q[0]) * r) / d, q[1] + ((p[1] - q[1]) * r) / d]);
}

function freeId(taken: Iterable<string>, wanted: string): string {
  const used = new Set(taken);
  if (!used.has(wanted)) return wanted;
  const stem = wanted.replace(/ \d+$/, '').slice(0, 34);
  for (let i = 2; ; i++) if (!used.has(`${stem} ${i}`)) return `${stem} ${i}`;
}

/** A limb and everything that hangs from it, seen from the main body. */
export function branchOf(c: Creature, id: string): Set<string> {
  const root = c.limbs[mainLimb(c)]?.id;
  if (id === root) return new Set(c.limbs.map((l) => l.id));
  // Walk out from the body without passing through the limb. Whatever cannot
  // be reached hangs from it.
  const reached = new Set<string>(root ? [root] : []);
  for (let grew = true; grew; ) {
    grew = false;
    for (const { a, b } of c.joints) {
      if (a === id || b === id || reached.has(a) === reached.has(b)) continue;
      reached.add(a).add(b);
      grew = true;
    }
  }
  // Only take what is really connected to the limb, not other loose parts.
  const branch = new Set([id]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const { a, b } of c.joints) {
      if (branch.has(a) === branch.has(b)) continue;
      const other = branch.has(a) ? b : a;
      if (reached.has(other)) continue;
      branch.add(other);
      grew = true;
    }
  }
  return branch;
}

/** The joint that holds a limb to the rest of the body. */
export function holdingJoint(c: Creature, id: string): Joint | undefined {
  const branch = branchOf(c, id);
  return c.joints.find((j) => (j.a === id && !branch.has(j.b)) || (j.b === id && !branch.has(j.a)));
}

const add = (p: Point, dx: number, dy: number): Point => snapPoint([p[0] + dx, p[1] + dy]);

/** Shifts a set of limbs, with their muscles' ends and the joints inside the set. */
function shift(c: Creature, ids: Set<string>, dx: number, dy: number): Creature {
  return {
    ...c,
    limbs: c.limbs.map((l) => (ids.has(l.id) ? { ...l, from: add(l.from, dx, dy), to: add(l.to, dx, dy) } : l)),
    joints: c.joints.map((j) => (ids.has(j.a) && ids.has(j.b) ? { ...j, at: add(j.at, dx, dy) } : j)),
    muscles: c.muscles.map((m) => ({
      ...m, aAt: ids.has(m.a) ? add(m.aAt, dx, dy) : m.aAt, bAt: ids.has(m.b) ? add(m.bAt, dx, dy) : m.bAt,
    })),
  };
}

export function addLimb(c: Creature, parentId: string, from: Point, to: Point, thickness: number): { creature: Creature; id: string } {
  const parent = findLimb(c, parentId)!;
  const start = snapPoint(pointAlong(parent, alongLimb(parent, from)));
  const id = freeId(c.limbs.map((l) => l.id), 'limb 1');
  const limb: Limb = { id, from: start, to: snapPoint(to), thickness: snapLength(thickness) };
  return {
    id,
    creature: {
      ...c, limbs: [...c.limbs, limb], joints: [...c.joints, { a: parentId, b: id, at: start, min: -50, max: 50 }],
    },
  };
}

/** Drags one end of a limb. Whatever hangs from the limb follows along. */
export function moveEnd(c: Creature, id: string, end: End, target: Point): Creature {
  const old = findLimb(c, id)!;
  const hold = holdingJoint(c, id);
  const parent = hold && findLimb(c, hold.a === id ? hold.b : hold.a);
  const holdAt = hold ? alongLimb(old, hold.at) : 0;
  // The end that is joined to the body can only slide along the body.
  const pinned = hold !== undefined && parent !== undefined && (end === 'from' ? holdAt < 0.05 : holdAt > 0.95);
  const goal = pinned ? pointAlong(parent, alongLimb(parent, target)) : target;
  let limb: Limb = { ...old, [end]: snapPoint(goal) };
  if (limbLength(limb) < CONFIG.limb.minLength) return c;

  /** Where a point on the old limb ends up on the new one. */
  const follow = (l: Limb) => {
    const ox = old.to[0] - old.from[0], oy = old.to[1] - old.from[1];
    const len = limbLength(old);
    const nx = l.to[0] - l.from[0], ny = l.to[1] - l.from[1];
    const nLen = limbLength(l);
    return (p: Point): Point => {
      const px = p[0] - old.from[0], py = p[1] - old.from[1];
      const t = (px * ox + py * oy) / (len * len);
      const side = (ox * py - oy * px) / len;
      return snapPoint([l.from[0] + t * nx - (side * ny) / nLen, l.from[1] + t * ny + (side * nx) / nLen]);
    };
  };
  let result: Creature = c;
  let place = follow(limb);
  if (hold && !pinned) {
    // Keep the joint to the body where it is, and move the limb instead.
    const moved = place(hold.at);
    const dx = hold.at[0] - moved[0], dy = hold.at[1] - moved[1];
    if (dx !== 0 || dy !== 0) {
      limb = { ...limb, from: add(limb.from, dx, dy), to: add(limb.to, dx, dy) };
      place = follow(limb);
    }
  }
  const branch = branchOf(c, id);
  for (const j of c.joints) {
    if (j === hold || (j.a !== id && j.b !== id)) continue;
    const child = j.a === id ? j.b : j.a;
    if (!branch.has(child)) continue;
    const at = place(j.at);
    result = shift(result, branchOf(c, child), at[0] - j.at[0], at[1] - j.at[1]);
    result = { ...result, joints: result.joints.map((k) => (k.a === j.a && k.b === j.b ? { ...k, at } : k)) };
  }
  return {
    ...result,
    limbs: result.limbs.map((l) => (l.id === id ? limb : l)),
    joints: result.joints.map((j) => (hold && j.a === hold.a && j.b === hold.b && pinned ? { ...j, at: limb[end] } : j)),
    muscles: result.muscles.map((m) => ({
      ...m,
      aAt: m.a === id ? insideLimb(limb, place(m.aAt)) : m.aAt,
      bAt: m.b === id ? insideLimb(limb, place(m.bAt)) : m.bAt,
    })),
  };
}

/** Drags a whole limb. A joined limb slides along whatever it is joined to. */
export function moveLimb(c: Creature, id: string, dx: number, dy: number): Creature {
  const hold = holdingJoint(c, id);
  const branch = branchOf(c, id);
  if (!hold) return shift(c, branch, dx, dy);
  const parent = findLimb(c, hold.a === id ? hold.b : hold.a)!;
  const at = snapPoint(pointAlong(parent, alongLimb(parent, [hold.at[0] + dx, hold.at[1] + dy])));
  const moved = shift(c, branch, at[0] - hold.at[0], at[1] - hold.at[1]);
  return { ...moved, joints: moved.joints.map((j) => (j.a === hold.a && j.b === hold.b ? { ...j, at } : j)) };
}

export function changeLimb(c: Creature, id: string, change: Partial<Omit<Limb, 'id'>>): Creature {
  const limbs = c.limbs.map((l) => (l.id === id ? { ...l, ...change } : l));
  const limb = limbs.find((l) => l.id === id)!;
  return {
    ...c, limbs,
    // A thinner limb may leave its muscles hanging in the air.
    muscles: c.muscles.map((m) => ({
      ...m, aAt: m.a === id ? insideLimb(limb, m.aAt) : m.aAt, bAt: m.b === id ? insideLimb(limb, m.bAt) : m.bAt,
    })),
  };
}

export function renameLimb(c: Creature, id: string, wanted: string): Creature {
  const name = wanted.trim().slice(0, 40);
  if (!name || name === id || findLimb(c, name)) return c;
  const swap = (x: string) => (x === id ? name : x);
  return {
    ...c,
    ...(c.head !== undefined && { head: swap(c.head) }),
    limbs: c.limbs.map((l) => ({ ...l, id: swap(l.id) })),
    joints: c.joints.map((j) => ({ ...j, a: swap(j.a), b: swap(j.b) })),
    muscles: c.muscles.map((m) => ({ ...m, a: swap(m.a), b: swap(m.b) })),
    footPads: c.footPads.map((f) => ({ ...f, limb: swap(f.limb) })),
  };
}

/** Removes a limb and everything that hangs from it. The main body stays. */
export function removeLimb(c: Creature, id: string): Creature {
  const gone = branchOf(c, id);
  if (gone.size === c.limbs.length) return c;
  const { head, ...rest } = c;
  return {
    ...rest,
    ...(head !== undefined && !gone.has(head) && { head }),
    limbs: c.limbs.filter((l) => !gone.has(l.id)),
    joints: c.joints.filter((j) => !gone.has(j.a) && !gone.has(j.b)),
    muscles: c.muscles.filter((m) => !gone.has(m.a) && !gone.has(m.b)),
    footPads: c.footPads.filter((f) => !gone.has(f.limb)),
  };
}

export function toggleFootPad(c: Creature, limb: string, end: End): Creature {
  const has = c.footPads.some((f) => f.limb === limb && f.end === end);
  return {
    ...c,
    footPads: has ? c.footPads.filter((f) => f.limb !== limb || f.end !== end) : [...c.footPads, { limb, end }],
  };
}

export function addMuscle(c: Creature, a: string, aAt: Point, b: string, bAt: Point, strength = defaultStrength(c, 1)): Creature {
  return {
    ...c,
    muscles: [...c.muscles, {
      id: freeId(c.muscles.map((m) => m.id), `${b.slice(0, 32)} muscle`),
      a, aAt: insideLimb(findLimb(c, a)!, aAt), b, bAt: insideLimb(findLimb(c, b)!, bAt), strength,
    }],
  };
}

/** A fair share of the strength that is left, for `count` new muscles. */
function defaultStrength(c: Creature, count: number): number {
  const share = (CONFIG.budget.strength - totalStrength(c)) / Math.max(1, count);
  return Math.max(CONFIG.muscle.minStrength, snapStrength(Math.min(700, share)));
}

/** Joints that bend but have no muscle to bend them. */
export function idleJoints(c: Creature): Joint[] {
  return c.joints.filter((j) => j.max - j.min > 25 && !c.muscles.some((m) =>
    (m.a === j.a && m.b === j.b) || (m.a === j.b && m.b === j.a)));
}

/** How far a joint is from the line between two points: the muscle's leverage. */
function leverage(p: Point, q: Point, joint: Point): number {
  const dx = q[0] - p[0], dy = q[1] - p[1];
  const len = length(dx, dy);
  return len < 1e-6 ? 0 : Math.abs(dx * (joint[1] - p[1]) - dy * (joint[0] - p[0])) / len;
}

/** Adds a sensible muscle to every joint that has none. */
export function fillMuscles(c: Creature): Creature {
  const idle = idleJoints(c).slice(0, CONFIG.muscle.maxCount - c.muscles.length);
  const strength = defaultStrength(c, idle.length);
  let result = c;
  for (const joint of idle) {
    const best = bestMuscle(findLimb(c, joint.a)!, findLimb(c, joint.b)!, joint);
    if (best) result = addMuscle(result, joint.a, best[0], joint.b, best[1], strength);
  }
  return result;
}

/** Tries many places for a muscle and keeps the one that turns the joint best. */
function bestMuscle(a: Limb, b: Limb, joint: Joint): [Point, Point] | null {
  const places = (limb: Limb): Point[] => {
    const at = alongLimb(limb, joint.at);
    const len = limbLength(limb);
    const nx = -(limb.to[1] - limb.from[1]) / len, ny = (limb.to[0] - limb.from[0]) / len;
    const out: Point[] = [];
    for (const reach of [0.12, 0.2, 0.3]) for (const way of [-1, 1]) {
      const t = at + (way * reach) / len;
      if (t < 0 || t > 1) continue;
      const p = pointAlong(limb, t);
      for (const side of [-0.8, 0.8]) {
        const r = (side * limb.thickness) / 2;
        out.push([p[0] + nx * r, p[1] + ny * r]);
      }
    }
    return out;
  };
  const turn = (p: Point, angle: number): Point => {
    const x = p[0] - joint.at[0], y = p[1] - joint.at[1];
    return [joint.at[0] + cos(angle) * x - sin(angle) * y, joint.at[1] + sin(angle) * x + cos(angle) * y];
  };
  let best: [Point, Point] | null = null;
  let bestScore = 0;
  for (const p of places(a)) for (const q of places(b)) {
    const rest = length(q[0] - p[0], q[1] - p[1]);
    if (rest < CONFIG.muscle.minRestLength + 0.02) continue;
    // Count how much of the joint's range the muscle can really drive.
    let good = 0;
    for (let i = 0; i <= 8; i++) {
      const at = turn(q, ((joint.min + ((joint.max - joint.min) * i) / 8) * PI) / 180);
      const stretch = length(at[0] - p[0], at[1] - p[1]) / rest;
      if (stretch >= CONFIG.muscle.minContraction && stretch <= CONFIG.muscle.maxExtension) {
        good += Math.min(0.1, leverage(p, at, joint.at));
      }
    }
    if (good > bestScore) {
      bestScore = good;
      best = [p, q];
    }
  }
  return best;
}

/** Copies a limb and everything on it. `place` says where each point goes. */
function copyBranch(c: Creature, id: string, place: (p: Point) => Point, behind: boolean, flip: boolean): Creature {
  const branch = branchOf(c, id);
  const hold = holdingJoint(c, id);
  if (!hold || branch.size === c.limbs.length) return c;
  const parent = findLimb(c, hold.a === id ? hold.b : hold.a)!;
  const ids = new Set(c.limbs.map((l) => l.id));
  const names = new Map<string, string>();
  for (const old of branch) {
    const fresh = freeId(ids, behind ? `far ${old.replace(/^near /, '')}`.slice(0, 40) : `${old} 2`.slice(0, 40));
    names.set(old, fresh);
    ids.add(fresh);
  }
  const at0 = place(hold.at);
  const at = snapPoint(pointAlong(parent, alongLimb(parent, at0)));
  // Keep the copy joined, even where the plain copy would miss the body.
  const go = (p: Point): Point => {
    const q = place(p);
    return snapPoint([q[0] + at[0] - at0[0], q[1] + at[1] - at0[1]]);
  };
  const name = (x: string) => names.get(x) ?? x;
  const limbs = c.limbs.filter((l) => branch.has(l.id)).map((l) => ({ ...l, id: name(l.id), from: go(l.from), to: go(l.to) }));
  const range = (j: Joint) => (flip ? { min: -j.max + 0, max: -j.min + 0 } : { min: j.min, max: j.max });
  const joints = c.joints.filter((j) => branch.has(j.a) || branch.has(j.b)).map((j) => ({
    a: name(j.a), b: name(j.b), at: j === hold ? at : go(j.at), ...range(j),
  }));
  const muscles: Creature['muscles'] = [...c.muscles];
  const all = [...c.limbs, ...limbs];
  for (const m of c.muscles) {
    if (!branch.has(m.a) && !branch.has(m.b)) continue;
    const a = all.find((l) => l.id === name(m.a))!;
    const b = all.find((l) => l.id === name(m.b))!;
    muscles.push({
      ...m, id: freeId(muscles.map((x) => x.id), `${name(m.b).slice(0, 32)} muscle`), a: a.id, b: b.id,
      aAt: insideLimb(a, go(m.aAt)), bAt: insideLimb(b, go(m.bAt)),
    });
  }
  return {
    ...c,
    // Limbs listed first are drawn behind the body.
    limbs: behind ? [...limbs, ...c.limbs] : [...c.limbs, ...limbs],
    joints: [...c.joints, ...joints],
    muscles,
    footPads: [...c.footPads, ...c.footPads.filter((f) => branch.has(f.limb)).map((f) => ({ ...f, limb: name(f.limb) }))],
  };
}

/** Gives a leg a partner on the far side of the body. */
export function twinLimb(c: Creature, id: string): Creature {
  return copyBranch(c, id, (p) => [p[0] - 0.06, p[1]], true, false);
}

/** Copies a leg from the front to the back, or the other way round. */
export function mirrorLimb(c: Creature, id: string): Creature {
  const hold = holdingJoint(c, id);
  if (!hold) return c;
  const parent = findLimb(c, hold.a === id ? hold.b : hold.a)!;
  const middle = (parent.from[0] + parent.to[0]) / 2;
  return copyBranch(c, id, (p) => [2 * middle - p[0], p[1]], false, true);
}

/** Turns the whole creature around. */
export function flipCreature(c: Creature): Creature {
  const flip = (p: Point): Point => [-p[0] + 0, p[1]];
  return {
    ...c,
    limbs: c.limbs.map((l) => ({ ...l, from: flip(l.from), to: flip(l.to) })),
    joints: c.joints.map((j) => ({ ...j, at: flip(j.at), min: -j.max + 0, max: -j.min + 0 })),
    muscles: c.muscles.map((m) => ({ ...m, aAt: flip(m.aAt), bAt: flip(m.bAt) })),
  };
}

export interface Warning {
  text: string;
  limb?: string;
  muscle?: string;
}

/** Things that are allowed, but probably not what the player wants. */
export function creatureWarnings(c: Creature): Warning[] {
  const out: Warning[] = [];
  for (const j of idleJoints(c)) {
    const limb = branchOf(c, j.b).size < c.limbs.length ? j.b : j.a;
    out.push({ text: `"${limb}" has no muscle, so it will only dangle.`, limb });
  }
  for (const m of c.muscles) {
    const joint = c.joints.find((j) => (j.a === m.a && j.b === m.b) || (j.a === m.b && j.b === m.a));
    if (joint && leverage(m.aAt, m.bAt, joint.at) < 0.015) {
      out.push({ text: `"${m.id}" pulls straight through its joint, so it can hardly turn it. Attach it to the side.`, muscle: m.id });
    }
  }
  if (c.footPads.length === 0 && c.limbs.length > 1) out.push({ text: 'It has no foot pads, so it may slip.' });
  if (c.head === undefined && c.limbs.length > 1) {
    out.push({ text: 'No limb is marked as the head, so it may learn to crawl on its face.' });
  }
  return out;
}
