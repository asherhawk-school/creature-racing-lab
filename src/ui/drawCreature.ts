import { mainLimb } from '../core/brain.ts';
import type { Creature, Limb, Point } from '../core/creature.ts';
import { DEFAULT_LOOK } from '../core/look.ts';
import { footPadRadius } from '../core/simulation.ts';
import type { Simulation } from '../core/simulation.ts';
import { CanvasPainter } from './painter.ts';
import type { Painter } from './painter.ts';

/** World positions of every limb's two ends: fromX, fromY, toX, toY, and so on. */
export type Pose = Float32Array;

export type Mood = 'normal' | 'happy' | 'fallen';

/** Main color, shade for far legs, and accent for patterns. Same order as COLORS. */
export const PAINTS: readonly (readonly [base: number, shade: number, accent: number])[] = [
  [0xe8a86a, 0xb97f4c, 0xf7dcb4], [0x86ad66, 0x5f8347, 0xcfe3b4], [0x6fb0d8, 0x4a83aa, 0xcfe8f7],
  [0xa583c4, 0x795a97, 0xdccbec], [0xe57f6b, 0xb35746, 0xf9d0c6], [0xecc94f, 0xbd9a2b, 0xfff0b8],
  [0x8593a1, 0x5e6b78, 0xccd5dd], [0x72c4a7, 0x4a957b, 0xd0f0e3], [0xe895b2, 0xb7668a, 0xfad9e4],
  [0x9a7257, 0x6d4d38, 0xd9bfa9],
];

const INK = 0x3a2a22;
const MUSCLE = { rest: 0x8a6f63, pull: 0xc8402f, push: 0x2b6cb0 };
const HIGHLIGHT = 0xffd83d;

export function readPose(sim: Simulation, out?: Pose): Pose {
  const count = sim.creature.limbs.length;
  const pose = out ?? new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    const p = sim.limbPose(i);
    pose[i * 4] = p.fromX;
    pose[i * 4 + 1] = p.fromY;
    pose[i * 4 + 2] = p.toX;
    pose[i * 4 + 3] = p.toY;
  }
  return pose;
}

export function restPose(creature: Creature): Pose {
  return Float32Array.from(creature.limbs.flatMap((l) => [...l.from, ...l.to]));
}

export function readEfforts(sim: Simulation, out?: Float32Array): Float32Array {
  const efforts = out ?? new Float32Array(sim.muscleCount);
  for (let i = 0; i < efforts.length; i++) efforts[i] = sim.musclePose(i).effort;
  return efforts;
}

export interface DrawOptions {
  /** Turns metres into pixels. */
  x: (metres: number) => number;
  y: (metres: number) => number;
  scale: number;
  efforts?: Float32Array | undefined;
  muscles?: boolean | undefined;
  mood?: Mood | undefined;
  highlightLimb?: number | undefined;
  highlightMuscle?: number | undefined;
}

/** Facts about a body that do not change while it moves. */
interface Anatomy {
  body: number;
  face: number;
  /** Middle of the face and a point on top of it, in the drawn pose. */
  eye: Point;
  crown: Point;
}

const anatomies = new WeakMap<Creature, Anatomy>();

function anatomyOf(creature: Creature): Anatomy {
  let known = anatomies.get(creature);
  if (known) return known;
  const body = mainLimb(creature);
  const { limbs } = creature;
  let face = limbs.findIndex((l) => l.id === creature.head);
  if (face < 0) {
    // No head: put the face on whatever is furthest forward, above the feet.
    const front = (l: Limb) => Math.max(l.from[0], l.to[0]) + 0.3 * Math.max(l.from[1], l.to[1]);
    face = limbs.reduce((best, l, i) => (front(l) > front(limbs[best]!) ? i : best), 0);
  }
  const limb = limbs[face]!;
  // The free end carries the face: the end further from the main body, or the front one.
  const main = limbs[body]!;
  const middle: Point = [(main.from[0] + main.to[0]) / 2, (main.from[1] + main.to[1]) / 2];
  const away = (p: Point) => (face === body ? p[0] : Math.hypot(p[0] - middle[0], p[1] - middle[1]));
  const [end, other] = away(limb.to) >= away(limb.from) ? [limb.to, limb.from] : [limb.from, limb.to];
  const r = limb.thickness / 2;
  // Eyes sit a little back from the tip, hats a little further.
  const back = (d: number): Point => {
    const len = Math.hypot(end[0] - other[0], end[1] - other[1]) || 1;
    return [end[0] + ((other[0] - end[0]) * d) / len, end[1] + ((other[1] - end[1]) * d) / len];
  };
  const eyeAt = back(r * 0.1);
  const hatAt = back(r * 0.7);
  known = {
    body, face,
    eye: [eyeAt[0] + r * 0.2, eyeAt[1] + r * 0.25],
    crown: [hatAt[0], hatAt[1] + r * 0.8],
  };
  anatomies.set(creature, known);
  return known;
}

