import { CONFIG } from './core/config.ts';
import { parseCreatureText, totalStrength, totalWeight } from './core/creature.ts';
import type { Creature } from './core/creature.ts';
import { RandomMuscles, stepsPerDecision } from './core/randomMuscles.ts';
import { Simulation, initPhysics } from './core/simulation.ts';
import { CREATURES } from './creatures/index.ts';
import { Stage } from './ui/stage.ts';

/** Creature files are a few kilobytes. Anything this big is a mistake. */
const MAX_FILE_BYTES = 1_000_000;
/** After a hiccup, skip ahead rather than rush to catch up. */
const MAX_CATCH_UP = 0.1;

const get = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const ui = {
  stage: get('stage'),
  summary: get('summary'),
  creatures: get('creatures'),
  file: get<HTMLInputElement>('file'),
  errors: get('errors'),
  pause: get<HTMLButtonElement>('pause'),
  reset: get<HTMLButtonElement>('reset'),
  random: get<HTMLButtonElement>('random'),
  relax: get<HTMLButtonElement>('relax'),
  muscles: get('muscles'),
  status: get('status'),
};

await initPhysics();
const stage = new Stage();
await stage.start(ui.stage);

let sim = new Simulation(CREATURES[0]!);
let driver: RandomMuscles | null = null;
let paused = false;
let broken = false;
let waiting = 0;
let sliders: { input: HTMLInputElement; output: HTMLOutputElement }[] = [];

function showMuscle(index: number): void {
  const percent = Math.round(sim.muscleTarget(index) * 100);
  const { input, output } = sliders[index]!;
  input.value = String(percent);
  output.value = `${percent}%`;
}

function buildSliders(): void {
  const { minContraction, maxExtension } = CONFIG.muscle;
  sliders = [];
  ui.muscles.replaceChildren(
    ...sim.creature.muscles.map((muscle, i) => {
      const row = document.createElement('div');
      const label = document.createElement('label');
      const output = document.createElement('output');
      const input = document.createElement('input');
      row.className = 'muscle';
      label.textContent = muscle.id;
      label.htmlFor = input.id = `muscle-${i}`;
      input.type = 'range';
      input.min = String(minContraction * 100);
      input.max = String(maxExtension * 100);
      input.addEventListener('input', () => {
        setRandom(false);
        sim.setMuscle(i, Number(input.value) / 100);
        showMuscle(i);
      });
      const point = (on: boolean) => () => { stage.highlight = on ? i : -1; };
      row.addEventListener('pointerenter', point(true));
      row.addEventListener('pointerleave', point(false));
      input.addEventListener('focus', point(true));
      input.addEventListener('blur', point(false));
      row.append(label, output, input);
      sliders.push({ input, output });
      return row;
    }),
  );
  sliders.forEach((_, i) => showMuscle(i));
}

function setPaused(value: boolean): void {
  paused = value;
  ui.pause.textContent = paused ? 'Play' : 'Pause';
}

function setRandom(on: boolean): void {
  driver = on ? new RandomMuscles(Date.now(), sim.muscleCount) : null;
  ui.random.setAttribute('aria-pressed', String(on));
}

function load(creature: Creature): void {
  sim.free();
  sim = new Simulation(creature);
  if (driver) setRandom(true);
  broken = false;
  waiting = 0;
  stage.highlight = -1;
  stage.resetCamera();
  setPaused(false);
  buildSliders();
  showErrors([]);
  ui.summary.textContent =
    `${creature.name}: ${totalWeight(creature).toFixed(0)} of ${CONFIG.budget.weight} kg, ` +
    `${totalStrength(creature).toFixed(0)} of ${CONFIG.budget.strength} N of muscle`;
  for (const button of ui.creatures.querySelectorAll('button')) {
    button.setAttribute('aria-pressed', String(button.textContent === creature.name && CREATURES.includes(creature)));
  }
}

function showErrors(errors: string[]): void {
  ui.errors.hidden = errors.length === 0;
  const list = document.createElement('ul');
  list.append(...errors.slice(0, 6).map((text) => {
    const item = document.createElement('li');
    item.textContent = text;
    return item;
  }));
  if (errors.length > 6) list.append(`…and ${errors.length - 6} more.`);
  ui.errors.replaceChildren('That creature cannot be loaded.', list);
}

async function loadFile(file: File): Promise<void> {
  if (file.size > MAX_FILE_BYTES) return showErrors(['The file is too big to be a creature.']);
  const result = parseCreatureText(await file.text());
  if (result.ok) load(result.creature);
  else showErrors(result.errors);
}

function step(): void {
  if (driver && sim.stepCount % stepsPerDecision(sim) === 0) {
    driver.decide(sim);
    sliders.forEach((_, i) => showMuscle(i));
  }
  sim.step();
}

function showStatus(): void {
  const { jointGap, limbSpeed, ok } = sim.health();
  if (!ok && !broken) {
    broken = true;
    setPaused(true);
  }
  ui.status.classList.toggle('broken', broken);
  ui.status.textContent = broken
    ? 'The creature broke. Press Start over.'
    : `In one piece · ${sim.seconds.toFixed(1)} s · widest joint gap ${(jointGap * 1000).toFixed(1)} mm · ` +
      `fastest limb ${limbSpeed.toFixed(1)} m/s`;
}

for (const creature of CREATURES) {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = creature.name;
  button.addEventListener('click', () => load(creature));
  ui.creatures.append(button);
}
ui.pause.addEventListener('click', () => { if (!broken) setPaused(!paused); });
ui.reset.addEventListener('click', () => load(sim.creature));
ui.random.addEventListener('click', () => setRandom(!driver));
ui.relax.addEventListener('click', () => {
  setRandom(false);
  sliders.forEach((_, i) => { sim.setMuscle(i, 1); showMuscle(i); });
});
ui.file.addEventListener('change', () => {
  const file = ui.file.files?.[0];
  ui.file.value = ''; // So the same file can be picked again after an edit.
  if (file) void loadFile(file);
});
window.addEventListener('dragover', (event) => event.preventDefault());
window.addEventListener('drop', (event) => {
  event.preventDefault();
  const file = event.dataTransfer?.files[0];
  if (file) void loadFile(file);
});

load(CREATURES[0]!);
stage.onFrame((seconds) => {
  if (!paused) {
    waiting = Math.min(waiting + seconds, MAX_CATCH_UP);
    for (; waiting >= sim.stepSeconds; waiting -= sim.stepSeconds) step();
  }
  showStatus();
  stage.draw(sim, seconds);
});
