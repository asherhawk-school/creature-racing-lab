import type { CourseId, Level } from '../core/courses.ts';
import type { RaceSetup, RaceSummary } from '../core/race.ts';
import type { Racer } from './racer.ts';
import { db } from './store.ts';

export interface BestTime {
  name: string;
  time: number;
  date: number;
}

export interface Records {
  races: number;
  wins: number;
  podiums: number;
  falls: number;
  metres: number;
  cups: { name: string; cup: string; date: number }[];
  /** Best time of each creature, by course and level, then by creature id. */
  bests: Record<string, Record<string, BestTime>>;
}

const EMPTY: Records = { races: 0, wins: 0, podiums: 0, falls: 0, metres: 0, cups: [], bests: {} };

export const bestKey = (course: CourseId, level: Level): string => `${course}/${level}`;

class RecordBook {
  data: Records = structuredClone(EMPTY);

  async load(): Promise<void> {
    this.data = { ...structuredClone(EMPTY), ...(await db.get<Records>('meta', 'records')) };
  }

  /** The quickest time by anyone of the player's creatures. */
  record(course: CourseId, level: Level): BestTime | null {
    const all = Object.values(this.data.bests[bestKey(course, level)] ?? {});
    return all.sort((a, b) => a.time - b.time)[0] ?? null;
  }

  /** Writes a race down. Returns the lanes that beat their own best time. */
  async add(setup: Pick<RaceSetup, 'course' | 'level'>, racers: Racer[], summary: RaceSummary): Promise<number[]> {
    const { data } = this;
    const better: number[] = [];
    if (racers.some((r) => r.petId)) data.races++;
    racers.forEach(({ petId, name }, i) => {
      if (!petId) return;
      const result = summary.results[i]!;
      const place = summary.order.indexOf(i) + 1;
      // Beating nobody is not a win.
      if (racers.length > 1 && result.time !== null) {
        if (place === 1) data.wins++;
        if (place <= 3) data.podiums++;
      }
      data.falls += result.falls;
      data.metres += result.distance;
      if (result.time === null) return;
      const table = (data.bests[bestKey(setup.course, setup.level)] ??= {});
      const old = table[petId];
      if (!old || result.time < old.time) {
        table[petId] = { name, time: result.time, date: Date.now() };
        better.push(i);
      }
    });
    await db.put('meta', 'records', data);
    return better;
  }

  async addCup(name: string, cup: string): Promise<void> {
    this.data.cups.push({ name, cup, date: Date.now() });
    await db.put('meta', 'records', this.data);
  }
}

export const records = new RecordBook();