function mix(a: number, b: number, t: number): number {
  let out = 0;
  for (const shift of [16, 8, 0]) {
    const from = (a >> shift) & 255;
    const to = (b >> shift) & 255;
    out |= Math.round(from + (to - from) * t) << shift;
  }
  return out;
}

/** Draws a creature in any pose. Used by races, training, the editor and pictures. */
export function drawCreature(p: Painter, creature: Creature, pose: Pose, o: DrawOptions): void {
  const { x, y, scale } = o;
  const { limbs, joints, muscles, footPads } = creature;
  const look = creature.look ?? DEFAULT_LOOK;
  const [base, shade, accent] = PAINTS[look.color] ?? PAINTS[0]!;
  const anatomy = anatomyOf(creature);
  const outline = Math.max(1, Math.min(2.5, scale * 0.014));

  /** Moves a point from the drawn pose along with its limb. Returns pixels. */
  const place = (limbIndex: number, px: number, py: number): [number, number] => {
    const limb = limbs[limbIndex]!;
    const k = limbIndex * 4;
    const rx = limb.to[0] - limb.from[0];
    const ry = limb.to[1] - limb.from[1];
    const wx = pose[k + 2]! - pose[k]!;
    const wy = pose[k + 3]! - pose[k + 1]!;
    const l2 = rx * rx + ry * ry || 1;
    const cos = (rx * wx + ry * wy) / l2;
    const sin = (rx * wy - ry * wx) / l2;
    const dx = px - limb.from[0];
    const dy = py - limb.from[1];
    return [x(pose[k]! + cos * dx - sin * dy), y(pose[k + 1]! + sin * dx + cos * dy)];
  };
  const indexOf = new Map(limbs.map((l, i) => [l.id, i]));

  limbs.forEach((limb, i) => {
    const k = i * 4;
    const x1 = x(pose[k]!), y1 = y(pose[k + 1]!), x2 = x(pose[k + 2]!), y2 = y(pose[k + 3]!);
    const far = i < anatomy.body;
    for (const pad of footPads) {
      if (pad.limb !== limb.id) continue;
      const [fx, fy] = pad.end === 'from' ? [x1, y1] : [x2, y2];
      p.circle(fx, fy, footPadRadius(limb.thickness) * scale, INK);
    }
    const width = limb.thickness * scale;
    if (i === o.highlightLimb) p.line(x1, y1, x2, y2, width + 10, HIGHLIGHT);
    p.line(x1, y1, x2, y2, width, INK);
    const inner = Math.max(1, width - outline * 2);
    p.line(x1, y1, x2, y2, inner, far ? shade : base);

    const mark = far ? base : accent;
    if (look.pattern === 1 && limb.thickness >= 0.09) {
      const nx = -(y2 - y1), ny = x2 - x1;
      const len = Math.hypot(nx, ny) || 1;
      const count = Math.max(2, Math.floor(len / (scale * 0.13)));
      for (let c = 1; c < count; c++) {
        const t = c / count;
        const cx = x1 + (x2 - x1) * t, cy = y1 + (y2 - y1) * t;
        const reach = inner * 0.36;
        p.line(cx - (nx / len) * reach, cy - (ny / len) * reach, cx + (nx / len) * reach, cy + (ny / len) * reach,
          Math.max(1.5, scale * 0.03), mark);
      }
    } else if (look.pattern === 2 && limb.thickness >= 0.09) {
      const len = Math.hypot(x2 - x1, y2 - y1) || 1;
      const count = Math.max(1, Math.floor(len / (scale * 0.12)));
      for (let c = 0; c < count; c++) {
        const t = (c + 0.5) / count;
        const side = (c % 2 ? 1 : -1) * inner * 0.18;
        p.circle(x1 + (x2 - x1) * t - ((y2 - y1) / len) * side, y1 + (y2 - y1) * t + ((x2 - x1) / len) * side, inner * 0.16, mark);
      }
    } else if (look.pattern === 3 && footPads.some((f) => f.limb === limb.id)) {
      const down = footPads.find((f) => f.limb === limb.id)!.end === 'to';
      const [ax, ay, bx, by] = down ? [x2, y2, x1, y1] : [x1, y1, x2, y2];
      p.line(ax, ay, ax + (bx - ax) * 0.35, ay + (by - ay) * 0.35, inner, mark);
    }
  });

  if (o.muscles !== false) {
    muscles.forEach((muscle, i) => {
      const [x1, y1] = place(indexOf.get(muscle.a)!, muscle.aAt[0], muscle.aAt[1]);
      const [x2, y2] = place(indexOf.get(muscle.b)!, muscle.bAt[0], muscle.bAt[1]);
      const effort = o.efforts?.[i] ?? 0;
      const color = mix(MUSCLE.rest, effort < 0 ? MUSCLE.pull : MUSCLE.push, Math.sqrt(Math.min(1, Math.abs(effort))));
      const width = (0.018 + muscle.strength * 0.000024) * scale;
      if (i === o.highlightMuscle) p.line(x1, y1, x2, y2, width + 0.05 * scale, HIGHLIGHT);
      p.line(x1, y1, x2, y2, width, color);
    });
    for (const joint of joints) {
      const [jx, jy] = place(indexOf.get(joint.a)!, joint.at[0], joint.at[1]);
      p.circle(jx, jy, 0.03 * scale, INK);
      p.circle(jx, jy, 0.02 * scale, 0xfff6e6);
    }
  }

  drawFace(p, creature, anatomy, place, scale, look.eyes, o.mood ?? 'normal');
  if (look.hat > 0) drawHat(p, creature, anatomy, place, look.hat, accent);
}

