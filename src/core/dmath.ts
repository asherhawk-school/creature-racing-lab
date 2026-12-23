/**
 * Math that gives the same bits in every browser.
 *
 * JavaScript only guarantees exact results for + - * / and Math.sqrt.
 * Math.sin, Math.cos, Math.atan2, Math.hypot, Math.exp and friends may differ
 * between Chrome, Safari and Firefox, which would make shared races drift
 * apart. Simulation code must use these versions instead. A test enforces it.
 */

export const PI = 3.141592653589793;
const HALF_PI = PI / 2;
const TWO_PI = PI * 2;

/** Taylor series, accurate to about 1e-13 for |x| <= PI/4. */
function sinSmall(x: number): number {
  const s = x * x;
  return x * (1 + s * (-1 / 6 + s * (1 / 120 + s * (-1 / 5040 + s * (1 / 362880 + s * (-1 / 39916800 + s / 6227020800))))));
}

function cosSmall(x: number): number {
  const s = x * x;
  return 1 + s * (-1 / 2 + s * (1 / 24 + s * (-1 / 720 + s * (1 / 40320 + s * (-1 / 3628800 + s * (1 / 479001600 - s / 87178291200))))));
}

export function sin(x: number): number {
  const quarter = Math.round(x / HALF_PI);
  const r = x - quarter * HALF_PI;
  switch (((quarter % 4) + 4) % 4) {
    case 0: return sinSmall(r);
    case 1: return cosSmall(r);
    case 2: return -sinSmall(r);
    default: return -cosSmall(r);
  }
}

export function cos(x: number): number {
  const quarter = Math.round(x / HALF_PI);
  const r = x - quarter * HALF_PI;
  switch (((quarter % 4) + 4) % 4) {
    case 0: return cosSmall(r);
    case 1: return -sinSmall(r);
    case 2: return -cosSmall(r);
    default: return sinSmall(r);
  }
}

/** Arctangent for 0 <= x <= 1: halve the angle twice, then use the series. */
function atanUnit(x: number): number {
  let t = x / (1 + Math.sqrt(1 + x * x));
  t = t / (1 + Math.sqrt(1 + t * t));
  const s = t * t;
  let sum = 0;
  for (let k = 19; k >= 1; k -= 2) sum = 1 / k - s * sum;
  return 4 * t * sum;
}

export function atan2(y: number, x: number): number {
  const ax = Math.abs(x);
  const ay = Math.abs(y);
  if (ax === 0 && ay === 0) return 0;
  let a = ay <= ax ? atanUnit(ay / ax) : HALF_PI - atanUnit(ax / ay);
  if (x < 0) a = PI - a;
  return y < 0 ? -a : a;
}

/** Squashes any number into -1..1. A close match for tanh, built from + * / only. */
export function squash(x: number): number {
  if (x > 4.9) return 1;
  if (x < -4.9) return -1;
  const s = x * x;
  const y = (x * (135135 + s * (17325 + s * (378 + s)))) / (135135 + s * (62370 + s * (3150 + s * 28)));
  return y > 1 ? 1 : y < -1 ? -1 : y;
}

export function length(x: number, y: number): number {
  return Math.sqrt(x * x + y * y);
}

/** Wraps an angle into -PI..PI. */
export function wrapAngle(a: number): number {
  return a - TWO_PI * Math.round(a / TWO_PI);
}

export function clamp(x: number, lo: number, hi: number): number {
  return x < lo ? lo : x > hi ? hi : x;
}
