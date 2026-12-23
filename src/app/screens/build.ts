import { mainLimb } from '../../core/brain.ts';
import { CONFIG } from '../../core/config.ts';
import {
  defaultLimbWeight, limbLength, limbWeight, parseCreature, parseCreatureText, snapStrength, totalStrength, totalWeight,
} from '../../core/creature.ts';
import type { Creature, Limb, Point } from '../../core/creature.ts';
import {
  addLimb, addMuscle, alongLimb, changeLimb, creatureWarnings, distanceTo, fillMuscles, findLimb, flipCreature,
  holdingJoint, idleJoints, mirrorLimb, moveEnd, moveLimb, newCreature, pointAlong, removeLimb, renameLimb, toggleFootPad,
  twinLimb,
} from '../../core/edit.ts';
import { DEFAULT_LOOK, LOOK_PARTS } from '../../core/look.ts';
import type { Look } from '../../core/look.ts';
import { Simulation } from '../../core/simulation.ts';
import { CREATURES } from '../../creatures/index.ts';
import { button, choice, h } from '../../ui/dom.ts';
import { PAINTS, drawCreature, readEfforts, readPose, restPose } from '../../ui/drawCreature.ts';
import { CanvasPainter } from '../../ui/painter.ts';
import { play } from '../../ui/sound.ts';
import { lab } from '../lab.ts';
import { go } from '../screen.ts';
import type { Screen } from '../screen.ts';
import { session } from '../session.ts';

type Tool = 'move' | 'limb' | 'muscle' | 'foot';
type Picked = { kind: 'limb'; id: string } | { kind: 'muscle'; id: string } | null;
type Drag =
  | { kind: 'end'; id: string; end: 'from' | 'to'; start: Creature }
  | { kind: 'limb'; id: string; start: Creature; at: Point }
  | { kind: 'muscle-end'; id: string; end: 'a' | 'b'; start: Creature }
  | { kind: 'new-limb'; parent: string; from: Point; to: Point }
  | { kind: 'new-muscle'; a: string; aAt: Point; to: Point };

const HINTS: Record<Tool, string> = {
  move: 'Click a part to choose it. Drag it, or drag its round handles.',
  limb: 'Press on the body and drag outward to grow a new limb.',
  muscle: 'Press on one limb and drag to another to add a muscle.',
  foot: 'Click the end of a limb to add or remove a foot pad.',
};
const MAX_UNDO = 200;
const MAX_FILE_BYTES = 1_000_000;

export class BuildScreen implements Screen {
  readonly element: HTMLElement;
  readonly #canvas = h('canvas', { attrs: { 'aria-label': 'Creature drawing' } });
  readonly #view = h('div', { class: 'view build-view' });
  readonly #hint = h('p', { class: 'caption' });
  readonly #tools;
  readonly #undoButton = button('Undo', () => this.#undo());
  readonly #redoButton = button('Redo', () => this.#redo());
  readonly #name = h('input', { type: 'text', maxLength: 40, id: 'creature-name', on: { change: () => this.#rename() } });
  readonly #budget = h('div', { class: 'budget' });
  readonly #inspector = h('section', { class: 'inspector' });
  readonly #problems = h('section', { class: 'problems', attrs: { 'aria-live': 'polite' } });
  readonly #fill = button('Add missing muscles', () => this.#edit(fillMuscles(this.#c)));
  readonly #drop = button('Drop test', () => this.#test('limp'));
  readonly #hand = button('Move by hand', () => this.#test('hand'));
  readonly #looks = h('div', { class: 'looks' });
  readonly #hands = h('section', { class: 'hands' });
  readonly #save = button('Save', () => void this.#store('home'));
  readonly #train = button('Save and train', () => void this.#store('train'), { class: 'primary' });
  readonly #editing = h('div', { class: 'editing' });

  #c: Creature = newCreature('New creature');
  #petId: string | null = null;
  #opened: string | null = null;
  #tool: Tool = 'move';
  #picked: Picked = null;
  #drag: Drag | null = null;
  #past: Creature[] = [];
  #future: Creature[] = [];
  #sim: Simulation | null = null;
  #frame = 0;
  #last = 0;
  #debt = 0;
  #scale = 200;
  /** What the picture shows: left edge, right edge, and top, in metres. */
  #box = { x0: -1.2, x1: 1.2, y1: 1.9 };

