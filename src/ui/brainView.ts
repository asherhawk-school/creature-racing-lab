import { geneToWeight, senseNames } from '../core/brain.ts';
import type { Brain, Genes } from '../core/brain.ts';
import type { Creature } from '../core/creature.ts';
import { h } from './dom.ts';

const WARM = [198, 90, 27] as const;
const COOL = [74, 111, 208] as const;

interface Link {
  from: number;
  to: number;
  layer: 0 | 1;
  weight: number;
}

/** Shows a brain at work: senses on the left, neurons, and muscles on the right. */
export class BrainView {
  readonly element: HTMLElement;
  readonly #canvas = h('canvas', { attrs: { role: 'img', 'aria-label': 'The brain at work' } });
  readonly #note = h('p', { class: 'hint' }, 'Point at a dot to see what it is.');
  #creature: Creature | null = null;
  #genes: Genes | null = null;
  #names: string[] = [];
  #dots: { x: number; y: number; name: string }[] = [];
  /** The strongest links, so the picture stays readable. */
  #links: Link[] = [];

  constructor() {
    this.element = h('figure', { class: 'brain' },
      h('figcaption', {}, h('strong', {}, 'Brain'), h('span', { class: 'hint' }, 'orange is on, blue is reversed')),
      this.#canvas, this.#note);
    this.#canvas.addEventListener('pointermove', (e) => {
      const near = this.#dots.map((d) => ({ d, r: Math.hypot(d.x - e.offsetX, d.y - e.offsetY) })).sort((a, b) => a.r - b.r)[0];
      this.#note.textContent = near && near.r < 14 ? near.d.name : 'Point at a dot to see what it is.';
    });
  }

  #prepare(creature: Creature, genes: Genes): void {
    this.#creature = creature;
    this.#genes = genes;
    this.#names = senseNames(creature);
    const inputs = this.#names.length;
    const links: Link[] = [];
    let k = 1;
    for (let n = 0; n < 16; n++) {
      k++;
      for (let i = 0; i < inputs; i++) links.push({ from: i, to: n, layer: 0, weight: geneToWeight(genes[k++]!) });
    }
    for (let m = 0; m < creature.muscles.length; m++) {
      k++;
      for (let n = 0; n < 16; n++) links.push({ from: n, to: m, layer: 1, weight: geneToWeight(genes[k++]!) });
    }
    this.#links = links.sort((a, b) => Math.abs(b.weight) - Math.abs(a.weight)).slice(0, 90);
  }

  draw(creature: Creature, genes: Genes, brain: Brain): void {
    if (this.#creature !== creature || this.#genes !== genes) this.#prepare(creature, genes);
    const canvas = this.#canvas;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (width < 40 || height < 40) return;
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
    }
    const c = canvas.getContext('2d')!;
    c.setTransform(ratio, 0, 0, ratio, 0, 0);
    c.clearRect(0, 0, width, height);
    const layers = [brain.senses, brain.neurons, brain.orders];
    const at = (layer: number, i: number) => ({
      x: 12 + (layer * (width - 24)) / 2,
      y: 8 + ((i + 0.5) * (height - 16)) / layers[layer]!.length,
    });
    const paint = (value: number, alpha: number) => {
      const [r, g, b] = value >= 0 ? WARM : COOL;
      return `rgba(${r},${g},${b},${alpha})`;
    };
    for (const { from, to, layer, weight } of this.#links) {
      const signal = weight * layers[layer]![from]!;
      const a = at(layer, from);
      const b = at(layer + 1, to);
      c.strokeStyle = paint(signal, Math.min(0.85, 0.05 + Math.abs(signal) * 0.35));
      c.lineWidth = 0.5 + Math.min(2.5, Math.abs(weight));
      c.beginPath();
      c.moveTo(a.x, a.y);
      c.lineTo(b.x, b.y);
      c.stroke();
    }
    this.#dots = [];
    layers.forEach((values, layer) => {
      values.forEach((value, i) => {
        const p = at(layer, i);
        const r = layer === 0 ? Math.min(5, (height - 16) / values.length / 2 + 1) : 6;
        c.fillStyle = '#efe7d8';
        c.beginPath();
        c.arc(p.x, p.y, r, 0, Math.PI * 2);
        c.fill();
        c.fillStyle = paint(value, Math.min(1, Math.abs(value)));
        c.fill();
        c.strokeStyle = '#8a7c69';
        c.lineWidth = 0.75;
        c.stroke();
        const name = layer === 0 ? this.#names[i]! : layer === 1 ? `neuron ${i + 1}` : creature.muscles[i]!.id;
        this.#dots.push({ ...p, name: `${['Senses', 'Thinks', 'Moves'][layer]}: ${name}` });
      });
    });
  }
}
