import { initPhysics } from './core/simulation.ts';
import { lab } from './app/lab.ts';
import { go } from './app/screen.ts';
import type { Page, Screen } from './app/screen.ts';
import { BuildScreen } from './app/screens/build.ts';
import { HomeScreen } from './app/screens/home.ts';
import { RaceScreen } from './app/screens/race.ts';
import { TrainScreen } from './app/screens/train.ts';
import { records } from './app/records.ts';
import { button, h } from './ui/dom.ts';
import { isMuted, setMuted } from './ui/sound.ts';

const PAGES: [Page, string][] = [['home', 'Creatures'], ['build', 'Build'], ['train', 'Train'], ['race', 'Race']];

const root = document.getElementById('app')!;
const stage = h('main');
const links = new Map(PAGES.map(([page, label]) => [page, h('a', { href: `#${page}` }, label)]));
const nav = h('nav', { attrs: { 'aria-label': 'Main' } }, ...links.values());
const sound = button('', () => { setMuted(!isMuted()); showSound(); }, { class: 'quiet sound' });
const showSound = () => { sound.textContent = isMuted() ? 'Sound is off' : 'Sound is on'; };
showSound();
root.replaceChildren(h('header', { class: 'top' }, h('a', { class: 'brand', href: '#home' }, 'Creature racing lab'), nav, sound), stage);

await Promise.all([initPhysics(), lab.load(), records.load()]);

const screens: Partial<Record<Page, Screen>> = { home: new HomeScreen(), build: new BuildScreen(), train: new TrainScreen(), race: new RaceScreen() };
let current: Screen | null = null;

async function route(): Promise<void> {
  const [page = '', id = null] = location.hash.slice(1).split('/');
  const screen = screens[page as Page];
  if (!screen) return go('home');
  if (current !== screen) {
    current?.hide();
    stage.replaceChildren(screen.element);
  }
  current = screen;
  for (const [name, link] of links) {
    if (name === page) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  await screen.show(id);
}

window.addEventListener('hashchange', () => void route());
await route();
