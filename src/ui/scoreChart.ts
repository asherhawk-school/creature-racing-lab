import type { GenerationRecord } from '../learn/trainer.ts';
import { h, s } from './dom.ts';

const SERIES = [
  { key: 'champion', name: 'Champion', color: '#008a63' },
  { key: 'best', name: 'Best attempt', color: '#c65a1b' },
  { key: 'middle', name: 'Middle attempt', color: '#4a6fd0' },
] as const;

const PAD = { left: 40, right: 14, top: 10, bottom: 24 };

/** A round step that gives about `count` grid lines. */
function niceStep(range: number, count: number): number {
  const rough = range / count;
  const power = 10 ** Math.floor(Math.log10(rough));
  return [1, 2, 5, 10].map((m) => m * power).find((step) => step >= rough)!;
}

/** Distance per generation, with a readout under the pointer and a table. */
export class ScoreChart {
  readonly element: HTMLElement;
  readonly #plot = h('div', { class: 'plot' });
  readonly #tip = h('div', { class: 'tip', hidden: true });
  readonly #rows = h('tbody');
  readonly #table: HTMLDetailsElement;
  #history: GenerationRecord[] = [];
  #width = 0;
  #height = 0;

  constructor() {
    this.#table = h('details', { class: 'chart-table', on: { toggle: () => this.#fillTable() } },
      h('summary', {}, 'Show as a table'),
      h('div', { class: 'table-scroll' }, h('table', {},
        h('thead', {}, h('tr', {}, h('th', {}, 'Generation'), ...SERIES.map((x) => h('th', {}, `${x.name} (m)`)))),
        this.#rows)));
    this.element = h('figure', { class: 'chart' },
      h('figcaption', {},
        h('strong', {}, 'Distance in 10 seconds'),
        h('span', { class: 'legend' }, ...SERIES.map(({ name, color }) => {
          const key = h('i');
          key.style.background = color;
          return h('span', {}, key, name);
        })),
        this.#note),
      this.#plot, this.#table);
    this.#plot.addEventListener('pointermove', (e) => this.#point(e.offsetX));
    this.#plot.addEventListener('pointerleave', () => { this.#tip.hidden = true; this.#line?.setAttribute('visibility', 'hidden'); });
    new ResizeObserver(() => {
      if (this.#plot.clientWidth !== this.#width || this.#plot.clientHeight !== this.#height) this.#draw();
    }).observe(this.#plot);
  }

  readonly #note = h('span', { class: 'hint' });
  #line: SVGElement | null = null;

  /** `easier` says that the attempts run on easier ground than the champion's test. */
  update(history: GenerationRecord[], easier = false): void {
    this.#history = history;
    this.#note.textContent = easier ? 'The champion is tested at full difficulty. The attempts still run on easier ground.' : '';
    this.#draw();
    if (this.#table.open) this.#fillTable();
  }

  #x(i: number): number {
    const span = Math.max(1, this.#history.length - 1);
    return PAD.left + (i / span) * (this.#width - PAD.left - PAD.right);
  }

  #draw(): void {
    this.#width = this.#plot.clientWidth;
    this.#height = this.#plot.clientHeight;
    if (this.#width < 60 || this.#height < 60) return;
    const H = this.#history;
    if (H.length === 0) {
      this.#plot.replaceChildren(h('p', { class: 'empty' }, 'The graph starts with the first generation.'));
      return;
    }
    let top = 2;
    for (const r of H) top = Math.max(top, r.best, r.champion);
    const step = niceStep(top, 4);
    top = Math.ceil(top / step) * step;
    const y = (v: number) => PAD.top + (1 - Math.max(0, v) / top) * (this.#height - PAD.top - PAD.bottom);

    const svg = s('svg', { width: this.#width, height: this.#height, role: 'img', 'aria-label': this.#summary() });
    for (let v = 0; v <= top + 1e-9; v += step) {
      svg.append(
        s('line', { x1: PAD.left, x2: this.#width - PAD.right, y1: y(v), y2: y(v), class: 'grid' }),
        s('text', { x: PAD.left - 6, y: y(v) + 4, 'text-anchor': 'end' }, `${Number(v.toFixed(1))}${v + step > top + 1e-9 ? ' m' : ''}`));
    }
    const every = Math.max(1, niceStep(Math.max(4, H.length), 6));
    for (let g = every; g <= H.length; g += every) {
      svg.append(s('text', { x: this.#x(g - 1), y: this.#height - 6, 'text-anchor': 'middle' }, String(g)));
    }
    for (const { key, color } of SERIES.toReversed()) {
      const d = H.map((r, i) => `${i ? 'L' : 'M'}${this.#x(i).toFixed(1)} ${y(r[key]).toFixed(1)}`).join('');
      svg.append(s('path', { d, fill: 'none', stroke: color, 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }));
      const last = H.at(-1)!;
      svg.append(s('circle', { cx: this.#x(H.length - 1), cy: y(last[key]), r: 4, fill: color, class: 'end' }));
    }
    this.#line = s('line', { y1: PAD.top, y2: this.#height - PAD.bottom, class: 'crosshair', visibility: 'hidden' });
    svg.append(this.#line);
    this.#plot.replaceChildren(svg, this.#tip);
  }

  #summary(): string {
    const last = this.#history.at(-1)!;
    return `After ${this.#history.length} generations the champion covers ${last.champion.toFixed(1)} metres.`;
  }

  #point(px: number): void {
    const H = this.#history;
    if (H.length === 0 || !this.#line) return;
    const span = this.#width - PAD.left - PAD.right;
    const i = Math.max(0, Math.min(H.length - 1, Math.round(((px - PAD.left) / span) * (H.length - 1))));
    const x = this.#x(i);
    this.#line.setAttribute('x1', String(x));
    this.#line.setAttribute('x2', String(x));
    this.#line.setAttribute('visibility', 'visible');
    this.#tip.replaceChildren(h('div', { class: 'tip-title' }, `Generation ${i + 1}`), ...SERIES.map(({ key, name, color }) => {
      const mark = h('i');
      mark.style.background = color;
      return h('div', {}, mark, h('strong', {}, `${H[i]![key].toFixed(1)} m`), ` ${name}`);
    }));
    this.#tip.hidden = false;
    const right = x > this.#width / 2;
    this.#tip.style.left = right ? '' : `${x + 10}px`;
    this.#tip.style.right = right ? `${this.#width - x + 10}px` : '';
  }

  #fillTable(): void {
    if (!this.#table.open) return;
    this.#rows.replaceChildren(...this.#history.map((r, i) => h('tr', {},
      h('td', {}, i + 1), ...SERIES.map(({ key }) => h('td', {}, r[key].toFixed(1))))).reverse());
  }
}
