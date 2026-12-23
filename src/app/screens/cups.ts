import { COURSES, LEVELS } from '../../core/courses.ts';
import type { Level } from '../../core/courses.ts';
import type { Creature } from '../../core/creature.ts';
import { champion, nextRace, recordResult, standings, startKnockout, startLeague } from '../../core/cup.ts';
import type { Cup } from '../../core/cup.ts';
import type { RaceSummary } from '../../core/race.ts';
import { button, choice, h } from '../../ui/dom.ts';
import { thumbnail } from '../../ui/drawCreature.ts';
import { play } from '../../ui/sound.ts';
import { lab } from '../lab.ts';
import { LEVEL_NAMES, RaceView } from '../raceView.ts';
import { petRacer, rivalRacer } from '../racer.ts';
import type { Racer } from '../racer.ts';
import { records } from '../records.ts';
import { RIVALS, SKILLS, rivalCreature } from '../rivals.ts';
import type { Skill } from '../rivals.ts';
import { go } from '../screen.ts';
import type { Screen } from '../screen.ts';
import { db } from '../store.ts';
import { workers } from '../workers.ts';

const SIZE = 8;
const ROUND_NAMES = ['Quarterfinals', 'Semifinals', 'Final'];

/** A cup that is being played. Plain data, saved after every race. */
interface Playing {
  cup: Cup;
  level: Level;
  skill: Skill;
  /** A pet by id, or a rival by name. */
  entrants: { petId?: string; name: string }[];
}

/** Leagues and knockouts between the player's creatures and the rivals. */
export class CupsScreen implements Screen {
  readonly element = h('div', { class: 'screen cups' });
  readonly #view = new RaceView();
  #playing: Playing | null = null;
  #loaded = false;
  #kind: Cup['kind'] = 'knockout';
  #level: Level = 'practice';
  #skill: Skill = 'easy';
  #chosen = new Set<string>();
  #busy = false;
  #message = '';

  async show(): Promise<void> {
    if (!this.#loaded) {
      this.#playing = (await db.get<Playing>('meta', 'cup')) ?? null;
      this.#loaded = true;
    }
    if (this.#chosen.size === 0) {
      const best = lab.pets.filter((p) => p.genes).at(-1);
      if (best) this.#chosen.add(best.id);
    }
    this.#draw();
  }

  hide(): void {
    this.#view.stop();
  }

  #draw(): void {
    this.#view.stop();
    this.element.replaceChildren(this.#playing ? this.#board(this.#playing) : this.#setup());
  }

  async #save(): Promise<void> {
    if (this.#playing) await db.put('meta', 'cup', this.#playing);
    else await db.remove('meta', 'cup');
  }

