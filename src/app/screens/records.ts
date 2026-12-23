import { Runner } from '../../core/attempt.ts';
import { CONFIG } from '../../core/config.ts';
import { COURSES, COURSE_IDS, LEVELS } from '../../core/courses.ts';
import type { Creature } from '../../core/creature.ts';
import { FLAT_GROUND } from '../../core/terrain.ts';
import type { Cheater, Training } from '../../learn/trainer.ts';
import { h } from '../../ui/dom.ts';
import { readEfforts, readPose, thumbnail } from '../../ui/drawCreature.ts';
import { Scene } from '../../ui/scene.ts';
import { lab } from '../lab.ts';
import { LEVEL_NAMES } from '../raceView.ts';
import { records } from '../records.ts';
import type { Screen } from '../screen.ts';
import { db } from '../store.ts';

interface Exhibit {
  creature: Creature;
  cheat: Cheater;
}

/** Records, trophies, and the Hall of Cheaters. */
export class RecordsScreen implements Screen {
  readonly element = h('div', { class: 'screen records' });
  readonly #view = h('div', { class: 'view hall-view' });
  readonly #caption = h('p', { class: 'caption' });
  #scene: Scene | null = null;
  #runner: Runner | null = null;
  #shown: Exhibit | null = null;
  #visible = false;
  #debt = 0;
  #jump = true;

  constructor() {
    this.#view.append(this.#caption);
  }

  async show(): Promise<void> {
    this.#visible = true;
    const { data } = records;
    const cell = (value: string | number, label: string) => h('div', { class: 'tile' }, h('strong', {}, String(value)), h('span', {}, label));
    const cheats = await this.#cheaters();
    this.element.replaceChildren(h('div', { class: 'records-body' },
      h('h2', {}, 'Records'),
      h('div', { class: 'tiles' },
        cell(data.races, 'races'), cell(data.wins, 'wins'), cell(data.podiums, 'top-three places'),
        cell(data.falls, 'falls'), cell(data.metres < 1000 ? `${data.metres.toFixed(0)} m` : `${(data.metres / 1000).toFixed(1)} km`, 'raced in total'),
        cell(data.cups.length, 'trophies')),
      h('section', {}, h('h3', {}, 'Best times'), this.#times()),
      h('section', {}, h('h3', {}, 'Trophies'),
        data.cups.length === 0 ? h('p', { class: 'hint' }, 'Win a tournament to fill this shelf.')
          : h('ul', { class: 'cups-list' }, ...data.cups.toReversed().map((c) => h('li', {}, h('strong', {}, c.name), ` ${c.cup}, ${new Date(c.date).toLocaleDateString()}`)))),
      h('section', {}, h('h3', {}, 'Hall of Cheaters'),
        h('p', { class: 'hint' }, 'These brains found a mistake in the physics. They only worked at one step size, so they were caught and thrown out.'),
        cheats.length === 0 ? h('p', { class: 'empty' }, 'Nobody has been caught yet. Train for a while and someone will try.')
          : h('div', { class: 'hall' }, h('div', { class: 'picks' }, ...cheats.map((x) => this.#exhibit(x))), this.#view))));
    if (cheats[0]) await this.#watch(cheats[0]);
  }

  hide(): void {
    this.#visible = false;
    if (this.#scene) this.#scene.active = false;
    this.#runner?.free();
    this.#runner = null;
  }

  #times(): HTMLElement {
    return h('div', { class: 'table-scroll wide' }, h('table', {},
      h('thead', {}, h('tr', {}, h('th', {}, 'Course'), ...LEVELS.map((l) => h('th', {}, LEVEL_NAMES[l])))),
      h('tbody', {}, ...COURSE_IDS.map((course) => h('tr', {}, h('td', {}, COURSES[course].name),
        ...LEVELS.map((level) => {
          const best = records.record(course, level);
          return h('td', {}, best ? `${best.time.toFixed(2)} s` : 'none yet', best && h('small', {}, ` ${best.name}`));
        }))))));
  }

  async #cheaters(): Promise<Exhibit[]> {
    const found: Exhibit[] = [];
    for (const pet of lab.pets) {
      const training = await db.get<Training>('training', pet.id);
      for (const cheat of training?.cheaters ?? []) found.push({ creature: { ...training!.creature, name: pet.creature.name }, cheat });
    }
    return found.sort((a, b) => b.cheat.distance - b.cheat.honest - (a.cheat.distance - a.cheat.honest)).slice(0, 12);
  }

  #exhibit(x: Exhibit): HTMLElement {
    return h('button', { type: 'button', class: 'pick', on: { click: () => void this.#watch(x) } },
      thumbnail(x.creature, 84, 56), h('span', {}, x.creature.name),
      h('small', {}, `claimed ${x.cheat.distance.toFixed(1)} m, really ${Math.max(0, x.cheat.honest).toFixed(1)} m`));
  }

  async #watch(x: Exhibit): Promise<void> {
    this.#scene ??= await this.#makeScene();
    if (!this.#visible) return;
    this.#scene.active = true;
    this.#shown = x;
    this.#restart();
  }

  async #makeScene(): Promise<Scene> {
    const scene = await Scene.create(this.#view);
    scene.onFrame((seconds) => this.#frame(seconds));
    return scene;
  }

  #restart(): void {
    if (!this.#shown) return;
    this.#runner?.free();
    this.#runner = new Runner(this.#shown.creature, this.#shown.cheat.genes);
    this.#caption.textContent = `${this.#shown.creature.name}, generation ${this.#shown.cheat.generation}`;
    this.#jump = true;
  }

  #frame(seconds: number): void {
    const runner = this.#runner;
    if (!runner || !this.#scene || !this.#shown) return;
    const { sim } = runner;
    this.#debt += Math.min(0.05, seconds) * CONFIG.physics.stepsPerSecond;
    for (; this.#debt >= 1; this.#debt--) runner.step();
    this.#scene.draw({
      terrain: FLAT_GROUND, course: 'flat', focus: sim.centre().x, jump: this.#jump,
      lanes: [{ creature: this.#shown.creature, pose: readPose(sim), efforts: readEfforts(sim), mood: sim.headTouches() ? 'fallen' : 'normal' }],
    }, seconds);
    this.#jump = false;
    if (sim.seconds > 12 || !sim.health().ok) this.#restart();
  }
}

