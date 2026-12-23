import { CONFIG } from '../core/config.ts';
import { COURSES } from '../core/courses.ts';
import type { CourseId, Level } from '../core/courses.ts';
import { Race, summarize } from '../core/race.ts';
import type { RaceSummary } from '../core/race.ts';
import { button, h } from '../ui/dom.ts';
import { readPose, thumbnail } from '../ui/drawCreature.ts';
import type { Mood, Pose } from '../ui/drawCreature.ts';
import { Scene } from '../ui/scene.ts';
import { play } from '../ui/sound.ts';
import { Commentator } from './commentator.ts';
import type { Racer } from './racer.ts';

export interface RaceEvent {
  course: CourseId;
  level: Level;
  seed: number;
}

export const LEVEL_NAMES: Record<Level, string> = { practice: 'Practice', race: 'Normal', hard: 'Hard' };

/** Physics steps between two recorded pictures, so 60 a second. */
const TAPE_EVERY = 2;
const COUNTDOWN = 3;
/** At most this many milliseconds of physics per picture when skipping. */
const SKIP_BUDGET = 24;
const LIVE_BUDGET = 12;
const SLOW = 0.2;
/** Two finishers closer together than this need a photo, in seconds. */
const PHOTO_GAP = 0.35;

type Phase = 'idle' | 'countdown' | 'racing' | 'over' | 'replay';

interface Frame {
  poses: Pose[];
  moods: Mood[];
}

interface Row {
  element: HTMLElement;
  place: HTMLElement;
  value: HTMLElement;
  bar: HTMLElement;
}

/** Shows a race from the countdown to the slow-motion replay. */
export class RaceView {
  readonly element: HTMLElement;
  readonly #view = h('div', { class: 'view' });
  readonly #title = h('p', { class: 'caption' });
  readonly #big = h('div', { class: 'big', attrs: { 'aria-live': 'assertive' } });
  readonly #comment = h('p', { class: 'comment', attrs: { 'aria-live': 'polite' } });
  readonly #clock = h('output', { class: 'clock' });
  readonly #board = h('ol', { class: 'board' });
  readonly #actions = h('div', { class: 'row' });
  readonly #skip = button('Skip to the result', () => { this.#skipping = true; });

  #scene: Scene | null = null;
  #phase: Phase = 'idle';
  #race: Race | null = null;
  #racers: Racer[] = [];
  #event: RaceEvent = { course: 'flat', level: 'race', seed: 1 };
  #commentator: Commentator | null = null;
  #rows: Row[] = [];
  #tape: Frame[] = [];
  #falls: number[] = [];
  #moods: Mood[] = [];
  #countdown = 0;
  #debt = 0;
  #skipping = false;
  #jump = true;
  #follow: number | null = null;
  #replayAt = 0;
  #replayEnd = 0;
  #replaySpeed = 1;
  #boardAt = 0;
  #finishSounds = 0;
  #settle: ((summary: RaceSummary | null) => void) | null = null;
  #after: () => void = () => {};

