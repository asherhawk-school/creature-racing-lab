import type { AttemptResult } from '../core/attempt.ts';
import { brainSize, geneToWeight, weightToGene } from '../core/brain.ts';
import type { Genes } from '../core/brain.ts';
import { CONFIG } from '../core/config.ts';
import { COURSE_IDS, LEVEL_DIFFICULTY } from '../core/courses.ts';
import type { CourseId, Level, Track } from '../core/courses.ts';
import type { Creature } from '../core/creature.ts';
import { askCma, nextRandom, startCma, tellCma } from './cma.ts';
import type { CmaState } from './cma.ts';
import type { Job, RunJobs } from './jobs.ts';

export type Subject = CourseId | 'mixed';

export interface GenerationRecord {
  /** Distance of the best attempt, and of the middle one, in metres. */
  best: number;
  middle: number;
  /** Distance of the current champion on the check tracks. */
  champion: number;
  difficulty: number;
}

export interface Champion {
  genes: Genes;
  generation: number;
  /** Average distance on the check tracks, in metres. */
  distance: number;
}

/** A brain that only worked by using a physics bug. */
export interface Cheater {
  genes: Genes;
  generation: number;
  /** Distance at the normal step size, and at half of it. */
  distance: number;
  honest: number;
}

/** Everything about a training run, as plain data that can be saved. */
export interface Training {
  creature: Creature;
  subject: Subject;
  level: Level;
  seed: number;
  population: number;
  cma: CmaState;
  difficulty: number;
  attempts: number;
  /** Seconds of real time spent training. */
  seconds: number;
  champion: Champion;
  /** Every champion that was a big step up, oldest first. */
  milestones: Champion[];
  history: GenerationRecord[];
  cheaters: Cheater[];
  /** The best attempt of a few early generations, to look back at. */
  snapshots: { generation: number; genes: Genes }[];
}

/** Generations to remember for the side-by-side replay. */
export const SNAPSHOT_GENERATIONS = [1, 10, 50];

const MAX_CHEATERS = 5;

export interface TrainingOptions {
  subject?: Subject;
  level?: Level;
  seed?: number;
  /** Start from this brain instead of from nothing. */
  from?: Genes;
  /** Brains per generation. Only tests change this. */
  population?: number;
}

export function startTraining(creature: Creature, options: TrainingOptions = {}): Training {
  const size = brainSize(creature);
  const seed = options.seed ?? 1;
  const from = options.from && Float64Array.from(options.from, geneToWeight);
  const genes = options.from ?? new Int8Array(size);
  const L = CONFIG.learning;
  return {
    creature,
    subject: options.subject ?? 'flat',
    level: options.level ?? 'race',
    seed,
    population: options.population ?? L.population,
    cma: startCma(size, from ? L.nextStep : L.firstStep, seed * 104729 + 1, from),
    // Always starts easy. That also shows how far this body can go at its best.
    difficulty: 0,
    attempts: 0,
    seconds: 0,
    champion: { genes, generation: 0, distance: 0 },
    milestones: [],
    history: [],
    cheaters: [],
    snapshots: [],
  };
}

const toGenes = (weights: Float64Array): Genes => Int8Array.from(weights, weightToGene);
const average = (values: number[]): number => values.reduce((a, b) => a + b, 0) / values.length;

const coursesOf = (subject: Subject): readonly CourseId[] => (subject === 'mixed' ? COURSE_IDS : [subject]);

/** Fixed tracks that every would-be champion runs, so champions compare fairly. */
function checkTracks(training: Training): Track[] {
  const difficulty = LEVEL_DIFFICULTY[training.level];
  const courses = coursesOf(training.subject);
  const count = Math.max(courses.length, CONFIG.learning.checkTracks);
  return Array.from({ length: count }, (_, i) => ({
    course: courses[i % courses.length]!,
    difficulty,
    seed: 900_001 + i,
    roughness: i === 0 ? 0 : CONFIG.learning.roughness / 2,
  }));
}

