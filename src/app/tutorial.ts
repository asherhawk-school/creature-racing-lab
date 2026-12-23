import { button, h } from '../ui/dom.ts';
import { lab } from './lab.ts';
import { go } from './screen.ts';
import { session } from './session.ts';
import { db } from './store.ts';

/** Metres in ten seconds that are good enough for a first race. */
const READY = 5;

interface Step {
  text: string;
  /** Checked twice a second. The step is over once this is true. */
  done: () => boolean;
}

const page = () => location.hash.slice(1).split('/')[0];

/**
 * A short tour that ends in a first race. It never takes over: it only says
 * what to do next and notices when that has happened.
 */
class Tutorial {
  offered = false;
  readonly element = h('aside', { class: 'tutorial', hidden: true, attrs: { 'aria-live': 'polite' } });
  #step = -1;
  #timer = 0;
  #petId = '';
  #raced = false;

  readonly #steps: Step[] = [
    { text: 'This is a dog that cannot walk yet. Press "Start training" and it will teach itself.', done: () => session.running },
    {
      text: 'Each generation is 64 slightly different brains. The best ones shape the next generation. Watch it go from flopping to walking. This takes a minute or two.',
      done: () => (session.training?.champion.distance ?? 0) >= READY,
    },
    { text: 'It can move! Press "Race it" to enter your first race. Training stops by itself.', done: () => page() === 'race' },
    { text: 'Your dog is already picked. Press "Start the race" and cheer.', done: () => this.#raced },
    { text: 'That was your first race. To win more, train longer, try other courses, or build a creature of your own.', done: () => false },
  ];

  async load(): Promise<void> {
    this.offered = (await db.get<boolean>('meta', 'tutorial-done')) !== true;
  }

  dismiss(): void {
    this.offered = false;
    void db.put('meta', 'tutorial-done', true);
  }

  start(): void {
    const dog = lab.pets.find((p) => p.creature.name === 'Dog') ?? lab.pets[0];
    if (!dog) return go('build');
    // Remembered as done only at the end, so a reload halfway offers it again.
    this.offered = false;
    this.#petId = dog.id;
    this.#raced = false;
    this.#step = 0;
    go('train', dog.id);
    this.#draw();
    clearInterval(this.#timer);
    this.#timer = window.setInterval(() => this.#check(), 500);
  }

  /** The race screen calls this when a race is decided. */
  raceDone(): void {
    this.#raced = true;
  }

  #check(): void {
    const step = this.#steps[this.#step];
    if (!step?.done()) return;
    this.#step++;
    if (this.#step >= this.#steps.length - 1) {
      clearInterval(this.#timer);
      this.dismiss();
    }
    this.#draw();
  }

  #draw(): void {
    const step = this.#steps[this.#step];
    this.element.hidden = !step;
    if (!step) return;
    const last = this.#step === this.#steps.length - 1;
    this.element.replaceChildren(
      h('strong', {}, `Step ${this.#step + 1} of ${this.#steps.length}`),
      h('p', {}, step.text),
      h('div', { class: 'row' },
        last && button('Build my own creature', () => { this.#end(); go('build'); }, { class: 'primary' }),
        last && button('Keep training the dog', () => { this.#end(); go('train', this.#petId); }),
        button(last ? 'Done' : 'Leave the tour', () => this.#end(), { class: 'quiet' })));
  }

  #end(): void {
    clearInterval(this.#timer);
    this.dismiss();
    this.#step = -1;
    this.element.hidden = true;
  }
}

export const tutorial = new Tutorial();
