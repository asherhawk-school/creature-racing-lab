import { beforeAll, expect, test } from 'vitest';
import { Commentator } from '../src/app/commentator.ts';
import { brainSize } from '../src/core/brain.ts';
import { Race } from '../src/core/race.ts';
import { initPhysics } from '../src/core/simulation.ts';
import { CREATURES } from '../src/creatures/index.ts';

beforeAll(initPhysics);

const NAMES = ['Biscuit', 'Gerald', 'Noodle'];

/** A race on rails: each lane follows a script instead of the physics. */
function scripted(seed: number): string[] {
  const race = new Race({
    course: 'flat', level: 'practice', seed: 1,
    entrants: CREATURES.slice(0, 3).map((creature) => ({ creature, genes: new Int8Array(brainSize(creature)) })),
  });
  const commentator = new Commentator(NAMES, seed);
  const said: string[] = [];
  const [biscuit, gerald, noodle] = race.lanes as [typeof race.lanes[0], typeof race.lanes[0], typeof race.lanes[0]];
  for (let t = 0; t < 40; t += 0.1) {
    race.stepCount = Math.round(t * 120);
    if (biscuit.state === 'running') biscuit.front = biscuit.best = t < 10 ? t : 10 + (t - 10) * 2;
    gerald.front = gerald.best = Math.min(t * 1.2, 14);
    gerald.falls = t < 6 ? 0 : t < 16 ? 1 : 2;
    noodle.front = noodle.best = t * 0.3;
    if (biscuit.front >= race.finish && biscuit.state === 'running') {
      biscuit.state = 'finished';
      biscuit.time = t;
    }
    if (t > 24) gerald.state = 'retired';
    const remark = commentator.watch(race);
    if (remark) said.push(remark);
  }
  race.free();
  return said;
}

test('talks about the start, falls, the lead, the winner and quitters', () => {
  const said = scripted(4).join('\n');
  expect(said).toMatch(/Gerald.*(down|floor|trips)|no, Gerald/);
  expect(said).toMatch(/fallen again|number 2 for Gerald|down\. Again/);
  expect(said).toMatch(/Biscuit.*(lead|past|leader)|leader: Biscuit/i);
  expect(said).toMatch(/Biscuit (wins|crosses)|Victory for Biscuit/);
  expect(said).toMatch(/Gerald (has given up|is not going|has decided)/);
  expect(said).not.toMatch(/[{}]/);
});

test('says the same things when a race is replayed', () => {
  expect(scripted(4)).toEqual(scripted(4));
});

test('does not talk without a pause', () => {
  expect(scripted(9).length).toBeLessThan(18);
});
