import type { Race } from '../core/race.ts';
import { createRandom } from '../core/random.ts';

/** Seconds of quiet between two remarks, unless something big happens. */
const QUIET = 2.4;

type Kind = 'start' | 'lead' | 'fall' | 'again' | 'up' | 'half' | 'close' | 'neck' | 'won' | 'next' | 'last' | 'out' | 'idle';

const LINES: Record<Kind, readonly string[]> = {
  start: ['And they are off!', 'They are away, more or less.', 'Go! Most of them noticed.'],
  lead: ['{a} takes the lead!', '{a} slips past {b} into first!', 'New leader: {a}!'],
  fall: ['{a} is down!', 'Oh no, {a} has met the floor.', '{a} trips over nothing at all.'],
  again: ['{a} has fallen again.', 'That is fall number {n} for {a}.', '{a} is down. Again.'],
  up: ['{a} is moving again!', '{a} shakes it off.'],
  half: ['Halfway, and {a} is in front.', '{a} is first past halfway.'],
  close: ['{a} can see the finish line!', 'Not far to go for {a}!'],
  neck: ['{a} and {b} are neck and neck!', 'Nothing between {a} and {b}!'],
  won: ['{a} wins!', '{a} crosses the line first!', 'Victory for {a}!'],
  next: ['{a} comes home in place {n}.', '{a} makes it, number {n}.'],
  last: ['{a} finishes last, but finishes.'],
  out: ['{a} has given up.', '{a} is not going any further today.', '{a} has decided this is far enough.'],
  idle: ['{a} is still at the back, thinking.', '{a} seems to be enjoying the view.', 'Steady work from {b} up front.'],
};

/**
 * Watches a race and says something about it now and then. The same race always
 * gets the same words, because replays should sound the same too.
 */
export class Commentator {
  readonly #names: string[];
  readonly #random: () => number;
  readonly #falls: number[];
  readonly #wasDown: boolean[];
  readonly #states: string[];
  #leader = -1;
  #spokeAt = -Infinity;
  #saidHalf = false;
  #saidClose = false;
  #neckAt = -Infinity;
  #started = false;

  constructor(names: string[], seed: number) {
    this.#names = names;
    this.#random = createRandom(seed * 31 + names.length);
    this.#falls = names.map(() => 0);
    this.#wasDown = names.map(() => false);
    this.#states = names.map(() => 'running');
  }

  #say(kind: Kind, seconds: number, a: number, b = a, n = 0): string {
    this.#spokeAt = seconds;
    const lines = LINES[kind];
    return lines[Math.floor(this.#random() * lines.length)]!
      .replace('{a}', this.#names[a] ?? '').replace('{b}', this.#names[b] ?? '').replace('{n}', String(n));
  }

  /** Call a few times per simulated second. Returns a remark, or null. */
  watch(race: Race): string | null {
    const t = race.seconds;
    const order = race.order();
    const first = order[0]!;
    const { lanes, finish } = race;
    if (!this.#started) {
      this.#started = true;
      return this.#say('start', t, first);
    }

    // Finishing always gets a mention, whatever was said just before.
    for (const [i, lane] of lanes.entries()) {
      if (lane.state === this.#states[i]) continue;
      this.#states[i] = lane.state;
      if (lane.state === 'finished') {
        const place = order.indexOf(i) + 1;
        if (place === 1) return this.#say('won', t, i);
        return this.#say(place === lanes.length ? 'last' : 'next', t, i, i, place);
      }
      if (lane.state === 'retired' && t - this.#spokeAt > 1) return this.#say('out', t, i);
    }

    if (t - this.#spokeAt < QUIET) return null;
    for (const [i, lane] of lanes.entries()) {
      if (lane.falls > this.#falls[i]!) {
        this.#falls[i] = lane.falls;
        this.#wasDown[i] = true;
        return this.#say(lane.falls > 1 ? 'again' : 'fall', t, i, i, lane.falls);
      }
      if (this.#wasDown[i] && !lane.down && lane.state === 'running') {
        this.#wasDown[i] = false;
        return this.#say('up', t, i);
      }
    }
    if (lanes[first]!.state !== 'running') return null;
    if (lanes.length > 1) {
      if (this.#leader >= 0 && first !== this.#leader && t > 3) {
        const old = this.#leader;
        this.#leader = first;
        return this.#say('lead', t, first, old);
      }
      this.#leader = first;
      const second = order[1]!;
      if (t > 5 && t - this.#neckAt > 12 && lanes[second]!.state === 'running' && lanes[first]!.front - lanes[second]!.front < 0.3) {
        this.#neckAt = t;
        return this.#say('neck', t, first, second);
      }
    }
    if (!this.#saidHalf && lanes[first]!.front > finish / 2) {
      this.#saidHalf = true;
      return this.#say('half', t, first);
    }
    if (!this.#saidClose && lanes[first]!.front > finish - 6) {
      this.#saidClose = true;
      return this.#say('close', t, first);
    }
    if (lanes.length > 1 && t - this.#spokeAt > 8) return this.#say('idle', t, order.at(-1)!, first);
    return null;
  }
}