  constructor() {
    this.#tools = choice<Tool>('Tool', [['move', 'Move'], ['limb', 'Limb'], ['muscle', 'Muscle'], ['foot', 'Foot pad']], 'move', (t) => this.#useTool(t));
    this.#view.append(this.#hint, h('div', { class: 'view-tools' }, this.#tools, this.#undoButton, this.#redoButton), this.#canvas);

    const starters = h('select', { attrs: { 'aria-label': 'Start from' }, on: { change: () => {
      const pick = CREATURES[Number(starters.value)];
      if (starters.value === 'new') this.#replace({ ...newCreature(this.#c.name) });
      else if (pick) this.#replace({ ...structuredClone(pick), name: this.#petId ? this.#c.name : pick.name });
      starters.value = '';
    } } }, h('option', { value: '' }, 'Start from…'), h('option', { value: 'new' }, 'A plain body'),
    ...CREATURES.map((c, i) => h('option', { value: String(i) }, c.name)));
    const file = h('input', { type: 'file', accept: '.json,application/json', attrs: { 'aria-label': 'Load a creature file' }, on: { change: () => {
      const picked = file.files?.[0];
      file.value = '';
      if (picked) void this.#loadFile(picked);
    } } });

    const files = h('details', { class: 'files' }, h('summary', {}, 'Creature files'),
      h('div', { class: 'row' }, h('label', { class: 'file' }, 'Load a file', file), button('Save as a file', () => this.#download())));
    this.#editing.append(this.#budget, this.#problems, this.#fill, this.#inspector,
      h('details', { class: 'files' }, h('summary', {}, 'Looks'), this.#looks), files);
    this.element = h('div', { class: 'screen split' }, this.#view, h('aside', { class: 'panel' },
      h('label', { class: 'field', htmlFor: 'creature-name' }, 'Name', this.#name),
      starters,
      this.#editing,
      this.#hands,
      h('div', { class: 'foot' },
        h('div', { class: 'row' }, this.#drop, this.#hand), h('div', { class: 'row' }, this.#save, this.#train))));

    this.#canvas.addEventListener('pointerdown', (e) => this.#down(e));
    this.#canvas.addEventListener('pointermove', (e) => this.#moveTo(e));
    this.#canvas.addEventListener('pointerup', () => this.#up());
    this.#canvas.addEventListener('pointercancel', () => { this.#drag = null; });
    window.addEventListener('keydown', (e) => this.#key(e));
    this.#view.addEventListener('dragover', (e) => e.preventDefault());
    this.#view.addEventListener('drop', (e) => {
      e.preventDefault();
      const dropped = e.dataTransfer?.files[0];
      if (dropped) void this.#loadFile(dropped);
    });
    new ResizeObserver(() => this.#draw()).observe(this.#view);
  }

  show(id: string | null): void {
    // Coming back to the same page keeps unsaved work.
    const key = id ?? 'new';
    if (this.#opened !== key) {
      this.#opened = key;
      const pet = id ? lab.get(id) : undefined;
      this.#petId = pet?.id ?? null;
      this.#c = pet ? structuredClone(pet.creature) : newCreature(lab.freeName('New creature'));
      this.#past = [];
      this.#future = [];
      this.#picked = null;
      this.#useTool(pet ? 'move' : 'limb');
      this.#fit();
    }
    this.#refresh();
    this.#last = performance.now();
    const loop = (now: number) => {
      this.#frame = requestAnimationFrame(loop);
      this.#tick(Math.min(0.1, (now - this.#last) / 1000));
      this.#last = now;
    };
    cancelAnimationFrame(this.#frame);
    this.#frame = requestAnimationFrame(loop);
  }

  hide(): void {
    cancelAnimationFrame(this.#frame);
    this.#stopTest();
  }

  // ---- changes and undo

  #edit(next: Creature): void {
    if (next === this.#c) return;
    this.#remember(this.#c);
    this.#c = next;
    this.#refresh();
  }

  #remember(old: Creature): void {
    this.#past.push(old);
    if (this.#past.length > MAX_UNDO) this.#past.shift();
    this.#future = [];
  }

  #replace(next: Creature): void {
    this.#picked = null;
    this.#edit(next);
    this.#fit();
    this.#refresh();
  }

  #undo(): void {
    const old = this.#past.pop();
    if (!old) return;
    this.#future.push(this.#c);
    this.#c = old;
    this.#refresh();
  }

  #redo(): void {
    const next = this.#future.pop();
    if (!next) return;
    this.#past.push(this.#c);
    this.#c = next;
    this.#refresh();
  }

  #rename(): void {
    const name = this.#name.value.trim().slice(0, 40);
    if (name) this.#edit({ ...this.#c, name });
    this.#name.value = this.#c.name;
  }

  #useTool(tool: Tool): void {
    this.#stopTest();
    this.#tool = tool;
    this.#tools.select(tool);
    this.#hint.textContent = HINTS[tool];
    this.#canvas.style.cursor = tool === 'move' ? 'grab' : 'crosshair';
    this.#draw();
  }

  async #loadFile(file: File): Promise<void> {
    if (file.size > MAX_FILE_BYTES) return this.#showProblems(['The file is too big to be a creature.']);
    const result = parseCreatureText(await file.text());
    if (result.ok) this.#replace(result.creature);
    else this.#showProblems(['That file cannot be loaded.', ...result.errors]);
  }

  #download(): void {
    const url = URL.createObjectURL(new Blob([JSON.stringify(this.#c, null, 2)], { type: 'application/json' }));
    h('a', { href: url, download: `${this.#c.name.replace(/[^\w -]/g, '') || 'creature'}.json` }).click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async #store(next: 'home' | 'train'): Promise<void> {
    const result = parseCreature(this.#c);
    if (!result.ok) return;
    const { creature } = result;
    let pet = this.#petId ? lab.get(this.#petId) : undefined;
    if (pet) {
      if (session.running && session.petId === pet.id) await session.pause();
      if (!sameParts(pet.creature, creature)) {
        pet.genes = null;
        pet.generations = 0;
        pet.trainedOn = null;
      }
      pet.creature = creature;
      pet.report = undefined; // It may do better or worse on the courses now.
      await lab.save(pet);
    } else {
      pet = await lab.add({ ...creature, name: lab.freeName(creature.name) });
    }
    if (session.petId === pet.id) session.petId = null; // Load it afresh.
    this.#opened = null;
    go(next, next === 'train' ? pet.id : undefined);
  }

  // ---- panel

  #refresh(): void {
    const c = this.#c;
    this.#name.value = c.name;
    this.#undoButton.disabled = this.#past.length === 0;
    this.#redoButton.disabled = this.#future.length === 0;
    if (this.#picked?.kind === 'limb' && !findLimb(c, this.#picked.id)) this.#picked = null;
    if (this.#picked?.kind === 'muscle' && !c.muscles.some((m) => m.id === this.#picked!.id)) this.#picked = null;
    this.#fill.hidden = idleJoints(c).length === 0;

    const bar = (label: string, used: number, limit: number, unit: string) => {
      const fill = h('i');
      fill.style.width = `${Math.min(100, (100 * used) / limit)}%`;
      return h('div', { class: used > limit ? 'bar over' : 'bar' },
        h('span', {}, label), h('span', {}, `${used.toFixed(0)} of ${limit} ${unit}`), h('div', {}, fill));
    };
    const { budget, limb, muscle, footPad } = CONFIG;
    this.#budget.replaceChildren(
      bar('Weight', totalWeight(c), budget.weight, 'kg'), bar('Muscle power', totalStrength(c), budget.strength, 'N'),
      h('p', { class: 'hint' }, `${c.limbs.length} of ${limb.maxCount} limbs, ${c.muscles.length} of ${muscle.maxCount} muscles, ${c.footPads.length} of ${footPad.maxCount} foot pads`));

    const result = parseCreature(c);
    this.#showProblems(result.ok ? [] : result.errors);
    for (const b of [this.#save, this.#train, this.#drop, this.#hand]) b.disabled = !result.ok;
    this.#inspect();
    this.#dress();
    this.#draw();
  }

  /** Color, pattern, eyes and hat. None of it changes how a creature moves. */
  #dress(): void {
    const look = this.#c.look ?? DEFAULT_LOOK;
    const wear = (part: keyof Look, value: number) => this.#edit({ ...this.#c, look: { ...look, [part]: value } });
    const select = (part: 'pattern' | 'eyes' | 'hat', label: string) => {
      const id = `look-${part}`;
      const box = h('select', { id, on: { change: () => wear(part, Number(box.value)) } },
        ...LOOK_PARTS[part].map((name, i) => h('option', { value: String(i), selected: look[part] === i }, name)));
      return h('label', { class: 'field', htmlFor: id }, label, box);
    };
    this.#looks.replaceChildren(
      h('div', { class: 'swatches', attrs: { role: 'group', 'aria-label': 'Color' } }, ...LOOK_PARTS.color.map((name, i) => {
        const swatch = button('', () => wear('color', i), { title: name, attrs: { 'aria-label': name, 'aria-pressed': String(look.color === i) } });
        swatch.style.background = `#${PAINTS[i]![0].toString(16).padStart(6, '0')}`;
        return swatch;
      })),
      select('pattern', 'Pattern'), select('eyes', 'Eyes'), select('hat', 'Hat'));
  }

  #showProblems(errors: string[]): void {
    const warnings: ReturnType<typeof creatureWarnings> = errors.length === 0 ? creatureWarnings(this.#c) : [];
    const pet = this.#petId ? lab.get(this.#petId) : undefined;
    if (errors.length === 0 && pet?.genes && !sameParts(pet.creature, this.#c)) {
      warnings.unshift({ text: 'The body has new or missing parts, so its brain will not fit. If you save, it has to learn from nothing. Undo to keep the brain.' });
    }
    this.#problems.replaceChildren(
      errors.length > 0 && h('div', { class: 'errors' }, h('strong', {}, 'Fix this first'), h('ul', {}, ...errors.slice(0, 5).map((e) => h('li', {}, e)))) || '',
      warnings.length > 0 && h('div', { class: 'warnings' }, h('strong', {}, 'Worth a look'), h('ul', {}, ...warnings.slice(0, 5).map((w) =>
        h('li', {}, w.limb || w.muscle
          ? button(w.text, () => {
            this.#picked = w.limb ? { kind: 'limb', id: w.limb } : { kind: 'muscle', id: w.muscle! };
            this.#refresh();
          }, { class: 'link' })
          : w.text)))) || '');
  }

  #slider(label: string, value: number, min: number, max: number, step: number, unit: string, change: (v: number) => Creature): HTMLElement {
    const out = h('output', {}, `${value}${unit}`);
    let start: Creature | null = null;
    const input = h('input', { type: 'range', min: String(min), max: String(max), step: String(step), value: String(value), attrs: { 'aria-label': label }, on: {
      input: () => {
        start ??= this.#c;
        out.value = `${input.value}${unit}`;
        this.#c = change(Number(input.value));
        this.#draw();
      },
      // One undo step for the whole slide, however long it took.
      change: () => {
        if (start) this.#remember(start);
        start = null;
        this.#refresh();
      },
    } });
    return h('div', { class: 'slider' }, h('span', {}, label), out, input);
  }

  #inspect(): void {
    const c = this.#c;
    const picked = this.#picked;
    if (!picked) {
      this.#inspector.replaceChildren(h('p', { class: 'hint' }, 'Choose a limb or muscle to change it.'),
        h('div', { class: 'row' }, button('Turn around', () => this.#edit(flipCreature(this.#c)))));
      return;
    }
    if (picked.kind === 'muscle') {
      const muscle = c.muscles.find((m) => m.id === picked.id)!;
      this.#inspector.replaceChildren(h('h3', {}, muscle.id),
        this.#slider('Strength', muscle.strength, CONFIG.muscle.minStrength, CONFIG.muscle.maxStrength, 10, ' N', (v) => ({
          ...this.#c, muscles: this.#c.muscles.map((m) => (m.id === picked.id ? { ...m, strength: snapStrength(v) } : m)),
        })),
        h('p', { class: 'hint' }, 'Drag its ends in the picture. Farther from the joint is stronger but slower.'),
        h('div', { class: 'row' }, button('Remove muscle', () => this.#edit({ ...this.#c, muscles: this.#c.muscles.filter((m) => m.id !== picked.id) }), { class: 'danger' })));
      return;
    }
    const limb = findLimb(c, picked.id)!;
    const isBody = c.limbs[mainLimb(c)] === limb;
    const hold = isBody ? undefined : holdingJoint(c, limb.id);
    const length = (metres: number): Creature => {
      const now = findLimb(this.#c, limb.id)!;
      const joint = holdingJoint(this.#c, limb.id);
      // Stretch away from the joint, so the limb stays where it is attached.
      const fromEnd = joint ? alongLimb(now, joint.at) > 0.5 : false;
      const [still, moving] = fromEnd ? [now.to, now.from] : [now.from, now.to];
      const k = metres / limbLength(now);
      return moveEnd(this.#c, limb.id, fromEnd ? 'from' : 'to', [still[0] + (moving[0] - still[0]) * k, still[1] + (moving[1] - still[1]) * k]);
    };
    const angle = (part: 'min' | 'max') => (v: number): Creature => ({
      ...this.#c, joints: this.#c.joints.map((j) => (hold && j.a === hold.a && j.b === hold.b ? { ...j, [part]: v } : j)),
    });
    const L = CONFIG.limb;
    const normal = defaultLimbWeight(limb);
    const name = h('input', { type: 'text', value: limb.id, maxLength: 40, attrs: { 'aria-label': 'Limb name' }, on: { change: () => {
      const next = renameLimb(this.#c, limb.id, name.value);
      const renamed = name.value.trim().slice(0, 40);
      if (next !== this.#c) this.#picked = { kind: 'limb', id: renamed };
      this.#edit(next);
      name.value = this.#picked?.id ?? '';
    } } });
    const head = h('input', { type: 'checkbox', id: 'is-head', checked: c.head === limb.id, on: { change: () => {
      const { head: _, ...rest } = this.#c;
      this.#edit(head.checked ? { ...rest, head: limb.id } : rest);
    } } });
    this.#inspector.replaceChildren(
      name,
      isBody ? h('p', { class: 'hint' }, 'This is the main body, the heaviest limb.') : h('div', { class: 'row' },
        button('Copy to far side', () => this.#edit(twinLimb(this.#c, limb.id)), { title: 'Adds the same leg behind the body, like the other half of a pair' }),
        button('Mirror to back', () => this.#edit(mirrorLimb(this.#c, limb.id)), { title: 'Adds a mirrored copy at the other end of the body' })),
      this.#slider('Length', Math.round(limbLength(limb) * 100), L.minLength * 100, L.maxLength * 100, 1, ' cm', (v) => length(v / 100)),
      this.#slider('Thickness', Math.round(limb.thickness * 100), L.minThickness * 100, L.maxThickness * 100, 1, ' cm', (v) =>
        changeLimb(this.#c, limb.id, { thickness: v / 100, ...(limb.weight !== undefined && { weight: undefined }) } as Partial<Limb>)),
      this.#slider('Weight', Math.round((100 * limbWeight(limb)) / normal), L.minWeightFactor * 100, L.maxWeightFactor * 100, 5, '%', (v) => {
        const now = findLimb(this.#c, limb.id)!;
        const { weight: _, ...plain } = now;
        const next: Limb = v === 100 ? plain : { ...plain, weight: Math.round(defaultLimbWeight(now) * v / 10) / 10 };
        return { ...this.#c, limbs: this.#c.limbs.map((l) => (l.id === limb.id ? next : l)) };
      }),
      ...(hold ? [
        this.#slider('Bends back', hold.min, -CONFIG.joint.maxAngle, 0, 5, '°', angle('min')),
        this.#slider('Bends forward', hold.max, 0, CONFIG.joint.maxAngle, 5, '°', angle('max')),
      ] : []),
      h('label', { class: 'check', htmlFor: 'is-head' }, head, 'This is the head'),
      ...(isBody ? [] : [h('div', { class: 'row' }, button('Remove limb', () => this.#edit(removeLimb(this.#c, limb.id)), { class: 'danger' }))]));
  }

  // ---- pointer

  #fit(): void {
    let x0 = Infinity, x1 = -Infinity, y1 = 0, y0 = Infinity;
    for (const l of this.#c.limbs) {
      x0 = Math.min(x0, l.from[0], l.to[0]);
      x1 = Math.max(x1, l.from[0], l.to[0]);
      y0 = Math.min(y0, l.from[1], l.to[1]);
      y1 = Math.max(y1, l.from[1], l.to[1]);
    }
    const middle = (x0 + x1) / 2;
    const half = Math.max(1.2, (x1 - x0) / 2 + 0.4);
    this.#box = { x0: middle - half, x1: middle + half, y1: Math.max(1.7, y1 + 0.35) };
  }

  #ground(): number {
    let low = Infinity;
    for (const l of this.#c.limbs) low = Math.min(low, Math.min(l.from[1], l.to[1]) - l.thickness / 2);
    return Math.min(0, low);
  }

  #x = (m: number): number => this.#view.clientWidth / 2 + (m - (this.#box.x0 + this.#box.x1) / 2) * this.#scale;
  #y = (m: number): number => this.#view.clientHeight - 60 - m * this.#scale;

  #at(e: PointerEvent): Point {
    const box = this.#canvas.getBoundingClientRect();
    return [
      (e.clientX - box.left - this.#view.clientWidth / 2) / this.#scale + (this.#box.x0 + this.#box.x1) / 2,
      (this.#view.clientHeight - 60 - (e.clientY - box.top)) / this.#scale,
    ];
  }

  /** The limb under a point. The nearest to the viewer wins. */
  #limbAt(p: Point, slack = 6): string | null {
    const near = this.#c.limbs.findLast((l) => distanceTo(l, p) <= l.thickness / 2);
    if (near) return near.id;
    const close = this.#c.limbs.findLast((l) => distanceTo(l, p) <= l.thickness / 2 + slack / this.#scale);
    return close?.id ?? null;
  }

  #down(e: PointerEvent): void {
    if (e.button !== 0) return;
    if (this.#sim) this.#stopTest();
    this.#canvas.setPointerCapture(e.pointerId);
    const p = this.#at(e);
    const c = this.#c;
    const near = (q: Point) => Math.hypot(q[0] - p[0], q[1] - p[1]) * this.#scale <= 13;

    if (this.#tool === 'limb') {
      const parent = this.#limbAt(p, 14);
      if (!parent) { this.#hint.textContent = 'Start on a limb that is already there, so the new one is joined to it.'; return; }
      const limb = findLimb(c, parent)!;
      let t = alongLimb(limb, p);
      // Ends are where joints usually go, so they pull a little.
      const reach = 0.06 / limbLength(limb);
      if (t < reach) t = 0;
      if (t > 1 - reach) t = 1;
      const from = pointAlong(limb, t);
      this.#drag = { kind: 'new-limb', parent, from, to: p };
      return;
    }
    if (this.#tool === 'muscle') {
      const a = this.#limbAt(p);
      if (a) this.#drag = { kind: 'new-muscle', a, aAt: p, to: p };
      return;
    }
    if (this.#tool === 'foot') {
      let best: { id: string; end: 'from' | 'to'; d: number } | null = null;
      for (const l of c.limbs) for (const end of ['from', 'to'] as const) {
        const d = Math.hypot(l[end][0] - p[0], l[end][1] - p[1]);
        if (d < l.thickness / 2 + 0.08 && (!best || d < best.d)) best = { id: l.id, end, d };
      }
      if (best) this.#edit(toggleFootPad(c, best.id, best.end));
      return;
    }

    if (this.#picked?.kind === 'limb') {
      const limb = findLimb(c, this.#picked.id)!;
      for (const end of ['to', 'from'] as const) {
        if (near(limb[end])) { this.#drag = { kind: 'end', id: limb.id, end, start: c }; return; }
      }
    }
    if (this.#picked?.kind === 'muscle') {
      const m = c.muscles.find((x) => x.id === this.#picked!.id)!;
      for (const end of ['a', 'b'] as const) {
        if (near(end === 'a' ? m.aAt : m.bAt)) { this.#drag = { kind: 'muscle-end', id: m.id, end, start: c }; return; }
      }
    }
    const muscle = c.muscles.findLast((m) => distanceTo({ id: '', from: m.aAt, to: m.bAt, thickness: 0 }, p) * this.#scale <= 6);
    if (muscle) {
      this.#picked = { kind: 'muscle', id: muscle.id };
    } else {
      const id = this.#limbAt(p);
      this.#picked = id ? { kind: 'limb', id } : null;
      if (id) this.#drag = { kind: 'limb', id, start: c, at: p };
    }
    this.#refresh();
  }

  #moveTo(e: PointerEvent): void {
    const drag = this.#drag;
    if (!drag) return;
    const p = this.#at(e);
    switch (drag.kind) {
      case 'end': this.#c = moveEnd(drag.start, drag.id, drag.end, p); break;
      case 'limb': {
        const dx = p[0] - drag.at[0], dy = p[1] - drag.at[1];
        // A click that wobbles a little is still a click.
        if (Math.hypot(dx, dy) * this.#scale > 4) this.#c = moveLimb(drag.start, drag.id, dx, dy);
        break;
      }
      case 'muscle-end': {
        const m = drag.start.muscles.find((x) => x.id === drag.id)!;
        const limb = findLimb(drag.start, drag.end === 'a' ? m.a : m.b)!;
        // Moving the end into its own limb keeps it attached.
        const moved = addMuscle({ ...drag.start, muscles: [] }, limb.id, p, limb.id, p).muscles[0]!.aAt;
        this.#c = { ...drag.start, muscles: drag.start.muscles.map((x) => (x.id === m.id ? { ...x, [drag.end === 'a' ? 'aAt' : 'bAt']: moved } : x)) };
        break;
      }
      case 'new-limb': case 'new-muscle': drag.to = p; break;
    }
    this.#draw();
  }

  #up(): void {
    const drag = this.#drag;
    this.#drag = null;
    if (!drag) return;
    if (drag.kind === 'new-limb') {
      const long = Math.hypot(drag.to[0] - drag.from[0], drag.to[1] - drag.from[1]);
      if (long >= CONFIG.limb.minLength) {
        const parent = findLimb(this.#c, drag.parent)!;
        const thickness = Math.max(CONFIG.limb.minThickness + 0.02, Math.min(0.12, parent.thickness * 0.75));
        const { creature, id } = addLimb(this.#c, drag.parent, drag.from, drag.to, thickness);
        this.#picked = { kind: 'limb', id };
        this.#edit(creature);
        play('pop');
      }
    } else if (drag.kind === 'new-muscle') {
      const b = this.#limbAt(drag.to);
      if (b && b !== drag.a) {
        const next = addMuscle(this.#c, drag.a, drag.aAt, b, drag.to);
        this.#picked = { kind: 'muscle', id: next.muscles.at(-1)!.id };
        this.#edit(next);
        play('pop');
      } else this.#hint.textContent = 'A muscle has to end on another limb.';
    } else if (this.#c !== drag.start) {
      this.#remember(drag.start);
      this.#refresh();
    }
    this.#draw();
  }

  #key(e: KeyboardEvent): void {
    if (!this.element.isConnected || (e.target as HTMLElement).matches('input[type=text], textarea, select')) return;
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      if (e.shiftKey) this.#redo();
      else this.#undo();
    } else if ((e.key === 'Delete' || e.key === 'Backspace') && this.#picked) {
      e.preventDefault();
      const { kind, id } = this.#picked;
      this.#edit(kind === 'limb' ? removeLimb(this.#c, id) : { ...this.#c, muscles: this.#c.muscles.filter((m) => m.id !== id) });
    } else if (e.key === 'Escape') {
      this.#picked = null;
      this.#stopTest();
      this.#refresh();
    }
  }

  // ---- trying it out

  #test(kind: 'limp' | 'hand'): void {
    const same = this.#sim !== null && (this.#hands.childElementCount > 0) === (kind === 'hand');
    this.#stopTest();
    const result = parseCreature(this.#c);
    if (same || !result.ok) return;
    const sim = new Simulation(result.creature, { limp: kind === 'limp' });
    this.#sim = sim;
    this.#debt = 0;
    this.#editing.hidden = true;
    this.#hint.textContent = kind === 'limp' ? 'This is how the body falls when it is limp.' : 'Move its muscles with the sliders.';
    (kind === 'limp' ? this.#drop : this.#hand).textContent = 'Back to building';
    if (kind === 'hand') {
      const { minContraction, maxExtension } = CONFIG.muscle;
      this.#hands.replaceChildren(...result.creature.muscles.map((m, i) => {
        const out = h('output', {}, '100%');
        const input = h('input', { type: 'range', min: String(minContraction * 100), max: String(maxExtension * 100), value: '100', attrs: { 'aria-label': m.id }, on: { input: () => {
          sim.setMuscle(i, Number(input.value) / 100);
          out.value = `${input.value}%`;
        } } });
        return h('div', { class: 'slider' }, h('span', {}, m.id), out, input);
      }));
    }
  }

  #stopTest(): void {
    this.#hands.replaceChildren();
    this.#editing.hidden = false;
    this.#drop.textContent = 'Drop test';
    this.#hand.textContent = 'Move by hand';
    if (!this.#sim) return;
    this.#sim.free();
    this.#sim = null;
    this.#hint.textContent = HINTS[this.#tool];
    this.#draw();
  }

  #tick(seconds: number): void {
    if (!this.#sim) return;
    this.#debt += seconds * CONFIG.physics.stepsPerSecond;
    for (; this.#debt >= 1; this.#debt--) this.#sim.step();
    this.#draw();
  }

  // ---- picture

  #draw(): void {
    const width = this.#view.clientWidth;
    const height = this.#view.clientHeight;
    if (width < 20 || height < 20) return;
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    const canvas = this.#canvas;
    if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
    }
    this.#scale = Math.min((width - 40) / (this.#box.x1 - this.#box.x0), (height - 120) / this.#box.y1);
    const c = canvas.getContext('2d')!;
    c.setTransform(ratio, 0, 0, ratio, 0, 0);
    c.clearRect(0, 0, width, height);

    // Squared paper, one square every 10 cm.
    const left = Math.floor(((0 - width / 2) / this.#scale + (this.#box.x0 + this.#box.x1) / 2) * 10);
    const right = left + Math.ceil((width / this.#scale) * 10) + 1;
    for (let i = left; i <= right; i++) {
      c.fillStyle = i % 10 === 0 ? '#b9cfd0' : '#d3e2e1';
      c.fillRect(Math.round(this.#x(i / 10)), 0, 1, height);
    }
    const top = Math.ceil((height / this.#scale) * 10);
    for (let i = -5; i <= top; i++) {
      c.fillStyle = i % 10 === 0 ? '#b9cfd0' : '#d3e2e1';
      c.fillRect(0, Math.round(this.#y(i / 10)), width, 1);
    }
    const sim = this.#sim;
    const floor = this.#y(sim ? 0 : this.#ground());
    c.fillStyle = '#d98e63';
    c.fillRect(0, floor, width, height - floor);
    c.fillStyle = '#9a5a3a';
    c.fillRect(0, floor, width, 3);

    const painter = new CanvasPainter(c);
    const creature = sim ? sim.creature : this.#c;
    const pick = this.#picked;
    // A test starts with the front on the start line. Show it where it was drawn.
    const offset = sim ? Math.max(...this.#c.limbs.map((l) => Math.max(l.from[0], l.to[0]) + l.thickness / 2)) : 0;
    drawCreature(painter, creature, sim ? readPose(sim) : restPose(creature), {
      x: (m) => this.#x(m + offset), y: this.#y, scale: this.#scale,
      efforts: sim ? readEfforts(sim) : undefined,
      mood: sim?.headTouches() ? 'fallen' : 'normal',
      ...(!sim && pick?.kind === 'limb' && { highlightLimb: creature.limbs.findIndex((l) => l.id === pick.id) }),
      ...(!sim && pick?.kind === 'muscle' && { highlightMuscle: creature.muscles.findIndex((m) => m.id === pick.id) }),
    });
    if (sim) return;

    const handle = (p: Point) => {
      painter.circle(this.#x(p[0]), this.#y(p[1]), 8, 0x1f6f5c);
      painter.circle(this.#x(p[0]), this.#y(p[1]), 5.5, 0xffffff);
    };
    if (this.#tool === 'move' && pick?.kind === 'limb') {
      const limb = findLimb(this.#c, pick.id);
      if (limb) { handle(limb.from); handle(limb.to); }
    }
    if (this.#tool === 'move' && pick?.kind === 'muscle') {
      const muscle = this.#c.muscles.find((m) => m.id === pick.id);
      if (muscle) { handle(muscle.aAt); handle(muscle.bAt); }
    }
    if (this.#tool === 'foot') for (const l of this.#c.limbs) for (const p of [l.from, l.to]) {
      painter.circle(this.#x(p[0]), this.#y(p[1]), 6, 0x1f6f5c, 0.45);
    }
    const drag = this.#drag;
    if (drag?.kind === 'new-limb') {
      painter.line(this.#x(drag.from[0]), this.#y(drag.from[1]), this.#x(drag.to[0]), this.#y(drag.to[1]), 0.1 * this.#scale, 0x1f6f5c, 0.5);
      handle(drag.from);
    } else if (drag?.kind === 'new-muscle') {
      painter.line(this.#x(drag.aAt[0]), this.#y(drag.aAt[1]), this.#x(drag.to[0]), this.#y(drag.to[1]), 6, 0xc8402f, 0.7);
    }
  }
}

/**
 * An old brain still fits if no part was added or removed. It then has a head
 * start on the new body. Otherwise the creature has to learn from nothing.
 */
function sameParts(a: Creature, b: Creature): boolean {
  const parts = (c: Creature) => JSON.stringify([c.joints.map((j) => [j.a, j.b]), c.muscles.map((m) => [m.a, m.b]), c.footPads]);
  return parts(a) === parts(b);
}