  #setup(): HTMLElement {
    const ready = lab.pets.filter((p) => p.genes);
    this.#chosen = new Set([...this.#chosen].filter((id) => ready.some((p) => p.id === id)));
    return h('div', { class: 'race-setup' },
      h('h2', {}, 'Start a tournament'),
      h('section', {}, choice<Cup['kind']>('Kind of tournament', [['knockout', 'Knockout'], ['league', 'League']], this.#kind, (v) => { this.#kind = v; this.#draw(); }),
        h('p', { class: 'hint' }, this.#kind === 'knockout'
          ? 'One against one. The loser goes home. Three rounds, each on another course.'
          : 'Eight creatures race on all five courses. Points decide who wins.')),
      h('section', {}, h('h3', {}, 'Difficulty'),
        choice<Level>('Course difficulty', LEVELS.map((id) => [id, LEVEL_NAMES[id]] as const), this.#level, (v) => { this.#level = v; }),
        choice<Skill>('How good the rivals are', SKILLS.map((id) => [id, `${id[0]!.toUpperCase()}${id.slice(1)} rivals`] as const), this.#skill, (v) => { this.#skill = v; })),
      h('section', {}, h('h3', {}, 'Your creatures'),
        ready.length === 0
          ? h('div', { class: 'row' }, h('p', { class: 'hint' }, 'Only creatures that have trained can enter.'), button('Go and train one', () => go('train')))
          : h('div', { class: 'picks' }, ...ready.map((pet) => {
            const on = this.#chosen.has(pet.id);
            return h('button', { type: 'button', class: 'pick', disabled: !on && this.#chosen.size >= SIZE, attrs: { 'aria-pressed': String(on) }, on: { click: () => {
              if (on) this.#chosen.delete(pet.id);
              else this.#chosen.add(pet.id);
              play('pop');
              this.#draw();
            } } }, thumbnail(pet.creature, 84, 56), h('span', {}, pet.creature.name));
          })),
        h('p', { class: 'hint' }, 'Rivals fill the empty places.')),
      h('div', { class: 'foot' }, h('span'), button('Start the tournament', () => void this.#begin(), { class: 'primary' })));
  }

  async #begin(): Promise<void> {
    const pets = lab.pets.filter((p) => this.#chosen.has(p.id)).slice(0, SIZE).map((p) => ({ petId: p.id, name: p.creature.name }));
    const rivals = RIVALS.slice(0, SIZE - pets.length).map((r) => ({ name: r.name }));
    this.#message = '';
    this.#playing = {
      cup: this.#kind === 'league' ? startLeague(SIZE) : startKnockout(SIZE, Math.floor(Math.random() * 1e6)),
      level: this.#level, skill: this.#skill, entrants: [...pets, ...rivals],
    };
    await this.#save();
    this.#draw();
  }

  /** Everyone in a race, or an error if one of the player's creatures is gone. */
  #racers(playing: Playing, index: number): Racer[] {
    const race = playing.cup.races[index]!;
    return race.entrants.map((n) => {
      const { petId, name } = playing.entrants[n]!;
      if (petId) {
        const pet = lab.get(petId);
        const racer = pet && petRacer(pet);
        if (!racer) throw new Error(`${name} is not in the lab any more, so this tournament cannot go on.`);
        return racer;
      }
      return rivalRacer(RIVALS.find((r) => r.name === name)!, race.course, playing.skill);
    });
  }

  #event(playing: Playing, index: number) {
    return { course: playing.cup.races[index]!.course, level: playing.level, seed: 1 };
  }

  async #record(playing: Playing, index: number, racers: Racer[], summary: RaceSummary): Promise<void> {
    if (this.#playing !== playing) return;
    playing.cup = recordResult(playing.cup, index, summary.order);
    await records.add(this.#event(playing, index), racers, summary);
    const winner = champion(playing.cup);
    if (winner !== null) {
      const { name, petId } = playing.entrants[winner]!;
      if (petId) await records.addCup(name, `${LEVEL_NAMES[playing.level]} ${playing.cup.kind}, ${playing.skill} rivals`);
      play(petId ? 'win' : 'sad');
    }
    await this.#save();
  }

  async #watch(playing: Playing, index: number): Promise<void> {
    try {
      const racers = this.#racers(playing, index);
      this.element.replaceChildren(this.#view.element);
      const summary = await this.#view.run(this.#event(playing, index), racers, { label: 'Back to the tournament', action: () => this.#draw() });
      if (summary) await this.#record(playing, index, racers, summary);
    } catch (error) {
      this.#fail(error);
    }
  }

  /** Runs the next race, or all races up to the player's next one, unseen. */
  async #simulate(playing: Playing, indexes: number[]): Promise<void> {
    this.#busy = true;
    this.#message = '';
    this.#draw();
    try {
      const done = await Promise.all(indexes.map(async (index) => {
        const racers = this.#racers(playing, index);
        const entrants = racers.map(({ creature, genes }) => ({ creature, genes }));
        return { index, racers, summary: await workers().race({ ...this.#event(playing, index), entrants }) };
      }));
      for (const { index, racers, summary } of done) await this.#record(playing, index, racers, summary);
    } catch (error) {
      this.#fail(error);
    }
    this.#busy = false;
    if (this.element.contains(this.#view.element)) return;
    this.#draw();
  }

  #fail(error: unknown): void {
    this.#message = error instanceof Error ? error.message : 'Something went wrong.';
    this.#draw();
  }

  #board(playing: Playing): HTMLElement {
    const { cup, entrants } = playing;
    const next = nextRace(cup);
    const winner = champion(cup);
    const trophyBody = winner !== null && this.#creature(playing, winner);
    const name = (n: number) => entrants[n]!.name;
    const isMine = (n: number) => entrants[n]!.petId !== undefined;
    const race = next === null ? null : cup.races[next]!;
    // In a knockout, races without the player can all be run in one go.
    const others = race === null ? [] : cup.races.flatMap((r, i) => (r.round === race.round && !r.order && !r.entrants.some(isMine) ? [i] : []));

    return h('div', { class: 'race-setup cup-board' },
      h('div', { class: 'home-head' },
        h('div', {}, h('h2', {}, cup.kind === 'league' ? 'League' : 'Knockout'),
          h('p', { class: 'hint' }, `${LEVEL_NAMES[playing.level]} courses, ${playing.skill} rivals`)),
        button(winner === null ? 'Give up this tournament' : 'New tournament', async () => {
          this.#playing = null;
          this.#message = '';
          await this.#save();
          this.#draw();
        }, { class: winner === null ? 'quiet' : 'primary' })),
      this.#message && h('p', { class: 'errors', attrs: { role: 'alert' } }, this.#message),
      winner !== null && h('div', { class: 'trophy' }, trophyBody && thumbnail(trophyBody, 150, 100),
        h('div', {}, h('h2', {}, `${name(winner)} wins the ${cup.kind}!`),
          h('p', { class: 'hint' }, isMine(winner) ? 'The trophy is on your records page.' : 'Train a little more, and try again.'))),
      race && next !== null && h('section', { class: 'next' },
        h('h3', {}, `Next: ${COURSES[race.course].name}${cup.kind === 'knockout' ? `, ${name(race.entrants[0]!)} against ${name(race.entrants[1]!)}` : ''}`),
        h('div', { class: 'row' },
          button('Watch the race', () => void this.#watch(playing, next), { class: 'primary', disabled: this.#busy }),
          button('Just show the result', () => void this.#simulate(playing, [next]), { disabled: this.#busy }),
          cup.kind === 'knockout' && others.length > 1 && button(`Skip ${others.length} races without you`, () => void this.#simulate(playing, others), { disabled: this.#busy })),
        this.#busy && h('p', { class: 'hint', attrs: { role: 'status' } }, 'Racing…')),
      cup.kind === 'league' ? this.#table(playing) : this.#bracket(playing));
  }

  /** Undefined for one of the player's creatures that has been deleted since. */
  #creature(playing: Playing, n: number): Creature | undefined {
    const { petId, name } = playing.entrants[n]!;
    return petId ? lab.get(petId)?.creature : rivalCreature(RIVALS.find((r) => r.name === name)!);
  }

  #table({ cup, entrants }: Playing): HTMLElement {
    return h('div', { class: 'table-scroll wide' }, h('table', {},
      h('thead', {}, h('tr', {}, h('th', {}, 'Creature'), ...cup.races.map((r) => h('th', {}, COURSES[r.course].name)), h('th', {}, 'Points'))),
      h('tbody', {}, ...standings(cup).map(({ entrant, points }) => h('tr', { class: entrants[entrant]!.petId ? 'mine' : '' },
        h('td', {}, entrants[entrant]!.name),
        ...cup.races.map((r) => h('td', {}, r.order ? ['1st', '2nd', '3rd'][r.order.indexOf(entrant)] ?? `${r.order.indexOf(entrant) + 1}th` : '')),
        h('td', {}, h('strong', {}, String(points))))))));
  }

  #bracket({ cup, entrants }: Playing): HTMLElement {
    const rounds = [...new Set(cup.races.map((r) => r.round))];
    return h('div', { class: 'bracket' }, ...rounds.map((round) => {
      const races = cup.races.filter((r) => r.round === round);
      return h('div', { class: 'round' },
        h('h3', {}, ROUND_NAMES[round + ROUND_NAMES.length - rounds.length]!, h('span', { class: 'hint' }, ` ${COURSES[races[0]!.course].name}`)),
        h('div', { class: 'matches' }, ...races.map((race) => h('div', { class: 'match' }, ...[0, 1].map((slot) => {
          const n = race.entrants[slot];
          const state = race.order && n !== undefined ? (race.order[0] === n ? 'won' : 'lost') : '';
          return h('div', { class: `${state} ${n !== undefined && entrants[n]!.petId ? 'mine' : ''}` },
            n === undefined ? 'To be decided' : entrants[n]!.name, state === 'won' && h('span', {}, ' won'));
        })))));
    }));
  }
}