/** Runs one generation and updates the training in place. */
export async function runGeneration(training: Training, run: RunJobs): Promise<GenerationRecord> {
  const started = performance.now();
  const L = CONFIG.learning;
  const { creature, cma } = training;
  const generation = cma.generation;
  const seconds = CONFIG.attempt.seconds;
  const uprightBonus = CONFIG.attempt.uprightBonus * Math.max(0, 1 - generation / CONFIG.attempt.uprightFade);

  // Everyone in a generation runs the same ground, so luck does not pick the
  // winner. The next generation gets new ground, so nobody can memorize it.
  const courses = coursesOf(training.subject);
  const tracks = courses.map((course): Track => ({
    course,
    difficulty: training.difficulty,
    seed: Math.floor(nextRandom(cma) * 900_000) + 1,
    roughness: L.roughness * nextRandom(cma),
  }));

  const weights = askCma(cma, training.population);
  const genes = weights.map(toGenes);
  const jobs: Job[] = genes.flatMap((g) => tracks.map((track) => ({ genes: g, track, seconds, uprightBonus })));
  const results = await run(creature, jobs);
  const perBrain = genes.map((_, i) => results.slice(i * tracks.length, (i + 1) * tracks.length));
  const scores = perBrain.map((r) => average(r.map((one) => one.score)));
  const distances = perBrain.map((r) => average(r.map((one) => one.distance)));
  tellCma(cma, weights, scores);
  training.attempts += jobs.length;

  const winner = scores.indexOf(Math.max(...scores));
  if (SNAPSHOT_GENERATIONS.includes(cma.generation)) {
    training.snapshots.push({ generation: cma.generation, genes: genes[winner]! });
  }
  await updateChampion(training, run, [genes[winner]!, toGenes(cma.mean)]);

  const sorted = distances.toSorted((a, b) => a - b);
  const record: GenerationRecord = {
    best: sorted.at(-1)!,
    middle: sorted[sorted.length >> 1]!,
    champion: training.champion.distance,
    difficulty: training.difficulty,
  };
  training.history.push(record);
  adjustDifficulty(training, record);
  training.seconds += (performance.now() - started) / 1000;
  return record;
}

/** Tests would-be champions on the check tracks and crowns one that is better. */
async function updateChampion(training: Training, run: RunJobs, candidates: Genes[]): Promise<void> {
  const { creature, cma } = training;
  const seconds = CONFIG.attempt.seconds;
  const tracks = checkTracks(training);
  const jobsFor = (genes: Genes, stepsPerSecond?: number): Job[] =>
    tracks.map((track) => ({ genes, track, seconds, uprightBonus: 0, ...(stepsPerSecond && { stepsPerSecond }) }));
  const distance = (results: AttemptResult[]) => average(results.map((r) => r.distance));

  // A brain that was already trained has to be measured before others can beat it.
  if (training.history.length === 0 && training.champion.genes.some((g) => g !== 0)) {
    training.champion.distance = Math.max(0, distance(await run(creature, jobsFor(training.champion.genes))));
    training.milestones.push(training.champion);
  }

  const results = await run(creature, candidates.flatMap((g) => jobsFor(g)));
  training.attempts += results.length;
  const ranked = candidates
    .map((genes, i) => ({ genes, distance: distance(results.slice(i * tracks.length, (i + 1) * tracks.length)) }))
    .sort((a, b) => b.distance - a.distance);

  for (const { genes, distance: far } of ranked) {
    if (far <= training.champion.distance) return;
    // A gait that only works at one physics step size is using a bug.
    const half = far > CONFIG.learning.halfStepFrom
      ? await run(creature, jobsFor(genes, CONFIG.physics.stepsPerSecond * 2)) : [];
    training.attempts += half.length;
    const honest = half.length > 0 ? distance(half) : far;
    if (honest < far * CONFIG.learning.halfStepShare) {
      training.cheaters.push({ genes, generation: cma.generation, distance: far, honest });
      training.cheaters.sort((a, b) => b.distance - b.honest - (a.distance - a.honest));
      training.cheaters.length = Math.min(training.cheaters.length, MAX_CHEATERS);
      continue;
    }
    const last = training.milestones.at(-1);
    training.champion = { genes, generation: cma.generation, distance: far };
    if (!last || far >= last.distance + Math.max(0.5, last.distance * 0.15)) {
      training.milestones.push(training.champion);
    }
    return;
  }
}

/** Makes the ground harder once most of them cope with it, and easier when they do not. */
function adjustDifficulty(training: Training, { middle }: GenerationRecord): void {
  if (training.subject === 'flat') return;
  const L = CONFIG.learning;
  const furthest = Math.max(...training.history.map((record) => record.middle));
  const ready = Math.min(L.maxReady, Math.max(L.minReady, furthest * L.readyShare));
  const change = middle >= ready ? L.difficultyStep : middle < ready / 2 ? -L.difficultyStep : 0;
  training.difficulty = Math.max(0, Math.min(LEVEL_DIFFICULTY[training.level], training.difficulty + change));
}