type Place = (limb: number, x: number, y: number) => [number, number];

function drawFace(
  p: Painter, creature: Creature, { face, eye }: Anatomy, place: Place, scale: number, style: number, mood: Mood,
): void {
  const r = Math.max(0.05, creature.limbs[face]!.thickness / 2);
  const size = r * (style === 3 ? 0.62 : style === 4 ? 0.7 : 0.45);
  const at = (dx: number, dy: number) => place(face, eye[0] + dx * r, eye[1] + dy * r);
  const stroke = Math.max(1, r * 0.16 * scale);
  // Two eyes sit side by side, as if the head were turned slightly to us.
  const centres: [number, number][] = style === 4 ? [[-0.1, 0]] : [[-0.62, 0.05], [0.18, 0]];
  for (const [i, [cx, cy]] of centres.entries()) {
    if (mood === 'fallen') {
      for (const s of [-1, 1]) {
        const [x1, y1] = at(cx - 0.28, cy - 0.28 * s);
        const [x2, y2] = at(cx + 0.28, cy + 0.28 * s);
        p.line(x1, y1, x2, y2, stroke, INK);
      }
      continue;
    }
    const [ex, ey] = at(cx, cy);
    if (mood === 'happy') {
      const [x1, y1] = at(cx - 0.3, cy - 0.08);
      const [mx, my] = at(cx, cy + 0.24);
      const [x2, y2] = at(cx + 0.3, cy - 0.08);
      p.line(x1, y1, mx, my, stroke, INK);
      p.line(mx, my, x2, y2, stroke, INK);
      continue;
    }
    p.circle(ex, ey, size * scale + 1, INK);
    p.circle(ex, ey, size * scale, 0xffffff);
    const [px, py] = at(cx + (style === 3 && i === 0 ? -0.15 : 0.14), cy + (style === 3 && i === 1 ? 0.18 : -0.05));
    p.circle(px, py, size * 0.52 * scale, INK);
    if (style === 1 || style === 2) {
      // A lid: level for sleepy eyes, slanted for fierce ones.
      const slant = style === 2 ? (i === 0 ? -0.2 : -0.28) : 0;
      const [x1, y1] = at(cx - 0.45, cy + 0.26 - slant);
      const [x2, y2] = at(cx + 0.45, cy + 0.26 + slant);
      p.line(x1, y1, x2, y2, stroke * 1.6, INK);
    }
  }
}

