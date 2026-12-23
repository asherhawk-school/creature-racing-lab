/**
 * Races the champions that trainStarter.ts saved over the official courses.
 * Writes the rivals' brains, and a report of who is best at what.
 * node scripts/pickRivals.ts [workers] [champions to try per course]
 */
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { CONFIG } from '../src/core/config.ts';
import { COURSE_IDS, buildTrack, raceLength, raceTrack } from '../src/core/courses.ts';
import type { CourseId, Level } from '../src/core/courses.ts';
import type { RaceResult } from '../src/core/race.ts';
import { CREATURES } from '../src/creatures/index.ts';
import { courseSpeed } from '../src/core/courses.ts';
import { nodePool } from './nodePool.ts';

const [workers = '4', tries = '10'] = process.argv.slice(2);
const pool = nodePool(Number(workers));
const folder = new URL('../runs/brains/', import.meta.url);
const files = readdirSync(folder).filter((f) => f.endsWith('.json'));

interface Tried {
  genes: string;
  /** Average over the practice and the normal course, so that nobody is good at only one. */
  speed: number;
  result: RaceResult;
  practice: RaceResult;
}

const decode = (text: string) => Int8Array.from(Buffer.from(text, 'base64'));

/** Races that were run before. The same body, brain and course always give the same result. */
const memory = new URL('../runs/races.json', import.meta.url);
/** Changes when the ground of a course does. */
const ground = (course: CourseId, level: Level) => createHash('sha1').update(JSON.stringify(buildTrack(raceTrack(course, level)))).digest('base64');
const known: Record<string, RaceResult> = existsSync(memory) ? JSON.parse(readFileSync(memory, 'utf8')) : {};
const checkMemory = new URL('../runs/checked.json', import.meta.url);
const checked: Record<string, boolean> = existsSync(checkMemory) ? JSON.parse(readFileSync(checkMemory, 'utf8')) : {};
const race = async (name: string, genes: string, course: CourseId, level: Level): Promise<RaceResult> => {
  const creature = CREATURES.find((c) => c.name === name)!;
  const key = createHash('sha1').update(JSON.stringify([CONFIG.physics.version, creature, genes, ground(course, level), raceLength(course, level)])).digest('base64');
  return known[key] ??= (await pool.race({ course, level, seed: 1, entrants: [{ creature, genes: decode(genes) }] })).results[0]!;
};

/**
 * A brain that only works at one physics step size is using a bug. Training
 * checks its champions for this, but not the brains in between.
 */
const honest = async (name: string, genes: string, course: CourseId): Promise<boolean> => {
  const creature = CREATURES.find((c) => c.name === name)!;
  const key = createHash('sha1').update(JSON.stringify([CONFIG.physics.version, creature, genes, ground(course, 'race'), 'half step on 5'])).digest('base64');
  if (!(key in checked)) {
    // Several pieces of ground, because one unlucky fall proves nothing.
    const jobs = [1, 2, 3, 4, 5].map((seed) => ({ genes: decode(genes), track: raceTrack(course, 'race', seed), seconds: CONFIG.attempt.seconds, uprightBonus: 0 }));
    const total = async (stepsPerSecond: number) =>
      (await pool.run(creature, jobs.map((job) => ({ ...job, stepsPerSecond })))).reduce((sum, r) => sum + r.distance, 0) / jobs.length;
    const [normal, half] = await Promise.all([total(CONFIG.physics.stepsPerSecond), total(CONFIG.physics.stepsPerSecond * 2)]);
    checked[key] = normal < CONFIG.learning.halfStepFrom || half >= normal * CONFIG.learning.halfStepShare;
    remember();
  }
  return checked[key]!;
};

/** Weakest first. Finishing the normal course counts for more than being quick on the easy one. */
const byStrength = (a: Tried, b: Tried) =>
  Number(a.result.time !== null) - Number(b.result.time !== null) || a.speed - b.speed;

