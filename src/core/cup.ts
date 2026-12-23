import { CONFIG } from './config.ts';
import { COURSE_IDS } from './courses.ts';
import type { CourseId } from './courses.ts';
import { createRandom } from './random.ts';

/** Tournament rules, as plain data that can be saved between races. */
export interface Cup {
  kind: 'league' | 'knockout';
  /** How many take part. Entrants are numbered from 0. */
  size: number;
  races: CupRace[];
}

export interface CupRace {
  /** Which round it belongs to, from 0. */
  round: number;
  course: CourseId;
  /** Entrant numbers in lane order. Empty until the rounds before are done. */
  entrants: number[];
  /** Entrant numbers from first to last, once it has been run. */
  order: number[] | null;
}

export const LEAGUE_POINTS = [10, 8, 6, 5, 4, 3, 2, 1] as const;

/** Everybody races everybody, once on each course. */
export function startLeague(size: number): Cup {
  if (size < 2 || size > CONFIG.race.maxLanes) throw new RangeError('A league needs 2 to 8 creatures.');
  const all = Array.from({ length: size }, (_, i) => i);
  return {
    kind: 'league', size,
    races: COURSE_IDS.map((course, round) => ({ round, course, entrants: all, order: null })),
  };
}

/** One against one. The loser goes home. Each round has its own course. */
export function startKnockout(size: number, seed: number): Cup {
  if (size !== 2 && size !== 4 && size !== 8) throw new RangeError('A knockout needs 2, 4 or 8 creatures.');
  const random = createRandom(seed);
  const shuffled = <T>(list: readonly T[]): T[] => {
    const out = [...list];
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [out[i], out[j]] = [out[j]!, out[i]!];
    }
    return out;
  };
  const draw = shuffled(Array.from({ length: size }, (_, i) => i));
  const courses = shuffled(COURSE_IDS);
  const races: CupRace[] = [];
  for (let round = 0, matches = size / 2; matches >= 1; round++, matches /= 2) {
    for (let m = 0; m < matches; m++) {
      races.push({ round, course: courses[round]!, entrants: round === 0 ? draw.slice(m * 2, m * 2 + 2) : [], order: null });
    }
  }
  return { kind: 'knockout', size, races };
}

/** The next race to run, or null when the cup is over. */
export function nextRace(cup: Cup): number | null {
  const next = cup.races.findIndex((race) => race.order === null);
  return next < 0 ? null : next;
}

/** Writes down a result. `order` holds places in the race, as lane numbers. */
export function recordResult(cup: Cup, index: number, order: number[]): Cup {
  const race = cup.races[index];
  if (!race || race.order || race.entrants.length === 0) throw new RangeError('That race cannot be run now.');
  const races = cup.races.map((r) => ({ ...r }));
  races[index]!.order = order.map((lane) => race.entrants[lane]!);
  if (cup.kind === 'knockout') {
    // Once a whole round is done, its winners meet in the next one.
    const round = races.filter((r) => r.round === race.round);
    const after = races.filter((r) => r.round === race.round + 1);
    if (round.every((r) => r.order)) {
      after.forEach((r, m) => { r.entrants = [round[m * 2]!.order![0]!, round[m * 2 + 1]!.order![0]!]; });
    }
  }
  return { ...cup, races };
}

export interface Standing {
  entrant: number;
  points: number;
  wins: number;
}

/** The league table, best first. Wins decide a tie, then the latest race. */
export function standings(cup: Cup): Standing[] {
  const table: Standing[] = Array.from({ length: cup.size }, (_, entrant) => ({ entrant, points: 0, wins: 0 }));
  let last: number[] = [];
  for (const { order } of cup.races) {
    if (!order) continue;
    last = order;
    order.forEach((entrant, place) => { table[entrant]!.points += LEAGUE_POINTS[place] ?? 0; });
    table[order[0]!]!.wins++;
  }
  return table.sort((a, b) =>
    b.points - a.points || b.wins - a.wins || last.indexOf(a.entrant) - last.indexOf(b.entrant) || a.entrant - b.entrant);
}

/** The winner, once every race is done. */
export function champion(cup: Cup): number | null {
  if (nextRace(cup) !== null) return null;
  return cup.kind === 'league' ? standings(cup)[0]!.entrant : cup.races.at(-1)!.order![0]!;
}
