import { brainSize } from './brain.ts';
import type { Genes } from './brain.ts';
import { CONFIG } from './config.ts';
import { parseCreature } from './creature.ts';
import type { Creature, Limb, Point } from './creature.ts';
import { cleanLook } from './look.ts';

/**
 * Creature codes: a body, a brain, a name and a look, as text short enough to
 * paste in a message. Bodies live on a grid of centimetres and brains use one
 * byte per number, so a code holds both exactly and races match.
 *
 * Limb names are left out to save space. They do not affect the physics.
 */
const PREFIX = 'CR1';
/** Nothing legal is longer. Stops a pasted novel from wasting time. */
const MAX_CODE = 4000;
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export interface Decoded {
  creature: Creature;
  /** Null for a creature that has not been trained. */
  genes: Genes | null;
  /** False if the code comes from a version with other physics. */
  samePhysics: boolean;
}

export type DecodeResult = ({ ok: true } & Decoded) | { ok: false; error: string };

class Writer {
  readonly bytes: number[] = [];
  byte(value: number): void {
    this.bytes.push(value & 255);
  }
  /** Small numbers take one byte, bigger ones two or three. */
  count(value: number): void {
    let v = value;
    while (v >= 128) {
      this.bytes.push((v & 127) | 128);
      v = Math.floor(v / 128);
    }
    this.bytes.push(v);
  }
  signed(value: number): void {
    this.count(value < 0 ? -value * 2 - 1 : value * 2);
  }
}

class Reader {
  at = 0;
  readonly #bytes: Uint8Array;
  constructor(bytes: Uint8Array) {
    this.#bytes = bytes;
  }
  byte(): number {
    const value = this.#bytes[this.at++];
    if (value === undefined) throw new RangeError('The code ends too early.');
    return value;
  }
  count(): number {
    let value = 0;
    for (let shift = 1; shift <= 128 * 128; shift *= 128) {
      const b = this.byte();
      value += (b & 127) * shift;
      if (b < 128) return value;
    }
    throw new RangeError('A number in the code is too big.');
  }
  signed(): number {
    const v = this.count();
    return v % 2 ? -(v + 1) / 2 : v / 2;
  }
  take(length: number): Uint8Array {
    if (this.at + length > this.#bytes.length) throw new RangeError('The code ends too early.');
    this.at += length;
    return this.#bytes.slice(this.at - length, this.at);
  }
  get left(): number {
    return this.#bytes.length - this.at;
  }
}

function checksum(bytes: ArrayLike<number>, length: number): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < length; i++) hash = Math.imul(hash ^ bytes[i]!, 0x01000193);
  return ((hash >>> 16) ^ hash) & 0xffff;
}

function toText(bytes: number[]): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const chunk = (bytes[i]! << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    const letters = Math.min(4, bytes.length - i + 1);
    for (let k = 0; k < letters; k++) out += ALPHABET[(chunk >> (18 - 6 * k)) & 63];
  }
  return out;
}

function fromText(text: string): Uint8Array {
  const bytes = new Uint8Array(Math.floor((text.length * 3) / 4));
  let bits = 0;
  let held = 0;
  let at = 0;
  for (const letter of text) {
    held = ((held << 6) | ALPHABET.indexOf(letter)) & 0xffffff;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes[at++] = (held >> bits) & 255;
    }
  }
  return bytes;
}

const cm = (metres: number): number => Math.round(metres * 100);

export function encodeCreature(creature: Creature, genes: Genes | null): string {
  const w = new Writer();
  w.byte(CONFIG.physics.version);
  const name = new TextEncoder().encode(creature.name);
  w.count(name.length);
  for (const b of name) w.byte(b);
  const look = cleanLook(creature.look);
  w.byte(look.color * 16 + look.pattern);
  w.byte(look.eyes * 16 + look.hat);

  const { limbs, joints, muscles, footPads } = creature;
  const indexOf = new Map(limbs.map((limb, i) => [limb.id, i]));
  const index = (id: string): number => indexOf.get(id)!;
  // Parts of a body are close together, so steps between points are short.
  let px = 0, py = 0;
  const point = (p: Point) => {
    const x = cm(p[0]), y = cm(p[1]);
    w.signed(x - px);
    w.signed(y - py);
    px = x;
    py = y;
  };

  w.byte(limbs.length * 16 + (creature.head === undefined ? 0 : index(creature.head) + 1));
  for (const limb of limbs) {
    point(limb.from);
    point(limb.to);
    // The lowest bit says whether a weight follows.
    w.count(cm(limb.thickness) * 2 + (limb.weight === undefined ? 0 : 1));
    if (limb.weight !== undefined) w.count(Math.round(limb.weight * 10));
  }
  w.count(joints.length);
  for (const joint of joints) {
    w.byte(index(joint.a) * 16 + index(joint.b));
    point(joint.at);
    w.signed(joint.min);
    w.signed(joint.max);
  }
  w.count(muscles.length);
  for (const muscle of muscles) {
    w.byte(index(muscle.a) * 16 + index(muscle.b));
    point(muscle.aAt);
    point(muscle.bAt);
    w.count(muscle.strength / 10);
  }
  w.count(footPads.length);
  for (const pad of footPads) w.byte(index(pad.limb) * 2 + (pad.end === 'to' ? 1 : 0));

  if (genes) for (const gene of genes) w.byte(gene);
  const sum = checksum(w.bytes, w.bytes.length);
  w.byte(sum >> 8);
  w.byte(sum);
  return PREFIX + toText(w.bytes);
}

