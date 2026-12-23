import { initPhysics } from './core/simulation.ts';
import { lab } from './app/lab.ts';
import { go } from './app/screen.ts';
import type { Page, Screen } from './app/screen.ts';
import { BuildScreen } from './app/screens/build.ts';
import { CupsScreen } from './app/screens/cups.ts';
import { HomeScreen } from './app/screens/home.ts';
import { RaceScreen } from './app/screens/race.ts';
import { TrainScreen } from './app/screens/train.ts';
import { RecordsScreen } from './app/screens/records.ts';
import { records } from './app/records.ts';
import { tutorial } from './app/tutorial.ts';
import { button, h } from './ui/dom.ts';
import { isMuted, setMuted } from './ui/sound.ts';

const PAGES: [Page, string][] = [['home', 'Creatures'], ['build', 'Build'], ['train', 'Train'], ['race', 'Race'], ['cups', 'Tournaments'], ['records', 'Records']];

const root = document.getElementById('app')!;
const stage = h('main');
const links = new Map(PAGES.map(([page, label]) => [page, h('a', { href: `#${page}` }, label)]));
const nav = h('nav', { attrs: { 'aria-label': 'Main' } }, ...links.values());
const sound = button('', () => { setMuted(!isMuted()); showSound(); }, { class: 'quiet sound' });
const showSound = () => { sound.textContent = isMuted() ? 'Sound is off' : 'Sound is on'; };
showSound();
root.replaceChildren(h('header', { class: 'top' }, h('a', { class: 'brand', href: '#home' }, 'Creature racing lab'), nav, sound), tutorial.element, stage);

await Promise.all([initPhysics(), lab.load(), records.load(), tutorial.load()]);

const screens: Record<Page, Screen> = {
  home: new HomeScreen(), build: new BuildScreen(), train: new TrainScreen(), race: new RaceScreen(),
  cups: new CupsScreen(), records: new RecordsScreen(),
};
let current: Screen | null = null;

async function route(): Promise<void> {
  const [page = '', id = null] = location.hash.slice(1).split('/');
  const screen: Screen | undefined = Object.hasOwn(screens, page) ? screens[page as Page] : undefined;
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

// The website keeps a copy of itself, so it also opens without internet. A file needs no copy.
if (import.meta.env.PROD && location.protocol.startsWith('http') && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch(() => { /* It still works online. */ });
}