  constructor() {
    this.#view.append(this.#title, this.#big, this.#comment);
    this.element = h('div', { class: 'race-view split' }, this.#view,
      h('aside', { class: 'panel' }, h('div', { class: 'board-head' }, h('h2', {}, 'Positions'), this.#clock), this.#board, this.#actions));
  }

  /**
   * Runs a race. Finishes with the result once every place is decided, or with
   * null if the player leaves. `after` says what the last button does.
   */
  async run(event: RaceEvent, racers: Racer[], after: { label: string; action: () => void }): Promise<RaceSummary | null> {
    this.stop();
    this.#scene ??= await this.#makeScene();
    this.#event = event;
    this.#racers = racers;
    this.#race = new Race({ ...event, entrants: racers });
    this.#commentator = new Commentator(racers.map((r) => r.name), event.seed);
    this.#tape = [];
    this.#falls = racers.map(() => 0);
    this.#moods = racers.map(() => 'normal');
    this.#debt = 0;
    this.#skipping = false;
    this.#jump = true;
    this.#follow = null;
    this.#finishSounds = 0;
    this.#countdown = COUNTDOWN + 0.6;
    this.#after = after.action;
    this.#title.textContent = `${COURSES[event.course].name}, ${this.#race.finish} m, ${LEVEL_NAMES[event.level].toLowerCase()}`;
    this.#comment.textContent = `${racers.length === 1 ? 'A practice run' : `${racers.length} creatures at the start`}. ${COURSES[event.course].challenge}.`;
    this.#makeBoard();
    this.#actions.replaceChildren(this.#skip, button('Leave', after.action));
    this.#actions.dataset.after = after.label;
    this.#record();
    this.#phase = 'countdown';
    this.#scene.active = true;
    return new Promise((resolve) => { this.#settle = resolve; });
  }

  /** Adds a line about the result, such as a new record. */
  note(text: string): void {
    this.#comment.textContent = `${this.#comment.textContent} ${text}`.trim();
  }

  /** Stops everything and frees the memory. */
  stop(): void {
    this.#settle?.(null);
    this.#settle = null;
    this.#race?.free();
    this.#race = null;
    this.#phase = 'idle';
    this.#tape = [];
    this.#big.textContent = '';
    this.#big.classList.remove('small');
    if (this.#scene) this.#scene.active = false;
  }

  async #makeScene(): Promise<Scene> {
    const scene = await Scene.create(this.#view);
    scene.onFrame((seconds) => this.#frame(seconds));
    return scene;
  }

  // ---- positions

  #makeBoard(): void {
    this.#rows = this.#racers.map((racer, i) => {
      const place = h('span', { class: 'place' });
      const value = h('span', { class: 'value' });
      const bar = h('i');
      const element = h('li', { class: racer.petId ? 'mine' : '' },
        h('button', { type: 'button', title: `Follow ${racer.name}`, on: { click: () => { this.#follow = this.#follow === i ? null : i; this.#drawBoard(); } } },
          place, thumbnail(racer.creature, 40, 30), h('span', { class: 'name' }, racer.name), value, h('span', { class: 'progress' }, bar)));
      return { element, place, value, bar };
    });
    this.#drawBoard();
  }

  #drawBoard(): void {
    const race = this.#race;
    if (!race) return;
    const order = race.order();
    // Only touch the list when the order really changes, or keyboard focus jumps.
    const wanted = order.map((lane) => this.#rows[lane]!.element);
    if (wanted.some((element, i) => this.#board.children[i] !== element)) {
      const focused = document.activeElement;
      this.#board.replaceChildren(...wanted);
      if (focused instanceof HTMLElement && this.#board.contains(focused)) focused.focus();
    }
    order.forEach((i, at) => {
      const lane = race.lanes[i]!;
      const row = this.#rows[i]!;
      const far = Math.max(0, Math.min(race.finish, lane.state === 'running' ? lane.front : lane.best));
      row.place.textContent = String(at + 1);
      row.value.textContent = lane.time !== null ? `${lane.time.toFixed(2)} s` : lane.state === 'retired' ? `out, ${far.toFixed(1)} m` : `${far.toFixed(1)} m`;
      row.bar.style.width = `${(100 * far) / race.finish}%`;
      row.element.classList.toggle('followed', this.#follow === i);
    });
    this.#clock.textContent = `${Math.min(race.seconds, race.timeLimit).toFixed(1)} s`;
  }

  // ---- running

  #record(): void {
    const race = this.#race!;
    this.#tape.push({
      poses: race.lanes.map((lane, i) => {
        // A lane that stands still can share its last picture.
        const last = this.#tape.at(-1)?.poses[i];
        return !lane.moving && last ? last : readPose(lane.runner.sim);
      }),
      moods: [...this.#moods],
    });
  }

  #step(): void {
    const race = this.#race!;
    race.step();
    race.lanes.forEach((lane, i) => {
      if (lane.falls > this.#falls[i]!) {
        this.#falls[i] = lane.falls;
        if (!this.#skipping) play('fall');
      }
      this.#moods[i] = lane.down ? 'fallen' : lane.state === 'finished' ? 'happy' : 'normal';
      if (lane.state === 'finished' && this.#rows[i] && !this.#rows[i].element.dataset.home) {
        this.#rows[i].element.dataset.home = 'yes';
        if (this.#finishSounds++ > 0 && !this.#skipping) play('finish');
        else if (this.#finishSounds === 1) {
          play(this.#racers.some((r) => r.petId) && !this.#racers[i]!.petId ? 'finish' : 'win');
          this.#scene!.celebrate();
        }
      }
    });
    if (race.stepCount % TAPE_EVERY === 0) this.#record();
    if (race.stepCount % 12 === 0 && this.#phase === 'racing') {
      const remark = this.#commentator!.watch(race);
      if (remark) this.#comment.textContent = remark;
    }
  }

  #frame(seconds: number): void {
    const race = this.#race;
    if (!race || !this.#scene) return;
    if (this.#phase === 'countdown') this.#countDown(seconds);
    if (this.#phase === 'racing' || this.#phase === 'over') {
      const until = performance.now() + (this.#skipping ? SKIP_BUDGET : LIVE_BUDGET);
      this.#debt += this.#skipping ? 1e6 : Math.min(0.1, seconds) * CONFIG.physics.stepsPerSecond;
      while (this.#debt >= 1 && !race.done && performance.now() < until && !(this.#skipping && race.decided)) {
        this.#step();
        this.#debt--;
      }
      // Too slow to keep up: run in slow motion rather than falling behind for ever.
      this.#debt = Math.min(this.#debt, 4);
      if (race.decided) this.#skipping = false;
      if (this.#phase === 'racing' && race.decided) this.#finish();
    }
    this.#boardAt += seconds;
    if (this.#boardAt > 0.15 && this.#phase !== 'replay') {
      this.#boardAt = 0;
      this.#drawBoard();
    }
    if (this.#phase === 'replay') this.#playTape(seconds);
    else this.#draw(this.#tape.at(-1)!, this.#focus(race), seconds);
  }

  #countDown(seconds: number): void {
    const before = Math.ceil(this.#countdown);
    this.#countdown -= seconds;
    const now = Math.ceil(this.#countdown);
    if (now !== before && now <= COUNTDOWN && now > 0) {
      this.#big.textContent = String(now);
      play('tick');
    }
    if (this.#countdown <= 0) {
      this.#big.textContent = 'Go!';
      play('go');
      this.#phase = 'racing';
      setTimeout(() => { if (this.#big.textContent === 'Go!') this.#big.textContent = ''; }, 800);
    }
  }

  /** Every place is decided. */
  #finish(): void {
    const race = this.#race!;
    this.#phase = 'over';
    this.#drawBoard();
    const summary = summarize(race);
    const times = race.lanes.flatMap((l) => l.time ?? []).sort((a, b) => a - b);
    const photo = times.length > 1 && times[1]! - times[0]! < PHOTO_GAP;
    if (times.length === 0) {
      this.#comment.textContent = 'Nobody finished. The course wins.';
      play('sad');
    } else if (photo) {
      this.#comment.textContent = `Photo finish! ${this.#racers[race.order()[0]!]!.name} wins by ${(times[1]! - times[0]!).toFixed(2)} s.`;
    }
    this.#actions.replaceChildren(
      ...(times.length > 0 ? [button(photo ? 'Photo finish' : 'Slow-motion finish', () => this.#replayFinish(), { class: photo ? 'primary' : '' })] : []),
      button('Replay the race', () => this.#replayAll()),
      button(this.#actions.dataset.after ?? 'Done', () => this.#after(), { class: photo ? '' : 'primary' }));
    this.#settle?.(summary);
    this.#settle = null;
  }

  #focus(race: Race): number {
    const wide = race.lanes.length > 1 ? 9 : 5;
    if (this.#follow !== null) return race.lanes[this.#follow]!.front - wide * 0.05;
    // Follow the leader. Once that one is home, follow the next one still running.
    const running = race.lanes.filter((lane) => lane.state === 'running');
    const home = race.lanes.some((lane) => lane.time !== null);
    const front = running.length > 0 ? Math.max(...running.map((lane) => lane.front))
      : home ? race.finish : Math.max(...race.lanes.map((lane) => lane.front));
    return Math.min(front, race.finish + 1) - wide * 0.12;
  }

  // ---- replays

  #replayFinish(): void {
    const times = this.#race!.lanes.flatMap((l) => l.time ?? []).sort((a, b) => a - b);
    const until = Math.min(times[1] !== undefined && times[1] - times[0]! < 2 ? times[1] : times[0]!, times[0]! + 2);
    this.#replay(times[0]! - 1, until + 0.4, SLOW);
  }

  #replayAll(): void {
    this.#replay(0, this.#tape.length * TAPE_EVERY / CONFIG.physics.stepsPerSecond, 1);
  }

  #replay(from: number, to: number, speed: number): void {
    // Let everyone run on past the line first, so that the tape is complete.
    while (!this.#race!.done) this.#step();
    const perSecond = CONFIG.physics.stepsPerSecond / TAPE_EVERY;
    this.#replayAt = Math.max(0, from * perSecond);
    this.#replayEnd = Math.min(this.#tape.length - 1, to * perSecond);
    this.#replaySpeed = speed;
    this.#phase = 'replay';
    this.#jump = true;
    this.#big.classList.add('small');
    this.#big.textContent = speed < 1 ? 'Slow motion' : 'Replay';
  }

  #playTape(seconds: number): void {
    const perSecond = CONFIG.physics.stepsPerSecond / TAPE_EVERY;
    this.#replayAt += Math.min(0.1, seconds) * this.#replaySpeed * perSecond;
    if (this.#replayAt >= this.#replayEnd) {
      this.#phase = 'over';
      this.#big.textContent = '';
      this.#big.classList.remove('small');
      return this.#draw(this.#tape[Math.floor(this.#replayEnd)]!, NaN, seconds);
    }
    const i = Math.floor(this.#replayAt);
    const a = this.#tape[i]!;
    const b = this.#tape[Math.min(i + 1, this.#tape.length - 1)]!;
    const part = this.#replayAt - i;
    // Slide between two recorded pictures, so slow motion stays smooth.
    const poses = a.poses.map((pose, lane) => pose.map((v, k) => v + (b.poses[lane]![k]! - v) * part));
    let focus = this.#race!.finish - 0.5;
    if (this.#replaySpeed === 1) {
      const fronts = poses.map((pose) => Math.max(...pose.filter((_, k) => k % 2 === 0)));
      focus = Math.min(this.#follow !== null ? fronts[this.#follow]! : Math.max(...fronts), this.#race!.finish + 1) - 1;
    }
    this.#draw({ poses, moods: a.moods }, focus, seconds);
  }

  #draw(frame: Frame, focus: number, seconds: number): void {
    const race = this.#race!;
    this.#scene!.draw({
      terrain: race.terrain, course: this.#event.course, finish: race.finish, focus, jump: this.#jump,
      lanes: this.#racers.map((racer, i) => ({
        creature: racer.creature, pose: frame.poses[i]!, mood: frame.moods[i]!, label: racer.name,
      })),
    }, seconds);
    this.#jump = false;
  }
}
