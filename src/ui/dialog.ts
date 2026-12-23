import { button, h } from './dom.ts';

/** Opens a box on top of the page. Escape or the button closes it. */
export function openDialog(title: string, ...content: (Node | string)[]): HTMLDialogElement {
  const dialog = h('dialog', {}, h('div', { class: 'dialog' },
    h('div', { class: 'dialog-head' }, h('h2', {}, title), button('Close', () => dialog.close(), { class: 'quiet' })), ...content));
  // Going to another page closes it as well.
  const leave = () => dialog.close();
  window.addEventListener('hashchange', leave);
  dialog.addEventListener('close', () => {
    window.removeEventListener('hashchange', leave);
    dialog.remove();
  });
  // A click on the dark part around the box closes it too.
  dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); });
  document.body.append(dialog);
  dialog.showModal();
  return dialog;
}
