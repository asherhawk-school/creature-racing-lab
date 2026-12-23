import { decodeCreature, encodeCreature } from '../core/code.ts';
import { button, h } from '../ui/dom.ts';
import { thumbnail } from '../ui/drawCreature.ts';
import { openDialog } from '../ui/dialog.ts';
import { play } from '../ui/sound.ts';
import { lab } from './lab.ts';
import type { Pet } from './lab.ts';

/** Shows a creature's code, ready to paste in a message. */
export function shareCreature(pet: Pet): void {
  const code = encodeCreature(pet.creature, pet.genes);
  const field = h('textarea', { value: code, readOnly: true, rows: 7, attrs: { 'aria-label': 'Creature code' }, on: { focus: () => field.select() } });
  const said = h('p', { class: 'hint', attrs: { role: 'status' } },
    `${code.length.toLocaleString('en')} characters. It holds the body, the ${pet.genes ? 'trained brain' : 'name'} and the looks.`);
  const copy = button('Copy the code', async () => {
    // The old way goes first: the new one can wait forever on a page opened from a folder.
    field.select();
    const copied = document.execCommand('copy')
      || await navigator.clipboard?.writeText(code).then(() => true, () => false);
    said.textContent = copied ? 'Copied. Paste it in a message to a friend.'
      : 'Your browser did not allow copying. The code is selected, so press Cmd+C or Ctrl+C.';
  }, { class: 'primary' });
  openDialog(`Share ${pet.creature.name}`, field, said, h('div', { class: 'row' }, copy));
}

/** Lets the player paste a friend's code. Nothing is added before it is checked. */
export function addFromCode(onAdded: (pet: Pet) => void): void {
  const result = h('div', { class: 'code-result', attrs: { 'aria-live': 'polite' } });
  const field = h('textarea', { rows: 7, placeholder: 'CR1…', attrs: { 'aria-label': 'Paste a creature code' }, on: { input: () => check() } });
  const add = button('Add to my creatures', async () => {
    const decoded = decodeCreature(field.value);
    if (!decoded.ok) return;
    add.disabled = true; // A double click must not add it twice.
    const creature = { ...decoded.creature, name: lab.freeName(decoded.creature.name) };
    const pet = await lab.add(creature, decoded.genes);
    play('improve');
    dialog.close();
    onAdded(pet);
  }, { class: 'primary', disabled: true });
  const check = () => {
    add.disabled = true;
    if (field.value.trim() === '') return result.replaceChildren();
    const decoded = decodeCreature(field.value);
    if (!decoded.ok) return result.replaceChildren(h('p', { class: 'errors' }, decoded.error));
    add.disabled = false;
    result.replaceChildren(h('div', { class: 'who' }, thumbnail(decoded.creature, 110, 74), h('div', {},
      h('strong', {}, decoded.creature.name),
      h('span', { class: 'hint' }, decoded.genes ? 'Trained and ready to race' : 'Has not learned to move yet'),
      !decoded.samePhysics && h('span', { class: 'hint' }, 'This code comes from another version of the game, so it may run differently here.'))));
  };
  const dialog = openDialog('Add a creature from a code', field, result, h('div', { class: 'row' }, add));
  field.focus();
}
