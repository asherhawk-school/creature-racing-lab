import { Runner } from '../../core/attempt.ts';
import { brainSize } from '../../core/brain.ts';
import type { Genes } from '../../core/brain.ts';
import { CONFIG } from '../../core/config.ts';
import { COURSES, COURSE_IDS, LEVELS, LEVEL_DIFFICULTY, buildTrack } from '../../core/courses.ts';
import type { CourseId, Level, Track } from '../../core/courses.ts';
import type { Creature } from '../../core/creature.ts';
import type { Terrain } from '../../core/terrain.ts';
import type { Subject } from '../../learn/trainer.ts';
import { BrainView } from '../../ui/brainView.ts';
import { button, choice, h } from '../../ui/dom.ts';
import { readEfforts, readPose, thumbnail } from '../../ui/drawCreature.ts';
import type { Pose } from '../../ui/drawCreature.ts';
import { CourseChart } from '../../ui/courseChart.ts';
import type { Report } from '../../ui/courseChart.ts';
import { FamilyTree } from '../../ui/familyTree.ts';
import { Scene } from '../../ui/scene.ts';
import { ScoreChart } from '../../ui/scoreChart.ts';
import { lab } from '../lab.ts';
import type { Pet } from '../lab.ts';
import { go } from '../screen.ts';
import type { Screen } from '../screen.ts';
import { LEVEL_NAMES } from '../raceView.ts';
import { session } from '../session.ts';
import { workers } from '../workers.ts';

/** Seconds one showing lasts, and how long to look at a fall. */
const SHOW_SECONDS = 15;
const FALL_SECONDS = 1.2;
/** At top speed, simulate for this long in every picture, in milliseconds. */
const FAST_BUDGET = 9;

type Speed = '1' | '2' | '4' | '8' | 'max';
type Mode = 'now' | 'compare';

interface Actor {
  runner: Runner;
  genes: Genes;
  pose: Pose;
  efforts: Float32Array;
  label: string;
  fellAt: number | null;
}

export class TrainScreen implements Screen {
  readonly element: HTMLElement;
  readonly #view = h('div', { class: 'view' });
  readonly #caption = h('p', { class: 'caption' });
  readonly #chart = new ScoreChart();
  readonly #brain = new BrainView();
  readonly #tree = new FamilyTree(({ genes, label }) => this.#watchAncestor(genes, label));
  readonly #title = h('h2');
  readonly #petPicker = h('select', { attrs: { 'aria-label': 'Creature to train' }, on: { change: () => go('train', this.#petPicker.value) } });
  readonly #thumb = h('div', { class: 'thumb' });
  readonly #stats = h('dl', { class: 'stats' });
  readonly #main = button('Start training', () => void this.#toggle(), { class: 'primary' });
  readonly #setup = h('div', { class: 'setup' });
  readonly #blank = h('input', { type: 'checkbox', id: 'blank-brain' });
  readonly #restart = button('Train on something else', () => { this.#choosing = true; this.#refresh(); });
  readonly #courses = new CourseChart();
  readonly #testLevel = choice<Level>('Course difficulty', LEVELS.map((id) => [id, LEVEL_NAMES[id]] as const), 'race', (v) => { this.#reportLevel = v; void this.#test(); });
  readonly #report = h('section', { class: 'report' }, this.#testLevel, this.#courses.element);
  #reportLevel: Level = 'race';
  #testing = '';
  readonly #message = h('p', { class: 'message', attrs: { role: 'status' } });
  #modeChoice;
  #scene: Scene | null = null;
  #visible = false;
  #pet: Pet | null = null;
  #subject: Subject = 'flat';
  #level: Level = 'race';
  #choosing = false;
  #speed: Speed = '1';
  #mode: Mode = 'now';
  #ancestor: { genes: Genes; label: string } | null = null;
  #actors: Actor[] = [];
  #terrain: Terrain | null = null;
  #course: CourseId = 'flat';
  #round = 0;
  #debt = 0;
  #jump = true;
  #showingBlank = false;

