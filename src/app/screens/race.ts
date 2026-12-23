import { COURSES, COURSE_IDS, LEVELS } from '../../core/courses.ts';
import type { CourseId, Level } from '../../core/courses.ts';
import { CONFIG } from '../../core/config.ts';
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
import type { Screen } from '../screen.ts';
import { tutorial } from '../tutorial.ts';

const FIRST_RIVALS = 4;

/** Picks a course and who runs, then shows the race. */
export class RaceScreen implements Screen {
  readonly element = h('div', { class: 'screen race' });
  readonly #setup = h('div', { class: 'race-setup' });
  readonly #view = new RaceView();
  readonly #pets = h('div', { class: 'picks' });
  readonly #rivals = h('div', { class: 'picks' });
  readonly #count = h('p', { class: 'hint', attrs: { 'aria-live': 'polite' } });
  readonly #info = h('p', { class: 'hint' });
  readonly #start = button('Start the race', () => void this.#go(), { class: 'primary' });
  #course: CourseId = 'flat';
  #level: Level = 'practice';
  #skill: Skill = 'easy';
  #chosenPets = new Set<string>();
  #chosenRivals = new Set(RIVALS.slice(0, FIRST_RIVALS).map((r) => r.name));

  constructor() {
    this.#setup.append(
      h('h2', {}, 'Set up a race'),
      h('section', {}, h('h3', {}, 'Course'),
        choice<CourseId>('Course', COURSE_IDS.map((id) => [id, COURSES[id].name] as const), this.#course, (v) => { this.#course = v; this.#describe(); }),
        choice<Level>('Difficulty', LEVELS.map((id) => [id, LEVEL_NAMES[id]] as const), this.#level, (v) => { this.#level = v; this.#describe(); }),
        this.#info),
      h('section', {}, h('h3', {}, 'Your creatures'), this.#pets),
      h('section', {}, h('h3', {}, 'Rivals'),
        choice<Skill>('How good the rivals are', SKILLS.map((id) => [id, id[0]!.toUpperCase() + id.slice(1)] as const), this.#skill, (v) => { this.#skill = v; }),
        this.#rivals),
      h('div', { class: 'foot' }, this.#count, this.#start));
  }

  show(id: string | null): void {
    const ready = lab.pets.filter((p) => p.genes);
    this.#chosenPets = new Set([...this.#chosenPets].filter((x) => ready.some((p) => p.id === x)));
    if (id && ready.some((p) => p.id === id)) this.#chosenPets.add(id);
    if (this.#chosenPets.size === 0 && ready[0]) this.#chosenPets.add(ready.at(-1)!.id);
    this.#toSetup();
  }

  hide(): void {
    this.#view.stop();
  }

  #toSetup(): void {
    this.#view.stop();
    this.element.replaceChildren(this.#setup);
    this.#draw();
    this.#describe();
  }

  #describe(): void {
    const best = records.record(this.#course, this.#level);
    this.#info.textContent = `${COURSES[this.#course].challenge}. ${COURSES[this.#course].length * (this.#level === 'practice' ? 0.5 : 1)} m. ${
      best ? `Your record is ${best.time.toFixed(2)} s, by ${best.name}.` : 'You have no record here yet.'}`;
  }

  #draw(): void {
    const room = () => this.#chosenPets.size + this.#chosenRivals.size < CONFIG.race.maxLanes;
    const pick = (name: string, creature: Parameters<typeof thumbnail>[0], chosen: Set<string>, key: string, note = '') => {
      const on = chosen.has(key);
      return h('button', {
        type: 'button', class: 'pick', disabled: note !== '' || (!on && !room()), attrs: { 'aria-pressed': String(on) },
        on: { click: () => {
          if (on) chosen.delete(key);
          else chosen.add(key);
          play('pop');
          this.#draw();
        } },
      }, thumbnail(creature, 84, 56), h('span', {}, name), note && h('small', {}, note));
    };
    this.#pets.replaceChildren(...lab.pets.map((pet) =>
      pick(pet.creature.name, pet.creature, this.#chosenPets, pet.id, pet.genes ? '' : 'needs training')));
    this.#rivals.replaceChildren(...RIVALS.map((r) => pick(r.name, rivalCreature(r), this.#chosenRivals, r.name)));
    const count = this.#chosenPets.size + this.#chosenRivals.size;
    this.#count.textContent = lab.pets.some((p) => p.genes)
      ? `${count} of ${CONFIG.race.maxLanes} lanes taken`
      : `${count} of ${CONFIG.race.maxLanes} lanes taken. Train a creature to race it yourself.`;
    this.#start.disabled = count === 0;
  }

  async #go(): Promise<void> {
    const racers: Racer[] = [
      ...lab.pets.filter((p) => this.#chosenPets.has(p.id)).flatMap((p) => petRacer(p) ?? []),
      ...RIVALS.filter((r) => this.#chosenRivals.has(r.name)).map((r) => rivalRacer(r, this.#course, this.#skill)),
    ];
    if (racers.length === 0) return;
    this.element.replaceChildren(this.#view.element);
    const event = { course: this.#course, level: this.#level, seed: 1 };
    const summary = await this.#view.run(event, racers, { label: 'Another race', action: () => this.#toSetup() });
    if (!summary) return;
    tutorial.raceDone();
    const better = await records.add(event, racers, summary);
    const names = better.map((i) => racers[i]!.name);
    if (names.length > 3) this.#view.note(`${names.length} new personal bests!`);
    else if (names.length > 0) this.#view.note(`New personal best for ${new Intl.ListFormat('en').format(names)}!`);
  }
}
