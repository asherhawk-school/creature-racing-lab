import { totalStrength, totalWeight } from '../../core/creature.ts';
import { COURSES } from '../../core/courses.ts';
import { button, h } from '../../ui/dom.ts';
import { openDialog } from '../../ui/dialog.ts';
import { thumbnail } from '../../ui/drawCreature.ts';
import { lab } from '../lab.ts';
import type { Pet } from '../lab.ts';
import { go } from '../screen.ts';
import { canSave } from '../store.ts';
import type { Screen } from '../screen.ts';
import { addFromCode, shareCreature } from '../sharing.ts';
import { tutorial } from '../tutorial.ts';

export class HomeScreen implements Screen {
  readonly #cards = h('div', { class: 'cards' });
  readonly #welcome = h('div', { class: 'welcome' });
  readonly #footer = h('p', { class: 'hint home-foot' });
  readonly element = h('div', { class: 'screen home' },
    this.#welcome,
    h('div', { class: 'home-head' },
      h('div', {}, h('h2', {}, 'Your creatures'), h('p', { class: 'hint' }, 'Build a body, let it learn to move, then race it.')),
      h('div', { class: 'row' },
        button('Add from a code', () => addFromCode((pet) => this.#point(pet))),
        button('Build a new creature', () => go('build'), { class: 'primary' }))),
    this.#cards,
    this.#footer);

  constructor() {
    lab.addEventListener('change', () => this.#draw());
    void this.#explain();
  }

  show(): void {
    this.#draw();
  }

  hide(): void {}

  #draw(): void {
    this.#cards.replaceChildren(...lab.pets.map((pet) => this.#card(pet)));
    this.#welcome.replaceChildren(...(tutorial.offered ? [
      h('div', {}, h('h2', {}, 'New here?'), h('p', {}, 'Train your first creature and race it in a few minutes.')),
      h('div', { class: 'row' }, button('Show me how', () => tutorial.start(), { class: 'primary' }), button('No thanks', () => { tutorial.dismiss(); this.#draw(); }, { class: 'quiet' })),
    ] : []));
    this.#welcome.hidden = !tutorial.offered;
  }

  async #explain(): Promise<void> {
    if (!await canSave()) {
      this.#footer.textContent = 'This browser does not let the game save. Your creatures will be gone when you close this page, so share their codes to keep them.';
    } else if (import.meta.env.PROD && location.protocol.startsWith('http')) {
      this.#footer.append('Want to play without the website? ',
        h('a', { href: './index.html', download: 'creature-racing-lab.html' }, 'Download the game'),
        ' as one file (8 MB) and double-click it. It keeps its own creatures, so bring yours along with their codes.');
    }
  }

  /** Brings a new card into view. */
  #point(pet: Pet): void {
    const card = this.#cards.children[lab.pets.indexOf(pet)];
    card?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    card?.classList.add('fresh');
  }

  #card(pet: Pet): HTMLElement {
    const { creature } = pet;
    const trained = !pet.genes ? 'Has not learned to move yet'
      : pet.generations === 0 ? 'Trained by somebody else'
      : `Trained on ${pet.trainedOn === 'mixed' || !pet.trainedOn ? 'all courses' : COURSES[pet.trainedOn].name.toLowerCase()}, ${pet.generations} generations`;
    return h('article', { class: 'card' },
      thumbnail(creature, 200, 120),
      h('h3', {}, creature.name),
      h('p', { class: 'hint' }, trained),
      h('p', { class: 'hint' }, `${totalWeight(creature).toFixed(0)} kg, ${totalStrength(creature)} N of muscle`),
      h('div', { class: 'row' },
        button('Train', () => go('train', pet.id), { class: pet.genes ? '' : 'primary' }),
        pet.genes && button('Race', () => go('race', pet.id), { class: 'primary' }),
        button('Edit', () => go('build', pet.id))),
      h('div', { class: 'row small' },
        button('Share', () => shareCreature(pet), { class: 'quiet' }),
        button('Copy', () => void lab.copy(pet), { class: 'quiet' }),
        button('Delete', () => this.#askDelete(pet), { class: 'quiet danger' })));
  }

  #askDelete(pet: Pet): void {
    const dialog = openDialog(`Delete ${pet.creature.name}?`,
      h('p', {}, 'Its body, its brain and its training will be gone for good.'),
      h('div', { class: 'row' },
        button('Keep it', () => dialog.close()),
        button('Delete it', () => { dialog.close(); void lab.remove(pet.id); }, { class: 'danger' })));
  }
}
