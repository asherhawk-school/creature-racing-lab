import { CONFIG } from './config.ts';

/** The shape of the ground, as corner points from left to right. */
export interface Terrain {
  /** Corner positions. Two corners may share an x, which makes a wall. */
  x: number[];
  y: number[];
  friction: number;
}

/** Endless level ground. */
export const FLAT_GROUND: Terrain = { x: [], y: [], friction: CONFIG.ground.friction };

/** Height of the ground at a position. Past the ends it stays level. */
export function groundHeight(terrain: Terrain, at: number): number {
  const { x, y } = terrain;
  const last = x.length - 1;
  if (last < 0) return 0;
  // Written so that NaN lands here too, instead of searching for ever.
  if (!(at > x[0]!)) return y[0]!;
  if (at >= x[last]!) return y[last]!;
  let lo = 0;
  let hi = last;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (x[mid]! <= at) lo = mid;
    else hi = mid;
  }
  const width = x[hi]! - x[lo]!;
  return width <= 0 ? y[hi]! : y[lo]! + ((y[hi]! - y[lo]!) * (at - x[lo]!)) / width;
}
