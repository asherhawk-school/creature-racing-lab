import type { Champion, Cheater, Training } from '../learn/trainer.ts';
import { h, s } from './dom.ts';

const STEP = 72;
const TRUNK = 46;
const BRANCH = 104;

/**
 * The line of champions, oldest first. Each dot is a big improvement on the one
 * before. Brains that only worked through a physics bug are dead branches.
 */
export class FamilyTree {
  readonly element: HTMLElement;
  readonly #scroll = h('div', { class: 'tree-scroll' });
  #shown = '';

  readonly #onPick: (pick: { genes: Int8Array; label: string }) => void;

  constructor(onPick: (pick: { genes: Int8Array; label: string }) => void) {
    this.#onPick = onPick;
    this.element = h('figure', { class: 'tree' },
      h('figcaption', {}, h('strong', {}, 'Family tree'),
        h('span', { class: 'hint' }, 'Click one to watch it run.')),
      this.#scroll);
  }

  update(training: Training | null): void {
    const milestones = training?.milestones ?? [];
    const cheaters = training?.cheaters ?? [];
    const key = [...milestones, ...cheaters].map((m) => `${m.generation}:${m.distance}`).join();
    if (key === this.#shown && this.#scroll.childElementCount > 0) return;
    this.#shown = key;
    if (milestones.length === 0) {
      this.#scroll.replaceChildren(h('p', { class: 'empty' }, 'The first ancestor appears after a generation or two.'));
      return;
    }
    const width = milestones.length * STEP + 60;
    const svg = s('svg', { width, height: cheaters.length ? 138 : 88, role: 'group', 'aria-label': 'Family tree' });
    const x = (i: number) => 40 + i * STEP;
    svg.append(s('line', { x1: x(0), x2: x(milestones.length - 1), y1: TRUNK, y2: TRUNK, class: 'trunk' }));
    const longest = Math.max(...milestones.map((m) => m.distance), 1);

    cheaters.forEach((cheat) => {
      const parent = Math.max(0, milestones.findLastIndex((m) => m.generation <= cheat.generation));
      const px = x(parent) + STEP * 0.5;
      svg.append(s('path', { d: `M${x(parent)} ${TRUNK}Q${x(parent) + 12} ${BRANCH} ${px} ${BRANCH}`, class: 'dead' }));
      svg.append(this.#node(cheat, px, BRANCH, 7, 'cheat', `Cheater, gen ${cheat.generation}`));
    });
    milestones.forEach((m, i) => {
      svg.append(this.#node(m, x(i), TRUNK, 7 + 9 * Math.sqrt(m.distance / longest), 'kin', `Generation ${m.generation}`));
      svg.append(s('text', { x: x(i), y: 16, 'text-anchor': 'middle', class: 'far' }, `${m.distance.toFixed(1)} m`));
      svg.append(s('text', { x: x(i), y: TRUNK + 32, 'text-anchor': 'middle' }, m.generation === 0 ? 'before' : `gen ${m.generation}`));
    });
    this.#scroll.replaceChildren(svg);
    this.#scroll.scrollLeft = width;
  }

  #node(m: Champion | Cheater, cx: number, cy: number, r: number, kind: string, label: string): SVGElement {
    const pick = () => this.#onPick({ genes: m.genes, label });
    const node = s('g', { class: kind, tabindex: 0, role: 'button', 'aria-label': `${label}, ${m.distance.toFixed(1)} metres` },
      s('circle', { cx, cy, r: Math.max(16, r), class: 'hit' }), s('circle', { cx, cy, r }));
    if (kind === 'cheat') node.append(s('text', { x: cx, y: cy + 24, 'text-anchor': 'middle' }, 'cheated'));
    node.addEventListener('click', pick);
    node.addEventListener('keydown', (e) => {
      if ((e as KeyboardEvent).key === 'Enter' || (e as KeyboardEvent).key === ' ') { e.preventDefault(); pick(); }
    });
    return node;
  }
}
