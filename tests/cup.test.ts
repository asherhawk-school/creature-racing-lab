import { describe, expect, test } from 'vitest';
import { champion, nextRace, recordResult, standings, startKnockout, startLeague } from '../src/core/cup.ts';
import type { Cup } from '../src/core/cup.ts';

/** Runs a whole cup where a lower number always beats a higher one. */
function play(start: Cup): Cup {
  let cup = start;
  for (let i = nextRace(cup); i !== null; i = nextRace(cup)) {
    const { entrants } = cup.races[i]!;
    cup = recordResult(cup, i, entrants.map((_, lane) => lane).sort((a, b) => entrants[a]! - entrants[b]!));
  }
  return cup;
}

describe('league', () => {
  test('is one race on each course, and the best creature wins', () => {
    const cup = play(startLeague(8));
    expect(cup.races.map((r) => r.course)).toEqual(['flat', 'hills', 'stairs', 'ice', 'hurdles']);
    expect(champion(cup)).toBe(0);
    expect(standings(cup).map((s) => s.points)).toEqual([50, 40, 30, 25, 20, 15, 10, 5]);
  });

  test('more wins decide a tie on points', () => {
    let cup = startLeague(3);
    cup = recordResult(cup, 0, [0, 1, 2]);
    cup = recordResult(cup, 1, [2, 1, 0]);
    expect(standings(cup).slice(0, 2).map((s) => [s.entrant, s.points])).toEqual([[2, 16], [0, 16]]);
    expect(standings(cup)[2]).toEqual({ entrant: 1, points: 16, wins: 0 });
  });
});

describe('knockout', () => {
  test('halves the field every round until one is left', () => {
    const cup = startKnockout(8, 3);
    expect(cup.races.map((r) => r.round)).toEqual([0, 0, 0, 0, 1, 1, 2]);
    expect(new Set(cup.races.slice(0, 4).flatMap((r) => r.entrants)).size).toBe(8);
    expect(new Set(cup.races.map((r) => r.course)).size).toBe(3);
    const done = play(cup);
    expect(champion(done)).toBe(0);
    expect(done.races.every((r) => r.entrants.length === 2)).toBe(true);
  });

  test('a race cannot be run twice or too early', () => {
    const cup = recordResult(startKnockout(4, 1), 0, [1, 0]);
    expect(() => recordResult(cup, 0, [0, 1])).toThrow(RangeError);
    expect(() => recordResult(cup, 2, [0, 1])).toThrow(RangeError);
    expect(champion(cup)).toBeNull();
  });

  test('only full brackets', () => {
    expect(() => startKnockout(5, 1)).toThrow(RangeError);
  });
});
