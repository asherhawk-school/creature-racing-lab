import { CONFIG } from './config.ts';
import { PI, clamp, sin } from './dmath.ts';
import { createRandom } from './random.ts';
import type { Random } from './random.ts';
import { FLAT_GROUND } from './terrain.ts';
import type { Terrain } from './terrain.ts';

export const COURSE_IDS = ['flat', 'hills', 'stairs', 'ice', 'hurdles'] as const;
export type CourseId = (typeof COURSE_IDS)[number];

export const LEVELS = ['practice', 'race', 'hard'] as const;
export type Level = (typeof LEVELS)[number];

export interface CourseInfo {
  name: string;
  challenge: string;
  /** Metres from start to finish. Practice is half of this. */
  length: number;
}

export const COURSES: Record<CourseId, CourseInfo> = {
  flat: { name: 'Flat', challenge: 'Pure speed', length: 100 },
  hills: { name: 'Hills', challenge: 'Power uphill, control downhill', length: 60 },
  stairs: { name: 'Stairs', challenge: 'Lifting feet high', length: 40 },
  ice: { name: 'Ice', challenge: 'Almost no grip', length: 60 },
  hurdles: { name: 'Hurdles', challenge: 'Jumping at the right time', length: 60 },
};

/** Difficulty runs from 0 (nearly flat) to 1 (the hard version). */
export const LEVEL_DIFFICULTY: Record<Level, number> = { practice: 0.4, race: 0.7, hard: 1 };

/** Everything needed to rebuild exactly the same piece of ground. */
export interface Track {
  course: CourseId;
  difficulty: number;
  seed: number;
  /** Height of random bumps, in metres. */
  roughness: number;
}

/** The official track for a race. Everyone who races it gets the same ground. */
export function raceTrack(course: CourseId, level: Level, seed = 1): Track {
  const roughness = course === 'flat' && level === 'hard' ? CONFIG.course.hardFlatBumps : 0;
  return { course, difficulty: LEVEL_DIFFICULTY[level], seed, roughness };
}

export function raceLength(course: CourseId, level: Level): number {
  return COURSES[course].length * (level === 'practice' ? 0.5 : 1);
}

/** Seconds until a race is called off. */
export function raceTimeLimit(course: CourseId, level: Level): number {
  return CONFIG.course.baseSeconds + raceLength(course, level) * CONFIG.course.secondsPerMetre;
}

/**
 * Average speed over a whole course. A creature that did not finish gets its
 * distance over the full time limit, so a quick start that ends in a ditch
 * does not look good.
 */
export function courseSpeed(course: CourseId, level: Level, { time, distance }: { time: number | null; distance: number }): number {
  return time !== null ? raceLength(course, level) / time : distance / raceTimeLimit(course, level);
}

/** Room before the start line and after the longest course, in metres. */
const RUN_IN = 60;
const RUN_OUT = 60;

/** Builds the ground for a track. The same track always gives the same ground. */
export function buildTrack(track: Track): Terrain {
  const { course, roughness } = track;
  const difficulty = clamp(track.difficulty, 0, 1);
  if (course === 'flat' && roughness === 0) return FLAT_GROUND;

  const C = CONFIG.course;
  const random = createRandom(track.seed * 7919 + COURSE_IDS.indexOf(course));
  const end = COURSES[course].length + RUN_OUT;
  const x = [-RUN_IN, C.startPlatform];
  const y = [0, 0];
  const add = (px: number, py: number) => { x.push(px); y.push(py); };
  const between = (lo: number, hi: number) => lo + (hi - lo) * random();

  if (course === 'stairs' && difficulty > 0) {
    const rise = C.stairRise * difficulty;
    let at = C.startPlatform + between(0, 1);
    while (at < end) {
      const steps = 3 + Math.floor(random() * 3);
      let height = 0;
      for (let i = 0; i < steps * 2; i++) {
        add(at, height);
        height += i < steps ? rise : -rise;
        add(at, height);
        at += i === steps - 1 ? 1.2 : between(C.stairRun * 0.85, C.stairRun * 1.15);
      }
      // Cancel tiny rounding left over from adding and removing the same steps.
      y[y.length - 1] = 0;
      at += between(0.8, 1.8);
    }
    add(at, 0);
  } else if (course === 'hurdles' && difficulty > 0) {
    const height = C.hurdleHeight * difficulty;
    let at = C.startPlatform + between(1, 2.5);
    while (at < end) {
      add(at, 0);
      add(at, height);
      add(at + C.hurdleWidth, height);
      add(at + C.hurdleWidth, 0);
      at += between(C.hurdleGap * 0.8, C.hurdleGap * 1.2);
    }
    add(at, 0);
  } else {
    const height = course === 'hills' ? hills(random, difficulty) : () => 0;
    const zero = height(C.startPlatform);
    for (let at = C.startPlatform + C.spacing; at < end; at += C.spacing) {
      // Let the hills grow over the first metres, so nobody starts on a slope.
      const grow = clamp((at - C.startPlatform) / 3, 0, 1);
      add(at, (height(at) - zero) * grow + between(-roughness, roughness));
    }
  }

  return { x, y, friction: course === 'ice' ? iceGrip(difficulty) : CONFIG.ground.friction };
}

function hills(random: Random, difficulty: number): (at: number) => number {
  const size = CONFIG.course.hillHeight * difficulty;
  const long = 9 + 5 * random();
  const short = 4 + 3 * random();
  const a = 2 * PI * random();
  const b = 2 * PI * random();
  return (at) => size * (0.6 * sin((2 * PI * at) / long + a) + 0.4 * sin((2 * PI * at) / short + b));
}

/** Grip fades from normal ground to ice as the difficulty goes up. */
function iceGrip(difficulty: number): number {
  const steps = CONFIG.course.iceGrip;
  const at = difficulty * (steps.length - 1);
  const i = Math.min(steps.length - 2, Math.floor(at));
  return (steps[i]! + (steps[i + 1]! - steps[i]!) * (at - i)) * CONFIG.ground.friction;
}