function drawHat(p: Painter, creature: Creature, { face, crown }: Anatomy, place: Place, hat: number, accent: number): void {
  const r = Math.max(0.06, creature.limbs[face]!.thickness / 2);
  const shape = (points: number[], color: number) => {
    const out: number[] = [];
    for (let i = 0; i < points.length; i += 2) out.push(...place(face, crown[0] + points[i]! * r, crown[1] + points[i + 1]! * r));
    p.polygon(out, color);
  };
  switch (hat) {
    case 1:
      shape([-1.2, 0, 1.2, 0, 1.2, 0.22, -1.2, 0.22], 0x2b2b33);
      shape([-0.75, 0.2, 0.75, 0.2, 0.8, 1.7, -0.8, 1.7], 0x2b2b33);
      shape([-0.76, 0.22, 0.76, 0.22, 0.77, 0.52, -0.77, 0.52], 0xc8402f);
      break;
    case 2:
      shape([-0.75, 0, 0.75, 0, 0, 1.9], 0xe5509a);
      shape([-0.5, 0.63, 0.5, 0.63, 0.33, 1.07, -0.33, 1.07], 0xffd83d);
      shape([-0.2, 1.75, 0.2, 1.75, 0.2, 2.1, -0.2, 2.1], 0xffffff);
      break;
    case 3:
      shape([-0.85, 0, 0.85, 0, 1, 1.15, 0.45, 0.6, 0, 1.35, -0.45, 0.6, -1, 1.15], 0xf2b91d);
      shape([-0.15, 0.2, 0.15, 0.2, 0.15, 0.5, -0.15, 0.5], 0xc8402f);
      break;
    case 4:
      shape([-0.95, 0, 0.95, 0, 0.85, 0.65, 0.4, 1.05, -0.4, 1.05, -0.85, 0.65], 0x2b6cb0);
      shape([-1, -0.05, 1, -0.05, 1, 0.3, -1, 0.3], 0xf4f1ea);
      break;
    case 5:
      shape([-0.9, 0, 0.9, 0, 0.7, 0.55, 0, 0.8, -0.7, 0.55], 0xc8402f);
      shape([-0.07, 0.7, 0.07, 0.7, 0.07, 1.15, -0.07, 1.15], 0x3a2a22);
      shape([-1.1, 1.1, 0, 1.2, 1.1, 1.1, 1.1, 1.3, 0, 1.22, -1.1, 1.3], 0xffd83d);
      break;
    case 6:
      shape([-1.05, -0.35, 1.05, -0.35, 1.05, 0.02, -1.05, 0.02], accent);
      shape([-1.05, -0.2, -1.8, 0.2, -1.7, -0.3], accent);
      break;
    case 7:
      shape([-0.7, 0, 0.7, 0, 0.7, 0.8, -0.7, 0.8], 0xffffff);
      shape([-0.95, 0.7, 0.95, 0.7, 1.15, 1.2, 0.7, 1.65, -0.7, 1.65, -1.15, 1.2], 0xffffff);
      shape([-0.72, 0, 0.72, 0, 0.72, 0.15, -0.72, 0.15], 0xccd5dd);
      break;
  }
}

/** A small still picture of a creature. */
export function thumbnail(creature: Creature, width: number, height: number, label?: string): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  const ratio = Math.min(3, window.devicePixelRatio || 1);
  canvas.width = width * ratio;
  canvas.height = height * ratio;
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;
  if (label) {
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', label);
  } else canvas.setAttribute('aria-hidden', 'true');
  const context = canvas.getContext('2d')!;
  context.scale(ratio, ratio);

  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const l of creature.limbs) {
    const r = l.thickness / 2;
    x0 = Math.min(x0, l.from[0] - r, l.to[0] - r);
    x1 = Math.max(x1, l.from[0] + r, l.to[0] + r);
    y0 = Math.min(y0, l.from[1] - r, l.to[1] - r);
    y1 = Math.max(y1, l.from[1] + r, l.to[1] + r);
  }
  if ((creature.look?.hat ?? 0) > 0) y1 += 0.15;
  const scale = Math.min((width - 8) / (x1 - x0), (height - 8) / (y1 - y0), 220);
  drawCreature(new CanvasPainter(context), creature, restPose(creature), {
    x: (m) => width / 2 + (m - (x0 + x1) / 2) * scale,
    y: (m) => height - 4 - (m - y0) * scale,
    scale, muscles: false,
  });
  return canvas;
}