function decodeBody(r: Reader): unknown {
  const nameBytes = r.take(Math.min(r.count(), 200));
  // Leave out characters that are invisible or could mess up the page.
  const name = new TextDecoder().decode(nameBytes).replace(/[\p{C}\p{Zl}\p{Zp}\uFFFD]/gu, '').trim();
  const [a, b] = [r.byte(), r.byte()];
  const look = cleanLook({ color: a >> 4, pattern: a & 15, eyes: b >> 4, hat: b & 15 });
  let px = 0, py = 0;
  const point = (): Point => {
    px += r.signed();
    py += r.signed();
    return [px / 100, py / 100];
  };
  const id = (i: number) => `part ${i + 1}`;

  const first = r.byte();
  const head = first & 15;
  const limbs: Limb[] = [];
  for (let i = 0; i < first >> 4; i++) {
    const from = point();
    const to = point();
    const packed = r.count();
    limbs.push({
      id: id(i), from, to, thickness: Math.floor(packed / 2) / 100, ...(packed % 2 && { weight: r.count() / 10 }),
    });
  }
  // The loops below stop at the end of the code, however big the counts claim to be.
  const joints: unknown[] = [];
  for (let i = r.count(); i > 0; i--) {
    const pair = r.byte();
    joints.push({ a: id(pair >> 4), b: id(pair & 15), at: point(), min: r.signed(), max: r.signed() });
  }
  const muscles: unknown[] = [];
  for (let i = r.count(), n = 1; i > 0; i--, n++) {
    const pair = r.byte();
    muscles.push({
      id: `muscle ${n}`, a: id(pair >> 4), aAt: point(), b: id(pair & 15), bAt: point(), strength: r.count() * 10,
    });
  }
  const footPads: unknown[] = [];
  for (let i = r.count(); i > 0; i--) {
    const pad = r.byte();
    footPads.push({ limb: id(pad >> 1), end: pad % 2 ? 'to' : 'from' });
  }
  return { format: 1, name: name || 'Stranger', look, limbs, joints, muscles, footPads, ...(head > 0 && { head: id(head - 1) }) };
}

/**
 * Reads a code that anybody could have written. Never throws. The body goes
 * through the same checks as a creature file, so nothing over the building
 * limits gets in.
 */
export function decodeCreature(text: string): DecodeResult {
  const damaged = { ok: false, error: 'This code is damaged or incomplete. Copy the whole code and try again.' } as const;
  if (text.length > MAX_CODE * 4) return { ok: false, error: 'That is far too long to be a creature code.' };
  // The code may arrive with other words around it, or split over lines.
  const word = text.split(/\s+/).find((w) => w.startsWith(PREFIX));
  const whole = text.replace(/\s+/g, '');
  const start = whole.indexOf(PREFIX);
  if (start < 0) return { ok: false, error: `Creature codes start with ${PREFIX}. This is something else.` };
  for (const code of new Set([word, whole.slice(start)])) {
    if (!code || code.length > MAX_CODE) continue;
    const letters = code.slice(PREFIX.length).replace(/[^A-Za-z0-9+/]+$/, '');
    if (/[^A-Za-z0-9+/]/.test(letters)) continue;
    const bytes = fromText(letters);
    if (bytes.length < 10) continue;
    const end = bytes.length - 2;
    if (checksum(bytes, end) !== bytes[end]! * 256 + bytes[end + 1]!) continue;
    return decodeBytes(bytes.slice(0, end));
  }
  return damaged;
}

function decodeBytes(bytes: Uint8Array): DecodeResult {
  try {
    const r = new Reader(bytes);
    const samePhysics = r.byte() === CONFIG.physics.version;
    const parsed = parseCreature(decodeBody(r));
    if (!parsed.ok) return { ok: false, error: `This creature breaks the building rules. ${parsed.errors[0]}` };
    const { creature } = parsed;
    if (r.left === 0) return { ok: true, creature, genes: null, samePhysics };
    if (r.left !== brainSize(creature)) return { ok: false, error: 'The brain in this code does not fit its body.' };
    const genes = new Int8Array(r.take(r.left));
    // -128 is not a brain number the game ever makes.
    for (let i = 0; i < genes.length; i++) if (genes[i] === -128) genes[i] = -127;
    return { ok: true, creature, genes, samePhysics };
  } catch {
    return { ok: false, error: 'This code does not describe a creature.' };
  }
}