  constructor() {
    const subjects = [...COURSE_IDS.map((id) => [id, COURSES[id].name] as const), ['mixed', 'All five'] as const];
    this.#setup.append(
      h('h3', {}, 'What to practice'),
      choice<Subject>('Course', subjects, this.#subject, (v) => { this.#subject = v; }),
      choice<Level>('Difficulty', [['practice', 'Gentle'], ['race', 'Normal'], ['hard', 'Hard']], this.#level, (v) => { this.#level = v; }),
      h('label', { class: 'check', htmlFor: 'blank-brain' }, this.#blank, 'Forget everything and start with a blank brain'),
    );
    this.#modeChoice = choice<Mode>('What to watch', [['now', 'Best now'], ['compare', 'Then and now']], 'now', (v) => this.#setMode(v));
    const speed = choice<Speed>('Watching speed', [['1', '1x'], ['2', '2x'], ['4', '4x'], ['8', '8x'], ['max', 'Max']], '1', (v) => { this.#speed = v; });
    this.#view.append(this.#caption, h('div', { class: 'view-tools' }, this.#modeChoice, speed));
    this.element = h('div', { class: 'screen train' },
      this.#view,
      h('div', { class: 'readouts' }, this.#chart.element, this.#brain.element),
      h('aside', { class: 'panel' },
        h('div', { class: 'who' }, this.#thumb, h('div', {}, this.#title, this.#petPicker)),
        this.#setup, this.#main, this.#restart, this.#message, this.#stats, this.#tree.element, this.#report,
        h('div', { class: 'row' },
          button('Edit body', () => this.#pet && go('build', this.#pet.id)),
          button('Race it', () => this.#pet && go('race', this.#pet.id)))),
    );
    session.addEventListener('change', () => this.#refresh());
    session.addEventListener('generation', () => {
      this.#refresh();
      // Do not keep showing a blank brain once there is a better one to watch.
      if (this.#showingBlank && session.training && session.training.champion.generation > 0) this.#startRound();
    });
    lab.addEventListener('change', () => { if (this.#visible) this.#listPets(); });
  }

  async show(id: string | null): Promise<void> {
    this.#visible = true;
    const pet = lab.get(id ?? session.petId ?? '') ?? lab.pets[0];
    if (!pet) return go('home');
    // Looking at a creature must not stop another one's training by surprise.
    if (session.running && session.petId !== pet.id) await session.pause();
    this.#pet = pet;
    this.#choosing = false;
    this.#ancestor = null;
    this.#title.textContent = pet.creature.name;
    this.#thumb.replaceChildren(thumbnail(pet.creature, 84, 60));
    this.#listPets();
    await session.open(pet.id);
    this.#scene ??= await this.#makeScene();
    if (!this.#visible) return;
    this.#scene.active = true;
    this.#refresh();
    this.#startRound();
  }

  hide(): void {
    this.#visible = false;
    if (this.#scene) this.#scene.active = false;
    this.#clearActors();
  }

  async #makeScene(): Promise<Scene> {
    const scene = await Scene.create(this.#view);
    scene.onFrame((seconds) => this.#frame(seconds));
    return scene;
  }

  #listPets(): void {
    this.#petPicker.replaceChildren(...lab.pets.map((p) =>
      h('option', { value: p.id, selected: p.id === this.#pet?.id }, p.creature.name)));
  }

  async #toggle(): Promise<void> {
    if (session.running) {
      this.#main.disabled = true;
      this.#main.textContent = 'Finishing this generation…';
      await session.pause();
      this.#main.disabled = false;
      this.#refresh();
    } else if (session.training && !this.#choosing) {
      session.resume();
    } else {
      this.#choosing = false;
      this.#ancestor = null;
      await session.begin({ subject: this.#subject, level: this.#level, blank: this.#blank.checked });
      this.#blank.checked = false;
      this.#startRound();
    }
  }

  #refresh(): void {
    if (!this.#visible || !this.#pet) return;
    const { training, running } = session;
    const setting = !training || this.#choosing;
    this.#setup.hidden = !setting;
    (this.#blank.parentElement as HTMLElement).hidden = !this.#pet.genes;
    this.#restart.hidden = setting || running;
    if (!this.#main.disabled) {
      this.#main.textContent = running ? 'Pause training' : setting ? 'Start training' : 'Keep training';
    }
    this.#message.textContent = session.error
      ? `Training stopped: ${session.error}`
      : running ? 'Learning. Every generation is saved.' : training ? 'Paused and saved.' : 'Pick a course, then start.';
    void this.#test();
    const easier = !!training && training.subject !== 'flat' && training.difficulty < LEVEL_DIFFICULTY[training.level];
    this.#chart.update(training?.history ?? [], easier);
    this.#tree.update(training);
    const row = (name: string, value: string) => [h('dt', {}, name), h('dd', {}, value)];
    const minutes = (t: number) => (t < 60 ? `${t.toFixed(0)} s` : `${Math.floor(t / 60)} min ${Math.round(t % 60)} s`);
    this.#stats.replaceChildren(...(training ? [
      ...row('Learning on', training.subject === 'mixed' ? 'All five' : COURSES[training.subject].name),
      ...row('Generation', String(training.cma.generation)),
      ...row('Attempts', training.attempts.toLocaleString('en')),
      ...row('Champion', `${training.champion.distance.toFixed(1)} m in ${CONFIG.attempt.seconds} s`),
      ...(training.subject === 'flat' ? [] : row('Difficulty', `${Math.round((100 * training.difficulty) / LEVEL_DIFFICULTY[training.level])}%`)),
      ...row('Time spent', minutes(training.seconds)),
      ...row('Caught cheating', String(training.cheaters.length)),
    ] : []));
  }

  /** Races the creature alone on every course, out of sight. */
  async #test(): Promise<void> {
    const pet = this.#pet;
    if (!pet) return;
    const level = this.#reportLevel;
    const known = pet.report?.level === level && pet.report.generations === pet.generations ? pet.report.results : null;
    // While it is learning, the workers have better things to do.
    this.#report.hidden = !pet.genes || session.running;
    if (this.#report.hidden) return;
    this.#courses.update(known ?? {}, level);
    const key = `${pet.id} ${level} ${pet.generations}`;
    if (known || this.#testing === key) return;
    this.#testing = key;
    const { creature, genes, generations } = pet;
    const results: Report = {};
    try {
      await Promise.all(COURSE_IDS.map(async (course) => {
        const { results: [result] } = await workers().race({ course, level, seed: 1, entrants: [{ creature, genes: genes! }] });
        results[course] = result!;
        if (this.#testing === key) this.#courses.update(results, level);
      }));
    } catch {
      // The workers were restarted. The next visit tests again.
      if (this.#testing === key) this.#testing = '';
      return;
    }
    if (this.#testing !== key) return;
    this.#testing = '';
    pet.report = { level, generations, results };
    await lab.save(pet);
  }

  #setMode(mode: Mode): void {
    this.#mode = mode;
    this.#ancestor = null;
    this.#modeChoice.select(mode);
    this.#startRound();
  }

  #watchAncestor(genes: Genes, label: string): void {
    this.#mode = 'now';
    this.#modeChoice.select('now');
    this.#ancestor = { genes, label };
    this.#startRound();
  }

  #clearActors(): void {
    for (const { runner } of this.#actors) runner.free();
    this.#actors = [];
  }

  /** Puts the newest champion (or a row of ancestors) on a fresh track. */
  #startRound(): void {
    this.#clearActors();
    const pet = this.#pet;
    if (!pet || !this.#visible) return;
    const training = session.training;
    const subject = training?.subject ?? 'flat';
    this.#round++;
    this.#course = subject === 'mixed' ? COURSE_IDS[this.#round % COURSE_IDS.length]! : subject;
    const track: Track = {
      course: this.#course, difficulty: training?.difficulty ?? 0, seed: 5000 + this.#round,
      roughness: training ? CONFIG.learning.roughness / 2 : 0,
    };
    this.#terrain = buildTrack(track);
    const creature = training ? { ...training.creature, ...(pet.creature.look && { look: pet.creature.look }) } : pet.creature;
    const now = training && training.champion.generation > 0 ? training.champion.genes : pet.genes;

    if (this.#mode === 'compare' && training) {
      for (const { generation, genes } of training.snapshots) this.#addActor(creature, genes, `Generation ${generation}`);
      if (now) this.#addActor(creature, now, 'Now');
    } else {
      const genes = this.#ancestor?.genes ?? now ?? emptyGenes(creature);
      this.#showingBlank = !this.#ancestor && !now;
      this.#addActor(creature, genes, '');
    }
    this.#jump = true;
    this.#caption.textContent = this.#describe();
  }

  #describe(): string {
    const training = session.training;
    if (this.#mode === 'compare') {
      return this.#actors.length > 1 ? 'The same creature, then and now' : 'Train it first, then compare it with its past';
    }
    if (this.#ancestor) return `Ancestor: ${this.#ancestor.label}`;
    if (training && training.champion.generation > 0) return `Best so far, from generation ${training.champion.generation}`;
    return this.#pet?.genes ? 'Its trained brain' : 'It has not learned anything yet';
  }

  #addActor(creature: Creature, genes: Genes, label: string): void {
    const runner = new Runner(creature, genes, this.#terrain!);
    this.#actors.push({
      runner, genes, label, fellAt: null, pose: readPose(runner.sim), efforts: readEfforts(runner.sim),
    });
  }

  #step(): boolean {
    let busy = false;
    for (const actor of this.#actors) {
      const { sim } = actor.runner;
      if (actor.fellAt !== null && sim.seconds > actor.fellAt + FALL_SECONDS) continue;
      if (sim.seconds >= SHOW_SECONDS || !sim.health().ok) continue;
      actor.runner.step();
      if (actor.fellAt === null && sim.headTouches()) actor.fellAt = sim.seconds;
      busy = true;
    }
    return busy;
  }

  #frame(seconds: number): void {
    if (!this.#visible || !this.#scene || !this.#terrain || this.#actors.length === 0) return;
    let busy = true;
    if (this.#speed === 'max') {
      const until = performance.now() + FAST_BUDGET;
      while (busy && performance.now() < until) busy = this.#step();
    } else {
      this.#debt += Math.min(0.05, seconds) * Number(this.#speed) * CONFIG.physics.stepsPerSecond;
      const until = performance.now() + FAST_BUDGET;
      for (; this.#debt >= 1 && busy && performance.now() < until; this.#debt--) busy = this.#step();
      this.#debt = Math.min(this.#debt, 1);
    }
    let focus = -Infinity;
    for (const a of this.#actors) {
      readPose(a.runner.sim, a.pose);
      readEfforts(a.runner.sim, a.efforts);
      focus = Math.max(focus, a.runner.sim.centre().x);
    }
    const compare = this.#actors.length > 1;
    this.#scene.draw({
      terrain: this.#terrain, course: this.#course, focus: compare ? focus - 1.5 : focus, jump: this.#jump,
      lanes: this.#actors.map((a) => ({
        creature: a.runner.sim.creature, pose: a.pose, efforts: a.efforts, label: a.label,
        mood: a.fellAt !== null ? 'fallen' as const : 'normal' as const,
      })),
    }, seconds);
    this.#jump = false;
    const lead = this.#actors.at(-1)!;
    this.#brain.draw(lead.runner.sim.creature, lead.genes, lead.runner.brain);
    if (!busy) this.#startRound();
  }
}

function emptyGenes(creature: Creature): Genes {
  return new Int8Array(brainSize(creature));
}
