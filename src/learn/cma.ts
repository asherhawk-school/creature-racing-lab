/**
 * sep-CMA-ES: an evolution strategy that learns a separate step size for every
 * number. See Ros and Hansen, "A Simple Modification in CMA-ES Achieving Linear
 * Time and Space Complexity" (2008).
 *
 * All of its state is plain data, so training can be saved and resumed exactly.
 */
export interface CmaState {
  mean: Float64Array;
  /** Overall step size. */
  sigma: number;
  /** Squared step size per number. */
  variance: Float64Array;
  pathSigma: Float64Array;
  pathC: Float64Array;
  generation: number;
  /** State of the random generator. */
  random: number;
}

export function startCma(size: number, sigma: number, seed: number, mean?: ArrayLike<number>): CmaState {
  return {
    mean: mean ? Float64Array.from(mean) : new Float64Array(size),
    sigma,
    variance: new Float64Array(size).fill(1),
    pathSigma: new Float64Array(size),
    pathC: new Float64Array(size),
    generation: 0,
    random: seed >>> 0,
  };
}

/** Next random number in 0..1. Advances the saved state. */
export function nextRandom(state: { random: number }): number {
  state.random = (state.random + 0x6d2b79f5) >>> 0;
  let t = state.random;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

function normal(state: { random: number }): number {
  const u = 1 - nextRandom(state);
  const v = nextRandom(state);
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

/** Makes a new population around the current mean. */
export function askCma(state: CmaState, population: number): Float64Array[] {
  const n = state.mean.length;
  const spread = Float64Array.from(state.variance, (v) => state.sigma * Math.sqrt(v));
  return Array.from({ length: population }, () => {
    const x = new Float64Array(n);
    for (let i = 0; i < n; i++) x[i] = state.mean[i]! + spread[i]! * normal(state);
    return x;
  });
}

/** Moves toward what worked. Higher scores are better. */
export function tellCma(state: CmaState, population: Float64Array[], scores: number[]): void {
  const n = state.mean.length;
  const lambda = population.length;
  const mu = Math.floor(lambda / 2);
  const order = scores.map((_, i) => i).sort((a, b) => scores[b]! - scores[a]!);

  const weights = Array.from({ length: mu }, (_, i) => Math.log(mu + 0.5) - Math.log(i + 1));
  const total = weights.reduce((a, b) => a + b, 0);
  for (let i = 0; i < mu; i++) weights[i]! /= total;
  const muEff = 1 / weights.reduce((a, w) => a + w * w, 0);

  const cs = (muEff + 2) / (n + muEff + 5);
  const ds = 1 + cs + 2 * Math.max(0, Math.sqrt((muEff - 1) / (n + 1)) - 1);
  const cc = (4 + muEff / n) / (n + 4 + (2 * muEff) / n);
  // Learning one number per dimension is easier than a full matrix, so the
  // separable version may learn (n + 2) / 3 times faster.
  const faster = (n + 2) / 3;
  const c1 = Math.min(0.5, (faster * 2) / ((n + 1.3) ** 2 + muEff));
  const cMu = Math.min(1 - c1, (faster * 2 * (muEff - 2 + 1 / muEff)) / ((n + 2) ** 2 + muEff));
  const expected = Math.sqrt(n) * (1 - 1 / (4 * n) + 1 / (21 * n * n));

  const old = state.mean;
  const mean = new Float64Array(n);
  for (let k = 0; k < mu; k++) {
    const x = population[order[k]!]!;
    for (let i = 0; i < n; i++) mean[i]! += weights[k]! * x[i]!;
  }

  let pathLength = 0;
  const push = Math.sqrt(cs * (2 - cs) * muEff);
  for (let i = 0; i < n; i++) {
    const step = (mean[i]! - old[i]!) / state.sigma;
    state.pathSigma[i] = (1 - cs) * state.pathSigma[i]! + (push * step) / Math.sqrt(state.variance[i]!);
    pathLength += state.pathSigma[i]! ** 2;
  }
  pathLength = Math.sqrt(pathLength);
  state.generation++;
  const steady = pathLength / Math.sqrt(1 - (1 - cs) ** (2 * state.generation)) < (1.4 + 2 / (n + 1)) * expected;
  const pushC = steady ? Math.sqrt(cc * (2 - cc) * muEff) : 0;

  for (let i = 0; i < n; i++) {
    state.pathC[i] = (1 - cc) * state.pathC[i]! + pushC * ((mean[i]! - old[i]!) / state.sigma);
    let spread = 0;
    for (let k = 0; k < mu; k++) {
      const d = (population[order[k]!]![i]! - old[i]!) / state.sigma;
      spread += weights[k]! * d * d;
    }
    const v = (1 - c1 - cMu) * state.variance[i]! + c1 * state.pathC[i]! ** 2 + cMu * spread;
    state.variance[i] = Math.max(v, 1e-12);
  }
  state.sigma *= Math.exp(Math.min(1, (cs / ds) * (pathLength / expected - 1)));
  state.mean = mean;
}