/** Six brains, slowest first: a slow, a middle and a fast pair. */
function ladder(tried: Tried[]): Tried[] {
  const best = tried.at(-1)!;
  const near = (share: number, taken: Tried[]) => tried
    .filter((t) => !taken.includes(t))
    .sort((a, b) => Math.abs(a.speed - best.speed * share) - Math.abs(b.speed - best.speed * share))[0] ?? best;
  const picked: Tried[] = [best];
  for (const share of [0.92, 0.72, 0.65, 0.45, 0.35]) picked.push(near(share, picked));
  return picked.sort(byStrength);
}

/** Called often, so that a run that is stopped early can carry on later. */
function remember(): void {
  writeFileSync(memory, JSON.stringify(known, (_, v: unknown) => (v instanceof Promise ? undefined : v)));
  writeFileSync(checkMemory, JSON.stringify(checked));
}

const trained: Record<string, Partial<Record<CourseId, string[]>>> = {};
const report: string[] = [];
await Promise.all(CREATURES.flatMap(({ name }) => COURSE_IDS.map(async (course) => {
  const all = files.filter((f) => f.startsWith(`${name}-${course}-`))
    .flatMap((f) => JSON.parse(readFileSync(new URL(f, folder), 'utf8')) as { distance: number; genes: string }[]);
  if (all.length === 0) return;
  // The best few by training distance, plus an even spread of the rest.
  all.sort((a, b) => a.distance - b.distance);
  const count = Math.min(all.length, Number(tries));
  const spread = Array.from({ length: count }, (_, i) => all[Math.round((i * (all.length - 1)) / Math.max(1, count - 1))]!);
  const chosen = [...new Set([...spread, ...all.slice(-4)].map((c) => c.genes))];
  const tried = await Promise.all(chosen.map(async (genes): Promise<Tried> => {
    const [result, practice] = await Promise.all([race(name, genes, course, 'race'), race(name, genes, course, 'practice')]);
    return { genes, result, practice, speed: (courseSpeed(course, 'race', result) + courseSpeed(course, 'practice', practice)) / 2 };
  }));
  tried.sort(byStrength);
  remember();
  // Every brain that goes into the game is checked. One that cheats is replaced, and its replacement is checked too.
  let caught = 0;
  let six = ladder(tried);
  for (;;) {
    const fair = await Promise.all(six.map((t) => honest(name, t.genes, course)));
    const cheats = six.filter((_, i) => !fair[i]);
    if (cheats.length === 0) break;
    const left = tried.filter((t) => !cheats.includes(t));
    caught += tried.length - left.length;
    if (left.length === 0) { console.log(`${name} ${course}: every brain cheats, so the last ones stay`); break; }
    tried.splice(0, tried.length, ...left);
    six = ladder(tried);
  }
  (trained[name] ??= {})[course] = six.map((t) => t.genes);
  const best = tried.at(-1)!;
  const hard = await race(name, best.genes, course, 'hard');
  const show = (r: RaceResult) => (r.time !== null ? `${r.time.toFixed(1)} s` : `${r.distance.toFixed(0)} m`);
  report.push(`${course.padEnd(8)} ${name.padEnd(7)} ${best.speed.toFixed(2)} m/s  normal ${show(best.result)}  practice ${show(best.practice)}  hard ${show(hard)}  fastest normal ${Math.max(...tried.map((t) => courseSpeed(course, 'race', t.result))).toFixed(2)}  cheats ${caught}  finishers ${tried.filter((t) => t.result.time !== null).length}/${tried.length}  ladder ${six.map((t) => t.speed.toFixed(2)).join(' ')}`);
})));
pool.stop();
remember();

if (process.argv.includes('--write')) {
  writeFileSync(new URL('../src/creatures/trained.json', import.meta.url), JSON.stringify(trained));
}
const order = (line: string) => COURSE_IDS.indexOf(line.split(' ')[0] as CourseId) * 100 - Number(/([\d.]+) m\/s/.exec(line)![1]);
console.log(report.sort((a, b) => order(a) - order(b)).join('\n'));
