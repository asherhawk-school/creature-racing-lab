/**
 * Races the champions that trainStarter.ts saved over the official courses.
 * Writes the rivals' brains, and a report of who is best at what.
 * node scripts/pickRivals.ts [workers] [champions to try per course]
 */
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { CONFIG } from '../src/core/config.ts';
import { COURSE_IDS } from '../src/core/courses.ts';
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
  speed: number;
  result: RaceResult;
}

const decode = (text: string) => Int8Array.from(Buffer.from(text, 'base64'));

/** Races that were run before. The same body, brain and course always give the same result. */
const memory = new URL('../runs/races.json', import.meta.url);
const known: Record<string, RaceResult> = existsSync(memory) ? JSON.parse(readFileSync(memory, 'utf8')) : {};
const race = async (name: string, genes: string, course: CourseId, level: Level): Promise<RaceResult> => {
  const creature = CREATURES.find((c) => c.name === name)!;
  const key = createHash('sha1').update(JSON.stringify([CONFIG.physics.version, creature, genes, course, level])).digest('base64');
  return known[key] ??= (await pool.race({ course, level, seed: 1, entrants: [{ creature, genes: decode(genes) }] })).results[0]!;
};

/** Six brains, slowest first: a slow, a middle and a fast pair. */
function ladder(tried: Tried[]): Tried[] {
  const best = tried.at(-1)!;
  const near = (share: number, taken: Tried[]) => tried
    .filter((t) => !taken.includes(t))
    .sort((a, b) => Math.abs(a.speed - best.speed * share) - Math.abs(b.speed - best.speed * share))[0] ?? best;
  const picked: Tried[] = [best];
  for (const share of [0.92, 0.72, 0.65, 0.45, 0.35]) picked.push(near(share, picked));
  return picked.sort((a, b) => a.speed - b.speed);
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
    const result = await race(name, genes, course, 'race');
    return { genes, result, speed: courseSpeed(course, 'race', result) };
  }));
  tried.sort((a, b) => a.speed - b.speed);
  const six = ladder(tried);
  (trained[name] ??= {})[course] = six.map((t) => t.genes);
  const best = tried.at(-1)!;
  const others = await Promise.all((['practice', 'hard'] as const).map((level) => race(name, best.genes, course, level)));
  const show = (r: RaceResult) => (r.time !== null ? `${r.time.toFixed(1)} s` : `${r.distance.toFixed(0)} m`);
  report.push(`${course.padEnd(8)} ${name.padEnd(7)} ${best.speed.toFixed(2)} m/s  normal ${show(best.result)}  practice ${show(others[0]!)}  hard ${show(others[1]!)}  finishers ${tried.filter((t) => t.result.time !== null).length}/${tried.length}  ladder ${six.map((t) => t.speed.toFixed(2)).join(' ')}`);
})));
pool.stop();
writeFileSync(memory, JSON.stringify(known));

if (process.argv.includes('--write')) {
  writeFileSync(new URL('../src/creatures/trained.json', import.meta.url), JSON.stringify(trained));
}
const order = (line: string) => COURSE_IDS.indexOf(line.split(' ')[0] as CourseId) * 100 - Number(/([\d.]+) m\/s/.exec(line)![1]);
console.log(report.sort((a, b) => order(a) - order(b)).join('\n'));
