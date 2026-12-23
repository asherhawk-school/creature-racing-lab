import { Runner } from './attempt.ts';
import type { Genes } from './brain.ts';
import { CONFIG } from './config.ts';
import { buildTrack, raceLength, raceTimeLimit, raceTrack } from './courses.ts';
import type { CourseId, Level } from './courses.ts';
import type { Creature } from './creature.ts';
import type { Terrain } from './terrain.ts';

export interface Entrant {
  creature: Creature;
  genes: Genes;
}

export interface RaceSetup {
  course: CourseId;
  level: Level;
  /** Which version of the ground. Everybody in a race gets the same one. */
  seed: number;
  entrants: Entrant[];
}

export type LaneState = 'running' | 'finished' | 'retired';

/** One creature in its own lane. Nobody can touch anybody else. */
export class Lane {
  readonly entrant: Entrant;
  readonly runner: Runner;
  state: LaneState = 'running';
  /** Seconds to the finish line, measured finer than one physics step. */
  time: number | null = null;
  /** Metres from the start line to its front, and the furthest it has been. */
  front = 0;
  best = 0;
  falls = 0;
  /** True while its head is on the ground. */
  down = false;
  #bestAt = 0;
  #headFreeSince = 0;
  #stopAt = Infinity;

  constructor(entrant: Entrant, terrain: Terrain) {
    this.entrant = entrant;
    this.runner = new Runner(entrant.creature, entrant.genes, terrain);
    this.front = this.runner.sim.front();
  }

  /** False once this lane has nothing left to simulate. */
  get moving(): boolean {
    return this.runner.sim.stepCount < this.#stopAt;
  }

  step(finish: number): void {
    if (!this.moving) return;
    const { sim } = this.runner;
    const R = CONFIG.race;
    this.runner.step();
    const before = this.front;
    this.front = sim.front();
    if (!sim.health().ok) {
      // A creature that breaks the physics is out of the race.
      this.front = before;
      if (this.state === 'running') this.state = 'retired';
      this.#stopAt = sim.stepCount;
      return;
    }
    if (this.front > this.best + R.progress) {
      this.best = this.front;
      this.#bestAt = sim.seconds;
    }
    if (sim.headTouches()) {
      // One tumble may touch the ground many times. Count it once.
      if (!this.down && sim.seconds - this.#headFreeSince > R.fallGap) this.falls++;
      this.down = true;
      this.#headFreeSince = sim.seconds;
    } else if (sim.seconds - this.#headFreeSince > R.fallGap / 2) this.down = false;

    if (this.state !== 'running') return;
    if (this.front >= finish) {
      const part = this.front > before ? (this.front - finish) / (this.front - before) : 0;
      this.time = (sim.stepCount - Math.min(1, part)) * sim.stepSeconds;
      this.state = 'finished';
      this.#stopAt = sim.stepCount + Math.round(R.runOnSeconds / sim.stepSeconds);
    } else if (sim.seconds - this.#bestAt > R.giveUpSeconds) {
      this.state = 'retired';
      this.#stopAt = sim.stepCount;
    }
  }
}

/** A race between up to 8 creatures. The same setup always runs the same way. */
export class Race {
  readonly setup: RaceSetup;
  readonly terrain: Terrain;
  readonly finish: number;
  readonly timeLimit: number;
  readonly lanes: Lane[];
  stepCount = 0;

  constructor(setup: RaceSetup) {
    const count = setup.entrants.length;
    if (count < 1 || count > CONFIG.race.maxLanes) throw new RangeError(`A race needs 1 to ${CONFIG.race.maxLanes} creatures, not ${count}.`);
    this.setup = setup;
    this.terrain = buildTrack(raceTrack(setup.course, setup.level, setup.seed));
    this.finish = raceLength(setup.course, setup.level);
    this.timeLimit = raceTimeLimit(setup.course, setup.level);
    this.lanes = setup.entrants.map((entrant) => new Lane(entrant, this.terrain));
  }

  get seconds(): number {
    return this.stepCount / CONFIG.physics.stepsPerSecond;
  }

  /** True when every place is decided. */
  get decided(): boolean {
    return this.lanes.every((lane) => lane.state !== 'running');
  }

  /** True when nothing moves any more. */
  get done(): boolean {
    return this.lanes.every((lane) => !lane.moving);
  }

  step(): void {
    this.stepCount++;
    for (const lane of this.lanes) lane.step(this.finish);
    if (this.seconds >= this.timeLimit) for (const lane of this.lanes) if (lane.state === 'running') lane.state = 'retired';
  }

  /** Lane numbers from first place to last. */
  order(): number[] {
    return this.lanes.map((_, i) => i).sort((a, b) => {
      const x = this.lanes[a]!, y = this.lanes[b]!;
      if (x.time !== null || y.time !== null) return (x.time ?? Infinity) - (y.time ?? Infinity) || a - b;
      // While running, whoever is ahead now. Afterwards, whoever got furthest.
      const far = (l: Lane) => (l.state === 'running' ? l.front : l.best);
      return far(y) - far(x) || a - b;
    });
  }

  free(): void {
    for (const lane of this.lanes) lane.runner.free();
  }
}

export interface RaceResult {
  /** Seconds, or null if it did not finish. */
  time: number | null;
  /** Furthest it got, in metres. */
  distance: number;
  falls: number;
}

export interface RaceSummary {
  /** In lane order. */
  results: RaceResult[];
  /** Lane numbers from first place to last. */
  order: number[];
  seconds: number;
}

/** What to remember about a race that is decided. */
export function summarize(race: Race): RaceSummary {
  const results = race.lanes.map(({ time, best, falls }) => ({ time, distance: Math.min(best, race.finish), falls }));
  return { results, order: race.order(), seconds: race.seconds };
}

/** Runs a whole race without showing it. */
export function runRace(setup: RaceSetup): RaceSummary {
  const race = new Race(setup);
  // Seconds and places are final once the race is decided.
  while (!race.decided) race.step();
  const summary = summarize(race);
  race.free();
  return summary;
}
