import { totalStrength, totalWeight } from '../../core/creature.ts';
import { COURSES } from '../../core/courses.ts';
import { button, h } from '../../ui/dom.ts';
import { thumbnail } from '../../ui/drawCreature.ts';
import { lab } from '../lab.ts';
import type { Pet } from '../lab.ts';
import { go } from '../screen.ts';
import type { Screen } from '../screen.ts';

export class HomeScreen implements Screen {
  readonly #cards = h('div', { class: 'cards' });
  readonly element = h('div', { class: 'screen home' },
    h('div', { class: 'home-head' },
      h('div', {}, h('h2', {}, 'Your creatures'), h('p', { class: 'hint' }, 'Build a body, let it learn to move, then race it.')),
      h('div', { class: 'row' }, button('Build a new creature', () => go('build'), { class: 'primary' }))),
    this.#cards);

  constructor() {
    lab.addEventListener('change', () => this.#draw());
  }

  show(): void {
    this.#draw();
  }

  hide(): void {}

  #draw(): void {
    this.#cards.replaceChildren(...lab.pets.map((pet) => this.#card(pet)));
  }

  #card(pet: Pet): HTMLElement {
    const { creature } = pet;
    const trained = pet.genes
      ? `Trained on ${pet.trainedOn === 'mixed' || !pet.trainedOn ? 'all courses' : COURSES[pet.trainedOn].name.toLowerCase()}, ${pet.generations} generations`
      : 'Has not learned to move yet';
    return h('article', { class: 'card' },
      thumbnail(creature, 200, 120),
      h('h3', {}, creature.name),
      h('p', { class: 'hint' }, trained),
      h('p', { class: 'hint' }, `${totalWeight(creature).toFixed(0)} kg, ${totalStrength(creature)} N of muscle`),
      h('div', { class: 'row' },
        button('Train', () => go('train', pet.id), { class: pet.genes ? '' : 'primary' }),
        button('Race', () => go('race', pet.id), { class: pet.genes ? 'primary' : '' }),
        button('Edit', () => go('build', pet.id))));
  }
}
